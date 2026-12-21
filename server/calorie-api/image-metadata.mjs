// Lossless metadata stripping for chat original photos.
//
// JPEG, PNG, WebP and GIF are rewritten at the container level only:
// compressed image data is copied byte for byte, never recompressed.
// EXIF orientation is the one field worth keeping, because dropping it
// would show portrait photos sideways. When the original orientation is
// not 1 a minimal EXIF block holding only the orientation tag replaces
// the full EXIF block, so GPS, timestamps, device names and every other
// tag are gone while the photo still displays the right way up.
//
// HEIC, HEIF, AVIF and TIFF have no safe pure rewrite here. The server
// detects whether they carry sensitive metadata and only then tries an
// ffmpeg strip, keeping the original file when that cannot be proven
// safe. See stripChatOriginalImageFile in server.mjs.

const ORIENTATION_TAG = 0x0112;

export function parseExifOrientation(tiff) {
  if (!Buffer.isBuffer(tiff) || tiff.length < 8) return null;
  let littleEndian;
  if (tiff[0] === 0x49 && tiff[1] === 0x49) littleEndian = true;
  else if (tiff[0] === 0x4d && tiff[1] === 0x4d) littleEndian = false;
  else return null;
  const u16 = offset => (littleEndian ? tiff.readUInt16LE(offset) : tiff.readUInt16BE(offset));
  const u32 = offset => (littleEndian ? tiff.readUInt32LE(offset) : tiff.readUInt32BE(offset));
  try {
    if (u16(2) !== 42) return null;
    const ifdOffset = u32(4);
    if (ifdOffset + 2 > tiff.length) return null;
    const count = u16(ifdOffset);
    if (count > 512) return null;
    for (let index = 0; index < count; index += 1) {
      const entry = ifdOffset + 2 + index * 12;
      if (entry + 12 > tiff.length) return null;
      if (u16(entry) !== ORIENTATION_TAG) continue;
      if (u16(entry + 2) !== 3 || u32(entry + 4) < 1) return null;
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : null;
    }
  } catch {
    return null;
  }
  return null;
}

// Minimal little endian TIFF block with a single orientation entry.
export function minimalExifTiff(orientation) {
  const tiff = Buffer.alloc(26);
  tiff.write('II', 0, 'ascii');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(ORIENTATION_TAG, 10);
  tiff.writeUInt16LE(3, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt16LE(orientation, 18);
  tiff.writeUInt32LE(0, 22);
  return tiff;
}

function minimalExifApp1(orientation) {
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), minimalExifTiff(orientation)]);
  const segment = Buffer.alloc(4 + payload.length);
  segment[0] = 0xff;
  segment[1] = 0xe1;
  segment.writeUInt16BE(payload.length + 2, 2);
  payload.copy(segment, 4);
  return segment;
}

function stripJpeg(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  const parts = [buffer.subarray(0, 2)];
  const removed = [];
  let orientation = null;
  let sawScan = false;
  let sawEnd = false;
  let offset = 2;
  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) return null;
    let markerAt = offset + 1;
    while (markerAt < buffer.length && buffer[markerAt] === 0xff) markerAt += 1;
    if (markerAt >= buffer.length) return null;
    const marker = buffer[markerAt];
    offset = markerAt - 1;
    if (marker === 0xd9) {
      sawEnd = true;
      parts.push(buffer.subarray(offset, offset + 2));
      if (offset + 2 < buffer.length) removed.push('trailing');
      offset = buffer.length;
      break;
    }
    // Standalone markers carry no length field.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(buffer.subarray(offset, offset + 2));
      offset += 2;
      continue;
    }
    if (offset + 4 > buffer.length) return null;
    const length = buffer.readUInt16BE(offset + 2);
    if (length < 2 || offset + 2 + length > buffer.length) return null;
    const segmentEnd = offset + 2 + length;
    if (marker === 0xda) {
      // Start of scan. Entropy data runs until the next real marker.
      // FF00 is a stuffed data byte and FFD0 to FFD7 are restart marks.
      sawScan = true;
      let scanAt = segmentEnd;
      while (scanAt < buffer.length) {
        if (buffer[scanAt] !== 0xff) { scanAt += 1; continue; }
        const next = buffer[scanAt + 1];
        if (next === undefined) return null;
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { scanAt += 2; continue; }
        if (next === 0xff) { scanAt += 1; continue; }
        break;
      }
      if (scanAt >= buffer.length) return null;
      parts.push(buffer.subarray(offset, scanAt));
      offset = scanAt;
      continue;
    }
    const isAppMetadata = marker >= 0xe1 && marker <= 0xef && marker !== 0xee;
    // APP14 (0xee) is kept: its Adobe transform byte decides how CMYK
    // and YCCK pixels decode. It holds no personal metadata.
    if (isAppMetadata || marker === 0xfe) {
      const payload = buffer.subarray(offset + 4, segmentEnd);
      if (marker === 0xe1 && payload.subarray(0, 6).toString('binary') === 'Exif\0\0') {
        orientation = parseExifOrientation(payload.subarray(6)) ?? orientation;
        removed.push('exif');
      } else if (marker === 0xfe) {
        removed.push('comment');
      } else {
        removed.push(`app${marker - 0xe0}`);
      }
    } else {
      parts.push(buffer.subarray(offset, segmentEnd));
    }
    offset = segmentEnd;
  }
  if (!sawScan || !sawEnd) return null;
  if (orientation && orientation !== 1) {
    parts.splice(1, 0, minimalExifApp1(orientation));
  }
  const output = Buffer.concat(parts);
  return { buffer: output, changed: !output.equals(buffer), removed, orientation };
}

