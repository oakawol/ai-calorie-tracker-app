import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Text, View } from 'react-native';
import FoodSprite from './FoodSprite';
import FastImage from './FastImage';
import { oracleDownloadFoodSpriteDataUri, oracleDownloadPhotoDataUri } from '../src/lib/oracleAuth';
import { cachedFoodImageUri, storeFoodImageDataUri } from '../src/lib/foodImageCache';
import type { Food } from '../shared/types';

const cache = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();
const CACHE_LIMIT = 120;
function remember(key: string, uri: string): void {
  cache.delete(key);
  cache.set(key, uri);
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function PrivateMealPhoto({ food, size = 46 }: { food: Pick<Food, 'name' | 'image' | 'photoId' | 'generatedSpriteKey' | 'generatedImagePending' | 'category' | 'brand' | 'barcode'>; size?: number }) {
  const remoteKey = food.photoId ? `photo:${food.photoId}` : food.generatedSpriteKey ? `sprite:${food.generatedSpriteKey}` : '';
  const [uri, setUri] = useState<string | null>(() => remoteKey ? cache.get(remoteKey) ?? (food.generatedSpriteKey && !food.photoId ? cachedFoodImageUri(food.generatedSpriteKey) : null) : null);
  const opacity = useRef(new Animated.Value(1)).current;
  const revealScale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let active = true;
    if (!remoteKey) { setUri(null); return; }
    const cached = cache.get(remoteKey) ?? (food.generatedSpriteKey && !food.photoId ? cachedFoodImageUri(food.generatedSpriteKey) : null);
    if (cached) { setUri(cached); return; }
    setUri(null);
    let load = inflight.get(remoteKey);
    if (!load) {
      load = (food.photoId
        ? oracleDownloadPhotoDataUri(food.photoId)
        : oracleDownloadFoodSpriteDataUri(food.generatedSpriteKey!)
      ).then(dataUri => {
        const stored = food.generatedSpriteKey && !food.photoId
          ? storeFoodImageDataUri(food.generatedSpriteKey, dataUri)
          : dataUri;
        remember(remoteKey, stored);
        return stored;
      }).finally(() => {
        if (inflight.get(remoteKey) === load) inflight.delete(remoteKey);
      });
      inflight.set(remoteKey, load);
    }
    void load.then(stored => {
      if (active) setUri(stored);
    }).catch(() => { if (active) setUri(null); });
    return () => { active = false; };
  }, [remoteKey, food.photoId, food.generatedSpriteKey]);
  const source = uri ?? (!food.photoId && !food.generatedSpriteKey ? food.image : undefined);
  if (!source) {
    if (food.generatedImagePending && !food.photoId && !food.image) {
      return <View accessibilityLabel={'Creating food image for ' + food.name} style={{ width: size, height: size, borderRadius: 11, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: '#FFF4E5', paddingHorizontal: 3 }}>
        <ActivityIndicator size="small" color="#E86A33" />
        {size >= 48 && <Text numberOfLines={2} style={{ color: '#8A5A3B', fontSize: 7.5, lineHeight: 9, fontWeight: '800', textAlign: 'center' }}>Creating food image…</Text>}
      </View>;
    }
    return <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}><FoodSprite name={food.name} category={food.category} brand={food.brand} barcode={food.barcode} size={size - 2} /></View>;
  }
  const wasCachedRef = useRef(Boolean(uri));
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  useEffect(() => () => { animRef.current?.stop(); }, []);
  return (
    <Animated.View style={{ width: size, height: size, borderRadius: 11, overflow: 'hidden', opacity, transform: [{ scale: revealScale }] }}>
      <FastImage
        uri={source}
        onLoad={() => {
          if (food.generatedSpriteKey && !food.photoId && !wasCachedRef.current) {
            wasCachedRef.current = true;
            animRef.current?.stop();
            opacity.setValue(0);
            revealScale.setValue(0.9);
            const anim = Animated.parallel([
              Animated.timing(opacity, { toValue: 1, duration: 380, useNativeDriver: true }),
              Animated.spring(revealScale, { toValue: 1, speed: 20, bounciness: 6, useNativeDriver: true }),
            ]);
            animRef.current = anim;
            anim.start();
          }
        }}
        style={{ width: size, height: size }}
        accessibilityLabel={'Photo of ' + food.name}
      />
    </Animated.View>
  );
}

export default React.memo(PrivateMealPhoto, (previous, next) => (
  previous.size === next.size &&
  previous.food.name === next.food.name &&
  previous.food.image === next.food.image &&
  previous.food.photoId === next.food.photoId &&
  previous.food.generatedSpriteKey === next.food.generatedSpriteKey &&
  previous.food.generatedImagePending === next.food.generatedImagePending &&
  previous.food.category === next.food.category &&
  previous.food.brand === next.food.brand &&
  previous.food.barcode === next.food.barcode
));
