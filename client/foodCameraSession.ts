import { base64ToBytes } from '../shared/mealPhoto';

/** One camera/picker operation per visible session. Native promises cannot be
 * cancelled, but a closed or replaced session cannot publish their result. */
export function createFoodCameraSession(initiallyOpen: boolean) {
  let visible = initiallyOpen;
  let nextToken = 0;
  let activeToken: number | null = null;
  return {
    open() { visible = true; },
    close() { visible = false; activeToken = null; },
    isOpen() { return visible; },
    busy() { return activeToken !== null; },
    begin() {
      if (!visible || activeToken !== null) return null;
      activeToken = ++nextToken;
      return activeToken;
    },
    isCurrent(token: number) { return visible && token === activeToken; },
    finish(token: number) {
      if (!visible || token !== activeToken) return false;
      activeToken = null;
      return true;
    },
  };
}

/** Read the exact, already-oriented JPEG dimensions from the bounded header,
 * without decoding the photo into a second bitmap. */
export function jpegPreviewDimensions(base64: string): { width: number; height: number } | null {
  try {
    // Prepared JPEGs are stripped of metadata; their SOF is near the front.
    // A bounded read is sufficient for a standard header and safe on corrupt
    // or unusually long JPEGs (the preview can fall back to source dimensions).
    const bytes = base64ToBytes(base64.slice(0, 16_384));
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    let offset = 2;
    while (offset < bytes.length - 1) {
      if (bytes[offset++] !== 0xff) return null;
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === undefined || marker === 0xda || marker === 0xd9) return null;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.length) return null;
      const length = (bytes[offset]! << 8) | bytes[offset + 1]!;
      if (length < 2 || offset + length > bytes.length) return null;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        if (length < 8) return null;
        const height = (bytes[offset + 3]! << 8) | bytes[offset + 4]!;
        const width = (bytes[offset + 5]! << 8) | bytes[offset + 6]!;
        return width > 0 && height > 0 ? { width, height } : null;
      }
      offset += length;
    }
  } catch { /* Invalid or truncated headers should never fail the scanner. */ }
  return null;
}