// PNG chunks that only describe how pixels render. Everything else is
// dropped, including private and unknown ancillary chunks, because a
// private chunk can hide text, location or a full metadata block under
// a name no drop list knows. An unknown critical chunk is different:
// dropping it could break the image, so the file is left unparsed and
// the caller treats it as possibly sensitive instead.
const PNG_KEEP_CHUNKS = new Set([
  'IHDR', 'PLTE', 'IDAT', 'IEND',
  'tRNS', 'cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB', 'bKGD', 'hIST', 'pHYs',
  'acTL', 'fcTL', 'fdAT',
]);

const PNG_CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function pngChunk(type, payload) {
  const chunk = Buffer.alloc(12 + payload.length);
  chunk.writeUInt32BE(payload.length, 0);
  chunk.write(type, 4, 'ascii');
  payload.copy(chunk, 8);
  let crc = 0xffffffff;
  for (let index = 4; index < 8 + payload.length; index += 1) {
    crc = PNG_CRC_TABLE[(crc ^ chunk[index]) & 0xff] ^ (crc >>> 8);
  }
  chunk.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 8 + payload.length);
  return chunk;
}

function stripPng(buffer) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(signature)) return null;
  const parts = [buffer.subarray(0, 8)];
  const removed = [];
  let orientation = null;
  let offset = 8;
  let sawIhdr = false;
  let sawIend = false;
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const chunkEnd = offset + 12 + length;
    if (length > buffer.length || chunkEnd > buffer.length) return null;
    if (!/^[A-Za-z]{4}$/.test(type)) return null;
    if (!sawIhdr && type !== 'IHDR') return null;
    if (type === 'IHDR') sawIhdr = true;
    if (PNG_KEEP_CHUNKS.has(type)) {
      parts.push(buffer.subarray(offset, chunkEnd));
    } else if (type[0] >= 'A' && type[0] <= 'Z') {
      // Unknown critical chunk. It decides how the image decodes, so
      // it cannot be dropped or kept blindly.
      return null;
    } else {
      if (type === 'eXIf') {
        orientation = parseExifOrientation(buffer.subarray(offset + 8, offset + 8 + length)) ?? orientation;
      }
      removed.push(type);
    }
    offset = chunkEnd;
    if (type === 'IEND') { sawIend = true; break; }
  }
  if (!sawIhdr || !sawIend) return null;
  if (offset < buffer.length) removed.push('trailing');
  if (orientation && orientation !== 1) {
    // Keep only the orientation, exactly like JPEG and WebP, so a
    // portrait PNG does not turn sideways once its EXIF is gone.
    parts.splice(2, 0, pngChunk('eXIf', minimalExifTiff(orientation)));
  }
  const output = Buffer.concat(parts);
  return { buffer: output, changed: !output.equals(buffer), removed, orientation };
}

function webpChunk(fourCc, payload) {
  const head = Buffer.alloc(8);
  head.write(fourCc, 0, 'ascii');
  head.writeUInt32LE(payload.length, 4);
  const pad = payload.length % 2 ? Buffer.from([0]) : Buffer.alloc(0);
  return Buffer.concat([head, payload, pad]);
}

