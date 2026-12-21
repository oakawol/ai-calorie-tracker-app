const ADD_MODES = new Set(['Photo', 'Voice', 'Search', 'Barcode', 'QuickAdd', 'AI Photo', 'Describe', 'Quick Add']);

/**
 * The global add button starts a meal for today from every tab except
 * Nutrition. Inside Nutrition the person may be adding to a past day on
 * purpose, so that chosen day stays.
 */
export function globalAddResetsToToday(pathname: string): boolean {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return clean !== '/log';
}

/**
 * Widget add links carry a mode and no tap stamp. The global add button
 * stamps its tap, which keeps a past Nutrition day safe. An external add
 * link always means today.
 */
export function isExternalAddParams(
  mode: string | string[] | undefined,
  tapStamp: string | string[] | undefined,
): boolean {
  const value = Array.isArray(mode) ? mode[0] : mode;
  const stamp = Array.isArray(tapStamp) ? tapStamp[0] : tapStamp;
  return Boolean(value && ADD_MODES.has(value) && !stamp);
}

export function isWidgetAddUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const match = /^(?:oakawol|reshape):\/{2,3}log(?:\?([^#]*))?(?:#.*)?$/i.exec(url.trim());
  if (!match) return false;
  const query = match[1] ?? '';
  for (const pair of query.split('&')) {
    const [rawKey = '', rawValue = ''] = pair.split('=', 2);
    let key = rawKey;
    let value = rawValue;
    try {
      key = decodeURIComponent(rawKey.replace(/\+/g, ' '));
      value = decodeURIComponent(rawValue.replace(/\+/g, ' '));
    } catch {
      return false;
    }
    if (key === 'mode') return ADD_MODES.has(value);
  }
  return false;
}
