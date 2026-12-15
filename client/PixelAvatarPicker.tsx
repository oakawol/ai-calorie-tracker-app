import { COMPANION_SPRITE_ID } from '../shared/profilePhoto';
import type { PixelSpriteId } from './PixelAvatar';

export function useUserPixelSprite(_seed?: string, _preferredId?: string) {
  const spriteId: PixelSpriteId = COMPANION_SPRITE_ID;
  const chooseSprite = async (_id?: PixelSpriteId) => undefined;
  return { spriteId, chooseSprite };
}
