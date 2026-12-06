export async function prepareMedia(file) {
  if (!/^(image\/(jpeg|png|webp)|video\/(mp4|webm|quicktime)|audio\/(webm|ogg|mpeg|mp4))$/.test(file.type)) throw new Error('Choose a supported image, video or audio recording.');
  if (file.size > 10 * 1024 * 1024) throw new Error('Each attachment must be under 10 MB.');
  if (file.type.startsWith('image/') && globalThis.createImageBitmap) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .78));
    if (!blob) throw new Error('Image processing failed. Try another image.');
    return new File([blob], 'report.jpg', { type: 'image/jpeg' });
  }
  return file;
}
