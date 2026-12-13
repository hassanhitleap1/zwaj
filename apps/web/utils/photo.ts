/** Re-encodes on a canvas (drops EXIF/location) and shrinks until it fits the upload limit. Returns bare base64. */
export async function preparePhoto(file: File): Promise<string> {
  if (file.size > 12 * 1024 * 1024) throw new Error('too-large');
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const canvas = document.createElement('canvas');
  for (const side of [800, 640, 480, 360]) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.7, 0.55]) {
      const data = canvas.toDataURL('image/jpeg', quality).split(',')[1]!;
      if (data.length <= 118_000) return data;
    }
  }
  throw new Error('too-large');
}
