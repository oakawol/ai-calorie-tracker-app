import { base64ToBytes } from '../shared/mealPhoto';

/** One camera/picker operation per visible session. Native promises cannot be
 * cancelled, but a closed or replaced session cannot publish their result. */
type FoodCameraOperation = 'capture' | 'gallery' | 'analyze' | 'other';

export function createFoodCameraSession(initiallyOpen: boolean) {
  let visible = initiallyOpen;
  let nextToken = 0;
  let active: { token: number; kind: FoodCameraOperation } | null = null;
  return {
    open() { visible = true; },
    close() { visible = false; active = null; },
    isOpen() { return visible; },
    busy() { return active !== null; },
    begin(kind: FoodCameraOperation = 'other') {
      if (!visible || active !== null) return null;
      active = { token: ++nextToken, kind };
      return active.token;
    },
    isCurrent(token: number) { return visible && token === active?.token; },
    finish(token: number) {
      if (!visible || token !== active?.token) return false;
      active = null;
      return true;
    },
    interruptCapture() {
      if (active?.kind !== 'capture') return false;
      active = null;
      return true;
    },
  };
}

/** Image-only native pickers grant access to selected files without broad
 * library authorization: PHPicker on iOS and PickVisualMedia (or its
 * document-picker fallback) on Android. */
export async function openFoodGallery<T>({
  platform, isCurrent, requestPermission, launch,
}: {
  platform: string;
  isCurrent: () => boolean;
  requestPermission: () => Promise<{ granted: boolean }>;
  launch: () => Promise<T>;
}): Promise<{ status: 'denied' } | { status: 'stale' } | { status: 'picked'; result: T }> {
  if (!isCurrent()) return { status: 'stale' };
  if (platform !== 'ios' && platform !== 'android') {
    const permission = await requestPermission();
    if (!isCurrent()) return { status: 'stale' };
    if (!permission.granted) return { status: 'denied' };
  }
  const result = await launch();
  return isCurrent() ? { status: 'picked', result } : { status: 'stale' };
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
