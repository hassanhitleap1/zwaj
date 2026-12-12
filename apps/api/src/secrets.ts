import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';

// Provider secrets saved from the admin dashboard are encrypted with a server-only key
// (PAYMENT_CONFIG_KEY: 32 random bytes, base64). The database only ever holds ciphertext.
function key(): Buffer {
  const raw = process.env.PAYMENT_CONFIG_KEY;
  const k = raw ? Buffer.from(raw, 'base64') : Buffer.alloc(0);
  if (k.length !== 32) throw new ServiceUnavailableException('PAYMENT_CONFIG_KEY must be 32 bytes, base64-encoded');
  return k;
}
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), body.toString('base64')].join(':');
}
export function decryptSecret(stored: string): string {
  const [version, iv, tag, body] = stored.split(':');
  if (version !== 'v1' || !iv || !tag || !body) throw new ServiceUnavailableException('Stored secret has an unknown format');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]).toString('utf8');
}
// Last 4 characters only, so staff can tell which key is saved without seeing it.
export const secretHint = (plain: string) => '…' + plain.slice(-4);
