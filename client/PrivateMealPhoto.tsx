import React, { useEffect, useState } from 'react';
import { Image } from 'react-native';
import FoodSprite from './FoodSprite';
import { oracleDownloadPhotoDataUri } from '../src/lib/oracleAuth';
import type { Food } from '../shared/types';

const cache = new Map<string, string>();

export default function PrivateMealPhoto({ food, size = 46 }: { food: Pick<Food, 'name' | 'image' | 'photoId'>; size?: number }) {
  const [uri, setUri] = useState<string | null>(() => food.photoId ? cache.get(food.photoId) ?? null : null);
  useEffect(() => {
    let active = true;
    if (!food.photoId) { setUri(null); return; }
    const cached = cache.get(food.photoId);
    if (cached) { setUri(cached); return; }
    setUri(null);
    void oracleDownloadPhotoDataUri(food.photoId).then(dataUri => {
      cache.set(food.photoId!, dataUri);
      if (active) setUri(dataUri);
    }).catch(() => { if (active) setUri(null); });
    return () => { active = false; };
  }, [food.photoId]);
  const source = uri ?? (!food.photoId ? food.image : undefined);
  if (!source) return <FoodSprite name={food.name} size={size - 2} />;
  return <Image source={{ uri: source }} style={{ width: size, height: size, borderRadius: 11 }} accessibilityLabel={'Photo of ' + food.name} />;
}
