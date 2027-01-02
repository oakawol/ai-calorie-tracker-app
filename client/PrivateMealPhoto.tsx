import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Animated, Text, View } from 'react-native';
import FoodSprite from './FoodSprite';
import FastImage from './FastImage';
import { oracleDownloadFoodSpriteDataUri, oracleDownloadPhotoBytes } from '../src/lib/oracleAuth';
import { cachedFoodImageUri, storeFoodImageDataUri } from '../src/lib/foodImageCache';
import { privatePhotoOwnerSnapshot, subscribePrivatePhotoOwner, cachedPrivatePhotoUriSync, loadCachedPrivatePhotoUri } from '../src/lib/privatePhotoCache';
import type { Food } from '../shared/types';
import { preferLocalFoodSprite } from '../shared/foodSpritePolicy';

// Generated food images only. Private meal photos live in the account
// scoped disk cache, never in this shared memory map, so one account
// photo can never be served to the next account from memory.
const spriteCache = new Map<string, string>();
const spriteInflight = new Map<string, Promise<string>>();
const SPRITE_CACHE_LIMIT = 120;
function rememberSprite(key: string, uri: string): void {
  spriteCache.delete(key);
  spriteCache.set(key, uri);
  while (spriteCache.size > SPRITE_CACHE_LIMIT) {
    const oldest = spriteCache.keys().next().value;
    if (oldest === undefined) break;
    spriteCache.delete(oldest);
  }
}

const noPhotoOwner = () => null;
const skipOwnerSubscription = () => () => {};

function PrivateMealPhoto({ food, size = 46 }: { food: Pick<Food, 'name' | 'image' | 'photoId' | 'generatedSpriteKey' | 'generatedImagePending' | 'category' | 'brand' | 'barcode' | 'scanFoodType'>; size?: number }) {
  const owner = useSyncExternalStore(
    food.photoId ? subscribePrivatePhotoOwner : skipOwnerSubscription,
    food.photoId ? privatePhotoOwnerSnapshot : noPhotoOwner,
    noPhotoOwner,
  );
  const localSprite = preferLocalFoodSprite(food);
  // An existing real photo always wins, even if an older generated job
  // finished afterward and persisted its key.
  const spriteKey = localSprite || food.photoId || food.image ? undefined : food.generatedSpriteKey;
  const remoteKey = food.photoId ? `photo:${owner?.generation ?? 0}:${food.photoId}` : spriteKey ? `sprite:${spriteKey}` : '';
  // Synchronous disk lookup: a stored meal photo is on screen in the
  // first frame. The keyed state means a recycled row can never flash
  // the previous food photo while the new one loads.
  const syncUri = (): string | null => {
    if (food.photoId) return owner?.account ? cachedPrivatePhotoUriSync(food.photoId, owner.account) : null;
    if (spriteKey) return spriteCache.get(remoteKey) ?? cachedFoodImageUri(spriteKey);
    return null;
  };
  const [state, setState] = useState<{ key: string; uri: string | null }>(() => ({ key: remoteKey, uri: syncUri() }));
  const uri = state.key === remoteKey ? state.uri : syncUri();
  const opacity = useStableAnimatedValue(1);
  const revealScale = useStableAnimatedValue(1);
  const wasCachedRef = useRef(Boolean(uri));
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  useEffect(() => () => { animRef.current?.stop(); }, []);
  useEffect(() => {
    let active = true;
    if (!remoteKey) {
      setState(current => (current.key === '' && current.uri === null ? current : { key: '', uri: null }));
      return;
    }
    const cached = food.photoId
      ? (owner?.account ? cachedPrivatePhotoUriSync(food.photoId, owner.account) : null)
      : spriteCache.get(remoteKey) ?? cachedFoodImageUri(spriteKey!);
    wasCachedRef.current = Boolean(cached);
    if (cached) {
      // Already showing this exact photo from the sync lookup on
      // mount: returning current state avoids a second render.
      setState(current => (current.key === remoteKey && current.uri === cached ? current : { key: remoteKey, uri: cached }));
      return;
    }
    setState(current => (current.key === remoteKey && current.uri === null ? current : { key: remoteKey, uri: null }));
    if (food.photoId) {
      const account = owner?.account;
      if (!account) return;
      // Download once into the account folder. Later opens, restarts
      // and offline diary reads use the stored file, no network.
      void loadCachedPrivatePhotoUri(food.photoId, () => oracleDownloadPhotoBytes(food.photoId!), account)
        .then(stored => {
          if (active && privatePhotoOwnerSnapshot() === owner) setState(current => (current.key === remoteKey && current.uri === stored ? current : { key: remoteKey, uri: stored }));
        })
        .catch(() => { if (active) setState(current => (current.key === remoteKey && current.uri === null ? current : { key: remoteKey, uri: null })); });
      return () => { active = false; };
    }
    let load = spriteInflight.get(remoteKey);
    if (!load) {
      load = oracleDownloadFoodSpriteDataUri(spriteKey!)
        .then(dataUri => {
          const stored = storeFoodImageDataUri(spriteKey!, dataUri);
          rememberSprite(remoteKey, stored);
          return stored;
        }).finally(() => {
          if (spriteInflight.get(remoteKey) === load) spriteInflight.delete(remoteKey);
        });
      spriteInflight.set(remoteKey, load);
    }
    void load.then(stored => {
      if (active) setState(current => (current.key === remoteKey && current.uri === stored ? current : { key: remoteKey, uri: stored }));
    }).catch(() => { if (active) setState(current => (current.key === remoteKey && current.uri === null ? current : { key: remoteKey, uri: null })); });
    return () => { active = false; };
  }, [remoteKey, food.photoId, spriteKey, owner]);
  const source = uri ?? (!food.photoId && !spriteKey ? food.image : undefined);
  if (!source) {
    if (!localSprite && food.generatedImagePending && !food.photoId && !food.image) {
      return <View accessibilityLabel={'Creating food image for ' + food.name} style={{ width: size, height: size, borderRadius: 11, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: '#FFF4E5', paddingHorizontal: 3 }}>
        <ActivityIndicator size="small" color="#E86A33" />
        {size >= 48 && <Text numberOfLines={2} style={{ color: '#8A5A3B', fontSize: 7.5, lineHeight: 9, fontWeight: '800', textAlign: 'center' }}>Creating food image…</Text>}
      </View>;
    }
    return <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}><FoodSprite name={food.name} category={food.category} brand={food.brand} barcode={food.barcode} size={size - 2} /></View>;
  }
  return (
    <Animated.View style={{ width: size, height: size, borderRadius: 11, overflow: 'hidden', opacity, transform: [{ scale: revealScale }] }}>
      <FastImage
        key={remoteKey || undefined}
        uri={source}
        onLoad={() => {
          if (spriteKey && !food.photoId && !wasCachedRef.current) {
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
  previous.food.scanFoodType === next.food.scanFoodType &&
  previous.food.brand === next.food.brand &&
  previous.food.barcode === next.food.barcode
));