function stripWebp(buffer) {
  if (buffer.length < 12
    || buffer.subarray(0, 4).toString('ascii') !== 'RIFF'
    || buffer.subarray(8, 12).toString('ascii') !== 'WEBP') return null;
  const riffEnd = Math.min(buffer.length, 8 + buffer.readUInt32LE(4));
  const chunks = [];
  const removed = [];
  let orientation = null;
  let offset = 12;
  while (offset + 8 <= riffEnd) {
    const fourCc = buffer.subarray(offset, offset + 4).toString('ascii');
    const length = buffer.readUInt32LE(offset + 4);
    const payloadStart = offset + 8;
    const payloadEnd = payloadStart + length;
    if (payloadEnd > riffEnd) return null;
    const payload = buffer.subarray(payloadStart, payloadEnd);
    if (fourCc === 'EXIF') {
      orientation = parseExifOrientation(payload) ?? orientation;
      removed.push('EXIF');
    } else if (fourCc === 'XMP ') {
      removed.push('XMP');
    } else {
      chunks.push({ fourCc, payload: Buffer.from(payload) });
    }
    offset = payloadEnd + (length % 2);
  }
  if (!chunks.length) return null;
  const keepOrientation = orientation && orientation !== 1;
  if (keepOrientation) {
    chunks.push({ fourCc: 'EXIF', payload: minimalExifTiff(orientation) });
  }
  for (const chunk of chunks) {
    if (chunk.fourCc !== 'VP8X' || !chunk.payload.length) continue;
    // VP8X feature flags: XMP is bit 2, EXIF is bit 3.
    chunk.payload[0] &= ~0x04;
    if (keepOrientation) chunk.payload[0] |= 0x08;
    else chunk.payload[0] &= ~0x08;
  }
  const body = Buffer.concat(chunks.map(chunk => webpChunk(chunk.fourCc, chunk.payload)));
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'ascii');
  head.writeUInt32LE(4 + body.length, 4);
  head.write('WEBP', 8, 'ascii');
  const output = Buffer.concat([head, body]);
  return { buffer: output, changed: !output.equals(buffer), removed, orientation };
}

function gifSubBlocksEnd(buffer, offset) {
  let at = offset;
  for (;;) {
    if (at >= buffer.length) return -1;
    const size = buffer[at];
    at += 1;
    if (size === 0) return at;
    at += size;
    if (at > buffer.length) return -1;
  }
}

function stripGif(buffer) {
  const header = buffer.subarray(0, 6).toString('ascii');
  if (buffer.length < 13 || (header !== 'GIF87a' && header !== 'GIF89a')) return null;
  const packed = buffer[10];
  let offset = 13;
  if (packed & 0x80) offset += 3 * (2 ** ((packed & 0x07) + 1));
  if (offset > buffer.length) return null;
  const parts = [buffer.subarray(0, offset)];
  const removed = [];
  let sawTrailer = false;
  while (offset < buffer.length) {
    const introducer = buffer[offset];
    if (introducer === 0x3b) {
      parts.push(buffer.subarray(offset, offset + 1));
      if (offset + 1 < buffer.length) removed.push('trailing');
      sawTrailer = true;
      break;
    }
    if (introducer === 0x21) {
      if (offset + 2 > buffer.length) return null;
      const label = buffer[offset + 1];
      const end = gifSubBlocksEnd(buffer, offset + 2);
      if (end < 0) return null;
      const block = buffer.subarray(offset, end);
      const applicationId = label === 0xff && block.length >= 14
        ? block.subarray(3, 14).toString('ascii') : '';
      if (label === 0xfe) removed.push('comment');
      else if (label === 0x01) removed.push('plain-text');
      else if (applicationId.startsWith('XMP Data')) removed.push('xmp');
      else parts.push(block);
      offset = end;
      continue;
    }
    if (introducer === 0x2c) {
      if (offset + 10 > buffer.length) return null;
      const imagePacked = buffer[offset + 9];
      let dataAt = offset + 10;
      if (imagePacked & 0x80) dataAt += 3 * (2 ** ((imagePacked & 0x07) + 1));
      if (dataAt + 1 > buffer.length) return null;
      const end = gifSubBlocksEnd(buffer, dataAt + 1);
      if (end < 0) return null;
      parts.push(buffer.subarray(offset, end));
      offset = end;
      continue;
    }
    return null;
  }
  if (!sawTrailer) return null;
  const output = Buffer.concat(parts);
  return { buffer: output, changed: !output.equals(buffer), removed, orientation: null };
}

export function stripImageMetadataBuffer(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) return null;
  switch (mimeType) {
    case 'image/jpeg': return stripJpeg(buffer);
    case 'image/png': return stripPng(buffer);
    case 'image/webp': return stripWebp(buffer);
    case 'image/gif': return stripGif(buffer);
    default: return null;
  }
}

