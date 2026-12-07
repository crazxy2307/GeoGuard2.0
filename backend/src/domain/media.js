function matchesMime(buffer, mime) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
  if (mime === 'image/jpeg') return buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  if (mime === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mime === 'image/webp') return buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  if (mime === 'image/gif') return buffer.toString('ascii', 0, 4) === 'GIF8';
  if (['video/mp4', 'video/quicktime', 'audio/mp4'].includes(mime)) return buffer.toString('ascii', 4, 8) === 'ftyp';
  if (['audio/webm', 'video/webm'].includes(mime)) return buffer.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]));
  if (mime === 'audio/ogg') return buffer.toString('ascii', 0, 4) === 'OggS';
  if (mime === 'audio/mpeg') return buffer.toString('ascii', 0, 3) === 'ID3' || buffer[0] === 255 && (buffer[1] & 224) === 224;
  return false;
}
// Pixel dimensions from the image header (no decoding). Returns null when the header is unreadable.
function imageDimensions(buffer, mime) {
  try {
    if (mime === 'image/png') return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    if (mime === 'image/webp') {
      const chunk = buffer.toString('ascii', 12, 16);
      if (chunk === 'VP8X') return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
      if (chunk === 'VP8 ') return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
      if (chunk === 'VP8L') { const bits = buffer.readUInt32LE(21); return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }; }
      return null;
    }
    if (mime === 'image/jpeg') {
      // Walk JPEG segments to the first start-of-frame marker.
      for (let offset = 2; offset + 9 < buffer.length;) {
        if (buffer[offset] !== 0xff) return null;
        const marker = buffer[offset + 1], length = buffer.readUInt16BE(offset + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5) };
        offset += 2 + length;
      }
    }
  } catch { /* truncated header */ }
  return null;
}
const MIN_IMAGE_SIDE = 64, MAX_IMAGE_SIDE = 16384;
const acceptableImage = dims => !!dims && dims.width >= MIN_IMAGE_SIDE && dims.height >= MIN_IMAGE_SIDE && dims.width <= MAX_IMAGE_SIDE && dims.height <= MAX_IMAGE_SIDE;
module.exports = { matchesMime, imageDimensions, acceptableImage };
