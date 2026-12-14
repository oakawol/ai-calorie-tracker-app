import React, { useEffect, useState } from 'react';
import { Image } from 'react-native';
import FoodSprite from './FoodSprite';
import { oracleDownloadFoodSpriteDataUri, oracleDownloadPhotoDataUri } from '../src/lib/oracleAuth';
import type { Food } from '../shared/types';

const cache = new Map<string, string>();

export default function PrivateMealPhoto({ food, size = 46 }: { food: Pick<Food, 'name' | 'image' | 'photoId' | 'generatedSpriteKey' | 'category' | 'brand' | 'barcode'>; size?: number }) {
  const remoteKey = food.photoId ? `photo:${food.photoId}` : food.generatedSpriteKey ? `sprite:${food.generatedSpriteKey}` : '';
  const [uri, setUri] = useState<string | null>(() => remoteKey ? cache.get(remoteKey) ?? null : null);
  useEffect(() => {
    let active = true;
    if (!remoteKey) { setUri(null); return; }
    const cached = cache.get(remoteKey);
    if (cached) { setUri(cached); return; }
    setUri(null);
    const load = food.photoId
      ? oracleDownloadPhotoDataUri(food.photoId)
      : oracleDownloadFoodSpriteDataUri(food.generatedSpriteKey!);
    void load.then(dataUri => {
      cache.set(remoteKey, dataUri);
      if (active) setUri(dataUri);
    }).catch(() => { if (active) setUri(null); });
    return () => { active = false; };
  }, [remoteKey, food.photoId, food.generatedSpriteKey]);
  const source = uri ?? (!food.photoId && !food.generatedSpriteKey ? food.image : undefined);
  if (!source) return <FoodSprite name={food.name} category={food.category} brand={food.brand} barcode={food.barcode} size={size - 2} />;
  return <Image source={{ uri: source }} style={{ width: size, height: size, borderRadius: 11 }} accessibilityLabel={'Photo of ' + food.name} />;
}
