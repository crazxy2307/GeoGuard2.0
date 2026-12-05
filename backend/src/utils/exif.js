/**
 * Zero-dependency JPEG EXIF GPS & capture timestamp extractor.
 * Safely returns { hasExif: false, lat: null, lng: null, timestamp: null }
 * for non-JPEG buffers or images without GPS EXIF tags.
 */

const readUInt16 = (buf, offset, littleEndian) =>
  littleEndian ? buf.readUInt16LE(offset) : buf.readUInt16BE(offset);

const readUInt32 = (buf, offset, littleEndian) =>
  littleEndian ? buf.readUInt32LE(offset) : buf.readUInt32BE(offset);

const readRational = (buf, offset, littleEndian) => {
  if (offset + 8 > buf.length) return 0;
  const num = readUInt32(buf, offset, littleEndian);
  const den = readUInt32(buf, offset + 4, littleEndian);
  return den ? num / den : 0;
};

const readAscii = (buf, offset, count) => {
  if (offset + count > buf.length) return '';
  return buf.toString('ascii', offset, offset + count).replace(/\0+$/, '').trim();
};

const dmsToDecimal = (dms, ref) => {
  if (!Array.isArray(dms) || dms.length < 3) return null;
  const dec = dms[0] + dms[1] / 60 + dms[2] / 3600;
  if (!Number.isFinite(dec)) return null;
  return ref === 'S' || ref === 'W' ? -dec : dec;
};

const parseExifDate = (str) => {
  if (!str) return null;
  // Format: "YYYY:MM:DD HH:MM:SS"
  const m = str.match(/^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const extractExifMetadata = (buffer) => {
  const empty = { hasExif: false, lat: null, lng: null, timestamp: null };
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return empty;

  try {
    // Check JPEG SOI marker (0xFF 0xD8)
    if (buffer[0] !== 0xff || buffer[1] !== 0xd8) return empty;

    let offset = 2;
    let tiffStart = -1;

    while (offset + 4 < buffer.length) {
      if (buffer[offset] !== 0xff) break;
      const marker = buffer[offset + 1];
      if (marker === 0xda || marker === 0xd9) break; // SOS / EOI

      const segLen = buffer.readUInt16BE(offset + 2);
      if (segLen < 2 || offset + 2 + segLen > buffer.length) break;

      if (marker === 0xe1 && segLen >= 10) {
        const header = buffer.toString('ascii', offset + 4, offset + 10);
        if (header === 'Exif\0\0') {
          tiffStart = offset + 10;
          break;
        }
      }
      offset += 2 + segLen;
    }

    if (tiffStart === -1 || tiffStart + 8 > buffer.length) return empty;

    const endianStr = buffer.toString('ascii', tiffStart, tiffStart + 2);
    if (endianStr !== 'II' && endianStr !== 'MM') return empty;
    const littleEndian = endianStr === 'II';

    const ifd0Offset = readUInt32(buffer, tiffStart + 4, littleEndian);
    const ifd0Pos = tiffStart + ifd0Offset;
    if (ifd0Pos + 2 > buffer.length) return empty;

    const entryCount = readUInt16(buffer, ifd0Pos, littleEndian);
    let gpsIfdOffset = null;
    let exifIfdOffset = null;
    let dateTimeStr = null;

    for (let i = 0; i < entryCount; i++) {
      const entry = ifd0Pos + 2 + i * 12;
      if (entry + 12 > buffer.length) break;
      const tag = readUInt16(buffer, entry, littleEndian);
      const count = readUInt32(buffer, entry + 4, littleEndian);
      const valueOffset = readUInt32(buffer, entry + 8, littleEndian);

      if (tag === 0x8825) {
        gpsIfdOffset = valueOffset;
      } else if (tag === 0x8769) {
        exifIfdOffset = valueOffset;
      } else if (tag === 0x0132 && count > 4) {
        dateTimeStr = readAscii(buffer, tiffStart + valueOffset, count);
      }
    }

    // Check ExifSubIFD for DateTimeOriginal (0x9003)
    if (exifIfdOffset !== null) {
      const exifPos = tiffStart + exifIfdOffset;
      if (exifPos + 2 <= buffer.length) {
        const subCount = readUInt16(buffer, exifPos, littleEndian);
        for (let i = 0; i < subCount; i++) {
          const entry = exifPos + 2 + i * 12;
          if (entry + 12 > buffer.length) break;
          const tag = readUInt16(buffer, entry, littleEndian);
          const count = readUInt32(buffer, entry + 4, littleEndian);
          const valueOffset = readUInt32(buffer, entry + 8, littleEndian);
          if (tag === 0x9003 && count > 4) {
            dateTimeStr = readAscii(buffer, tiffStart + valueOffset, count) || dateTimeStr;
            break;
          }
        }
      }
    }

    let lat = null;
    let lng = null;

    if (gpsIfdOffset !== null) {
      const gpsPos = tiffStart + gpsIfdOffset;
      if (gpsPos + 2 <= buffer.length) {
        const gpsCount = readUInt16(buffer, gpsPos, littleEndian);
        let latRef = 'N';
        let lngRef = 'E';
        let latDms = null;
        let lngDms = null;

        for (let i = 0; i < gpsCount; i++) {
          const entry = gpsPos + 2 + i * 12;
          if (entry + 12 > buffer.length) break;
          const tag = readUInt16(buffer, entry, littleEndian);
          const count = readUInt32(buffer, entry + 4, littleEndian);
          const valueOffset = readUInt32(buffer, entry + 8, littleEndian);

          if (tag === 0x0001) {
            // GPSLatitudeRef (ASCII 2 bytes inline)
            latRef = String.fromCharCode(buffer[entry + 8]).toUpperCase();
          } else if (tag === 0x0002 && count === 3) {
            const p = tiffStart + valueOffset;
            latDms = [
              readRational(buffer, p, littleEndian),
              readRational(buffer, p + 8, littleEndian),
              readRational(buffer, p + 16, littleEndian),
            ];
          } else if (tag === 0x0003) {
            lngRef = String.fromCharCode(buffer[entry + 8]).toUpperCase();
          } else if (tag === 0x0004 && count === 3) {
            const p = tiffStart + valueOffset;
            lngDms = [
              readRational(buffer, p, littleEndian),
              readRational(buffer, p + 8, littleEndian),
              readRational(buffer, p + 16, littleEndian),
            ];
          }
        }

        if (latDms) lat = dmsToDecimal(latDms, latRef);
        if (lngDms) lng = dmsToDecimal(lngDms, lngRef);
      }
    }

    const timestamp = parseExifDate(dateTimeStr);
    const hasCoords =
      typeof lat === 'number' &&
      typeof lng === 'number' &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180;

    return {
      hasExif: Boolean(hasCoords || timestamp),
      lat: hasCoords ? Math.round(lat * 1e6) / 1e6 : null,
      lng: hasCoords ? Math.round(lng * 1e6) / 1e6 : null,
      timestamp,
    };
  } catch {
    return empty;
  }
};

module.exports = { extractExifMetadata };

