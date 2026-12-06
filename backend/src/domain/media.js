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
module.exports = { matchesMime };