// TIFF tags that only describe image structure and rendering. Any
// other tag counts as sensitive, including private tags, text tags,
// EXIF and GPS pointers, camera model and serial tags, and maker
// notes, because a private tag can hide personal data under a number
// no drop list knows. Software (305) stays allowed: the ffmpeg strip
// writes its own name there, and the stripped output must still prove
// clean or the original would be kept with its metadata.
const TIFF_SAFE_TAGS = new Set([
  254, 255, // NewSubfileType, SubfileType
  256, 257, 258, 259, // ImageWidth, ImageLength, BitsPerSample, Compression
  262, 263, 264, 265, 266, // Photometric, Thresholding, CellWidth, CellLength, FillOrder
  273, 274, 277, 278, 279, // StripOffsets, Orientation, SamplesPerPixel, RowsPerStrip, StripByteCounts
  280, 281, 282, 283, 284, // MinSampleValue, MaxSampleValue, XResolution, YResolution, PlanarConfiguration
  288, 289, 290, 291, // FreeOffsets, FreeByteCounts, GrayResponseUnit, GrayResponseCurve
  292, 293, 296, 297, // T4Options, T6Options, ResolutionUnit, PageNumber
  301, 305, 317, 318, 319, 320, 321, // TransferFunction, Software, Predictor, WhitePoint, PrimaryChromaticities, ColorMap, HalftoneHints
  322, 323, 324, 325, // TileWidth, TileLength, TileOffsets, TileByteCounts
  330, // SubIFDs, walked below like the main chain
  332, 334, 336, 338, 339, 340, 341, 342, // InkSet, NumberOfInks, DotRange, ExtraSamples, SampleFormat, SMinSampleValue, SMaxSampleValue, TransferRange
  512, 513, 514, 515, 517, 518, 519, 520, 521, // JPEG structure tags
  529, 530, 531, 532, // YCbCrCoefficients, YCbCrSubSampling, YCbCrPositioning, ReferenceBlackWhite
]);

const TIFF_SUB_IFD_TAG = 330;

// True when a TIFF carries sensitive tags, false when it provably does
// not, null when the structure cannot be parsed (BigTIFF included).
// The main IFD chain and every SubIFD are walked, because a clean
// first page can point at a SubIFD holding GPS or camera tags.
export function tiffHasSensitiveMetadata(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return null;
  let littleEndian;
  if (buffer[0] === 0x49 && buffer[1] === 0x49) littleEndian = true;
  else if (buffer[0] === 0x4d && buffer[1] === 0x4d) littleEndian = false;
  else return null;
  const u16 = offset => (littleEndian ? buffer.readUInt16LE(offset) : buffer.readUInt16BE(offset));
  const u32 = offset => (littleEndian ? buffer.readUInt32LE(offset) : buffer.readUInt32BE(offset));
  try {
    if (u16(2) !== 42) return null;
    const queue = [u32(4)];
    const seen = new Set();
    while (queue.length) {
      const ifdOffset = queue.shift();
      if (!ifdOffset || seen.has(ifdOffset)) continue;
      if (seen.size >= 64) return null;
      seen.add(ifdOffset);
      if (ifdOffset + 2 > buffer.length) return null;
      const count = u16(ifdOffset);
      if (count > 1024 || ifdOffset + 2 + count * 12 + 4 > buffer.length) return null;
      for (let index = 0; index < count; index += 1) {
        const entry = ifdOffset + 2 + index * 12;
        const tag = u16(entry);
        if (!TIFF_SAFE_TAGS.has(tag)) return true;
        if (tag !== TIFF_SUB_IFD_TAG) continue;
        // SubIFD offsets are LONG or IFD values, inline when they fit
        // in the four byte value field and behind an offset otherwise.
        const type = u16(entry + 2);
        const valueCount = u32(entry + 4);
        if ((type !== 4 && type !== 13) || valueCount < 1 || valueCount > 64) return null;
        const valuesAt = valueCount === 1 ? entry + 8 : u32(entry + 8);
        if (valuesAt + valueCount * 4 > buffer.length) return null;
        for (let sub = 0; sub < valueCount; sub += 1) {
          queue.push(u32(valuesAt + sub * 4));
        }
      }
      queue.push(u32(ifdOffset + 2 + count * 12));
    }
    return false;
  } catch {
    return null;
  }
}

// HEIF and AVIF store EXIF as an item whose type is the four bytes
// "Exif" and XMP as a mime item carrying the Adobe XMP namespace.
// A byte scan can false positive inside compressed data, so callers
// must validate the stripped output before replacing the original.
export function isobmffHasSensitiveMetadata(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) return false;
  return buffer.includes(Buffer.from('Exif', 'ascii'))
    || buffer.includes(Buffer.from('http://ns.adobe.com/xap/1.0/', 'ascii'));
}
