export const SPRITE_CELL_INSET_X = 0.03;
export const SPRITE_CELL_INSET_TOP = 0.06;
export const SPRITE_CELL_INSET_BOTTOM = 0.03;

export function spriteSheetCrop(cell: number, size: number) {
  const column = cell % 4;
  const row = Math.floor(cell / 4);
  const scaleX = 1 / (1 - SPRITE_CELL_INSET_X * 2);
  const scaleY = 1 / (1 - SPRITE_CELL_INSET_TOP - SPRITE_CELL_INSET_BOTTOM);
  return {
    width: size * 4 * scaleX,
    height: size * 4 * scaleY,
    translateX: -(column + SPRITE_CELL_INSET_X) * size * scaleX,
    translateY: -(row + SPRITE_CELL_INSET_TOP) * size * scaleY,
  };
}
