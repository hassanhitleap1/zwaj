import { Body, Controller, Delete, Get, Param, Put, UseGuards, BadRequestException, ForbiddenException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid } from './common';
import { Database } from './database';
import { accessible } from './chat';

/** Base64 of this stays under the 128KB request body limit; clients resize before uploading. */
export const MAX_PHOTO_BYTES = 90_000;

/** Returns the JPEG without metadata (EXIF location, comments, trailing data), or null if it is not one. */
export function cleanJpeg(input: Buffer): Buffer | null {
  if (input.length < 4 || input[0] !== 0xff || input[1] !== 0xd8) return null;
  const parts: Buffer[] = [input.subarray(0, 2)];
  let i = 2, scanned = false;
  while (i + 1 < input.length) {
    if (input[i] !== 0xff) return null;
    const marker = input[i + 1];
    if (marker === 0xff) { i++; continue; } // fill byte
    if (marker === 0xd9) return scanned ? Buffer.concat([...parts, input.subarray(i, i + 2)]) : null;
    if (i + 4 > input.length) return null;
    let end = i + 2 + input.readUInt16BE(i + 2);
    if (end < i + 4 || end > input.length) return null;
    if (marker === 0xda) { // entropy-coded data runs until the next real marker
      scanned = true;
      while (end + 1 < input.length && !(input[end] === 0xff && input[end + 1] !== 0x00 && (input[end + 1] < 0xd0 || input[end + 1] > 0xd7))) end++;
    }
    const metadata = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    if (!metadata) parts.push(input.subarray(i, end));
    i = end;
  }
  return null;
}
const dataUrl = (row: any) => row ? 'data:image/jpeg;base64,' + Buffer.from(row.data).toString('base64') : null;

@Controller('photos')
@UseGuards(AuthGuard)
export class PhotosController {
  constructor(private readonly database: Database) {}

  private async member(userId: string) {
    const [p] = await this.database.db.execute(sql`select photo_visibility from profiles where id=${userId} and suspended_at is null`);
    if (!p) throw new ForbiddenException('Profile unavailable');
    return p;
  }
  @Get('me') async mine(@UserId() userId: string) {
    const profile = await this.member(userId);
    const [row] = await this.database.db.execute(sql`select data from profile_photos where user_id=${userId}`);
    return { photo: dataUrl(row), visibility: profile.photo_visibility };
  }
  @Put('me') async upload(@UserId() userId: string, @Body() raw: unknown) {
    const { data } = parse(z.object({ data: z.string().min(1).max(Math.ceil(MAX_PHOTO_BYTES / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/) }).strict(), raw);
    await this.member(userId);
    const photo = cleanJpeg(Buffer.from(data, 'base64'));
    if (!photo || photo.length > MAX_PHOTO_BYTES) throw new BadRequestException('Upload a JPEG image under 90KB');
    await this.database.db.execute(sql`insert into profile_photos(user_id,data) values(${userId},${photo})
      on duplicate key update data=values(data),updated_at=now(3)`);
    return { photo: dataUrl({ data: photo }) };
  }
  @Delete('me') async remove(@UserId() userId: string) {
    await this.database.db.execute(sql`delete from profile_photos where user_id=${userId}`);
    return { ok: true };
  }
  /** Only for a mutual match whose owner opted in; a block or hidden profile revokes it. Never says why. */
  @Get(':peerId') async matched(@UserId() userId: string, @Param('peerId') rawId: string) {
    const peerId = parse(uuid, rawId);
    const [row] = await this.database.db.execute(sql`select ph.data from profile_photos ph
      join profiles owner on owner.id=ph.user_id and owner.photo_visibility='matches'
      where ph.user_id=${peerId} and ${peerId}<>${userId}
        and exists(select 1 ${accessible(userId)} and ${peerId} in (c.member_a,c.member_b))`);
    return { photo: dataUrl(row) };
  }
}
