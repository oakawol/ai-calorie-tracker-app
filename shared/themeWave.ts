export const THEME_WAVE_ANIMATIONS = [
  'top-down',
  'bottom-up',
  'left-right',
  'right-left',
  'center-out',
  'edges-in',
  'diagonal',
  'reverse-diagonal',
  'checker',
  'ripple',
] as const;

export type ThemeWaveAnimation = (typeof THEME_WAVE_ANIMATIONS)[number];

export function nextThemeWaveAnimation(previous: ThemeWaveAnimation | null): ThemeWaveAnimation {
  if (!previous) return THEME_WAVE_ANIMATIONS[0];
  const index = THEME_WAVE_ANIMATIONS.indexOf(previous);
  return THEME_WAVE_ANIMATIONS[(index + 1) % THEME_WAVE_ANIMATIONS.length]!;
}

/** Delay 0..0.7 for one grid cell, so the wave reveals section by section. */
export function themeWaveDelay(
  animation: ThemeWaveAnimation,
  row: number,
  col: number,
  rows: number,
  cols: number,
): number {
  const r = rows <= 1 ? 0 : row / (rows - 1);
  const c = cols <= 1 ? 0 : col / (cols - 1);
  let value: number;
  switch (animation) {
    case 'top-down': value = r; break;
    case 'bottom-up': value = 1 - r; break;
    case 'left-right': value = c; break;
    case 'right-left': value = 1 - c; break;
    case 'center-out': value = Math.abs(r - 0.5) * 2; break;
    case 'edges-in': value = 1 - Math.abs(r - 0.5) * 2; break;
    case 'diagonal': value = (r + c) / 2; break;
    case 'reverse-diagonal': value = (r + (1 - c)) / 2; break;
    case 'checker': value = ((row + col) % 2) * 0.55 + r * 0.45; break;
    case 'ripple': {
      const dx = c - 0.5;
      const dy = r - 0.5;
      value = Math.min(1, Math.sqrt(dx * dx + dy * dy) / 0.7071);
      break;
    }
  }
  // A gentle sine bend makes the front read as a line wave, not a straight cut.
  const bend = Math.sin((animation === 'left-right' || animation === 'right-left' ? r : c) * Math.PI * 2) * 0.045;
  return Math.max(0, Math.min(0.72, value * 0.68 + bend));
}

export function themeWaveLineIsVertical(animation: ThemeWaveAnimation): boolean {
  return animation === 'left-right' || animation === 'right-left';
}
