export const SPRITE_CELL_INSET_X = 0.03;
export const SPRITE_CELL_INSET_TOP = 0.06;
export const SPRITE_CELL_INSET_BOTTOM = 0.03;

export function spriteSheetCrop(cell: number, size: number, anchor: readonly [number, number, number] = [0, 0, 1]) {
  const column = cell % 4;
  const row = Math.floor(cell / 4);
  const scaleX = 1 / (1 - SPRITE_CELL_INSET_X * 2);
  const scaleY = 1 / (1 - SPRITE_CELL_INSET_TOP - SPRITE_CELL_INSET_BOTTOM);
  const [dx, dy, anchorScale] = anchor;
  return {
    width: size * 4 * scaleX * anchorScale,
    height: size * 4 * scaleY * anchorScale,
    translateX: -(column + SPRITE_CELL_INSET_X) * size * scaleX * anchorScale + dx * size + (1 - anchorScale) * size / 2,
    translateY: -(row + SPRITE_CELL_INSET_TOP) * size * scaleY * anchorScale + dy * size + (1 - anchorScale) * size / 2,
  };
}
