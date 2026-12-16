export type PhotoOrientationAction =
  | { rotate: number }
  | { flip: 'horizontal' | 'vertical' };

function ascii(bytes: ArrayLike<number>, start: number, length: number): string {
  let value = '';
  for (let index = start; index < start + length && index < bytes.length; index += 1) {
    value += String.fromCharCode(bytes[index] ?? 0);
  }
  return value;
}

function readUint16(bytes: ArrayLike<number>, offset: number, littleEndian: boolean): number {
  const first = bytes[offset] ?? 0;
  const second = bytes[offset + 1] ?? 0;
  return littleEndian ? first | (second << 8) : (first << 8) | second;
}

function readUint32(bytes: ArrayLike<number>, offset: number, littleEndian: boolean): number {
  const a = bytes[offset] ?? 0;
  const b = bytes[offset + 1] ?? 0;
  const c = bytes[offset + 2] ?? 0;
  const d = bytes[offset + 3] ?? 0;
  return littleEndian
    ? (a | (b << 8) | (c << 16) | (d << 24)) >>> 0
    : ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
}

export function photoOrientationFromTiff(bytes: ArrayLike<number>, start = 0): number | null {
  if (start + 8 > bytes.length) return null;
  const order = ascii(bytes, start, 2);
  const littleEndian = order === 'II';
  if (!littleEndian && order !== 'MM') return null;
  if (readUint16(bytes, start + 2, littleEndian) !== 42) return null;
  const ifdOffset = readUint32(bytes, start + 4, littleEndian);
  const ifd = start + ifdOffset;
  if (ifd + 2 > bytes.length) return null;
  const count = readUint16(bytes, ifd, littleEndian);
  for (let index = 0; index < count; index += 1) {
    const entry = ifd + 2 + index * 12;
    if (entry + 12 > bytes.length) return null;
    if (readUint16(bytes, entry, littleEndian) !== 0x0112) continue;
    const type = readUint16(bytes, entry + 2, littleEndian);
    const values = readUint32(bytes, entry + 4, littleEndian);
    if (type !== 3 || values < 1) return null;
    const orientation = readUint16(bytes, entry + 8, littleEndian);
    return orientation >= 1 && orientation <= 8 ? orientation : null;
  }
  return null;
}

export function photoOrientationFromBytes(bytes: ArrayLike<number> | null | undefined): number | null {
  if (!bytes || bytes.length < 8) return null;

  const direct = photoOrientationFromTiff(bytes, 0);
  if (direct) return direct;

  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 0xff) return null;
      let marker = bytes[offset + 1] ?? 0;
      while (marker === 0xff && offset + 2 < bytes.length) {
        offset += 1;
        marker = bytes[offset + 1] ?? 0;
      }
      if (marker === 0xda || marker === 0xd9) return null;
      const length = ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0);
      if (length < 2 || offset + 2 + length > bytes.length) return null;
      if (marker === 0xe1 && ascii(bytes, offset + 4, 6) === 'Exif\0\0') {
        return photoOrientationFromTiff(bytes, offset + 10);
      }
      offset += 2 + length;
    }
    return null;
  }

  if (
    bytes.length >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  ) {
    let offset = 8;
    while (offset + 12 <= bytes.length) {
      const length = readUint32(bytes, offset, false);
      const type = ascii(bytes, offset + 4, 4);
      const data = offset + 8;
      if (data + length > bytes.length) return null;
      if (type === 'eXIf') return photoOrientationFromTiff(bytes, data);
      offset = data + length + 4;
    }
    return null;
  }

  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    let offset = 12;
    while (offset + 8 <= bytes.length) {
      const type = ascii(bytes, offset, 4);
      const length = readUint32(bytes, offset + 4, true);
      const data = offset + 8;
      if (data + length > bytes.length) return null;
      if (type === 'EXIF') {
        return ascii(bytes, data, 6) === 'Exif\0\0'
          ? photoOrientationFromTiff(bytes, data + 6)
          : photoOrientationFromTiff(bytes, data);
      }
      offset = data + length + (length % 2);
    }
  }
  return null;
}

export function photoOrientationFromExifRecord(value: unknown): number | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const candidates = [
    record.Orientation,
    record.orientation,
    record['{TIFF}'] && typeof record['{TIFF}'] === 'object'
      ? (record['{TIFF}'] as Record<string, unknown>).Orientation
      : undefined,
  ];
  for (const candidate of candidates) {
    const orientation = Number(candidate);
    if (Number.isInteger(orientation) && orientation >= 1 && orientation <= 8) return orientation;
  }
  return null;
}

// iOS ImageManipulator fixes EXIF orientation while loading.
// Android ImageManipulator does not, so Android needs these pixel actions
// before resize or crop and before metadata is stripped.
export function photoOrientationActions(
  orientation: number | null | undefined,
  platform: string,
): PhotoOrientationAction[] {
  if (platform !== 'android') return [];
  switch (orientation) {
    case 2: return [{ flip: 'horizontal' }];
    case 3: return [{ rotate: 180 }];
    case 4: return [{ flip: 'vertical' }];
    case 5: return [{ rotate: 90 }, { flip: 'horizontal' }];
    case 6: return [{ rotate: 90 }];
    case 7: return [{ rotate: 90 }, { flip: 'vertical' }];
    case 8: return [{ rotate: -90 }];
    default: return [];
  }
}

export function photoOrientationSwapsDimensions(orientation: number | null | undefined): boolean {
  return orientation !== null && orientation !== undefined && orientation >= 5 && orientation <= 8;
}
