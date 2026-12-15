import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, View } from 'react-native';
import PixelAvatar, { type PixelAvatarActivity } from '../../client/PixelAvatar';
import { CALORIE_API_URL } from '../lib/oracleAuth';
import {
  realisticSpriteAsset,
  realisticSpriteAssetUrl,
  realisticSpriteCacheName,
  type RealisticSpriteActivity,
} from '../../shared/realisticSpriteAnimation';

const downloads = new Map<string, Promise<string | null>>();

async function downloadRealisticSprite(
  spriteId: string,
  activity: RealisticSpriteActivity,
): Promise<string | null> {
  const asset = realisticSpriteAsset(spriteId, activity);
  const url = realisticSpriteAssetUrl(CALORIE_API_URL, spriteId, activity);
  const cacheName = realisticSpriteCacheName(spriteId, activity);
  if (!asset || !url || !cacheName) return null;
  const existing = downloads.get(cacheName);
  if (existing) return existing;

  const task = (async () => {
    try {
      const { Directory, File, Paths } = await import('expo-file-system');
      const dir = new Directory(Paths.document, 'realistic-sprites');
      if (!dir.exists) dir.create({ intermediates: true });
      const file = new File(dir, cacheName);
      if (file.exists && file.size === asset.bytes) return file.uri;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      let bytes: Uint8Array;
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) return null;
        bytes = new Uint8Array(await response.arrayBuffer());
      } finally {
        clearTimeout(timeout);
      }
      const isWebp = bytes.length === asset.bytes
        && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
        && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
      if (!isWebp) return null;
      if (file.exists) file.delete();
      file.create();
      file.write(bytes);
      return file.uri;
    } catch {
      return null;
    } finally {
      downloads.delete(cacheName);
    }
  })();
  downloads.set(cacheName, task);
  return task;
}

export function prefetchRealisticSprite(spriteId: string, activity: RealisticSpriteActivity) {
  void downloadRealisticSprite(spriteId, activity);
}

type Props = {
  spriteId: string;
  activity: RealisticSpriteActivity;
  fallbackActivity: PixelAvatarActivity;
  size: number;
  animated: boolean;
};

// Frame atlas playback. The atlas moves in discrete frame steps on the
// native driver at 60 fps. The character itself is never scaled, rotated,
// shaken or slid by the app. All limb and prop motion is inside the frames.
export function RealisticCompanionSprite({
  spriteId, activity, fallbackActivity, size, animated,
}: Props) {
  const asset = realisticSpriteAsset(spriteId, activity);
  const [uri, setUri] = useState<string | null>(null);
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let alive = true;
    setUri(null);
    if (!animated || !asset) return () => { alive = false; };
    void downloadRealisticSprite(spriteId, activity).then(next => {
      if (alive) setUri(next);
    });
    return () => { alive = false; };
  }, [activity, animated, asset, spriteId]);

  useEffect(() => {
    progress.stopAnimation();
    progress.setValue(0);
    if (!uri || !asset || !animated) return;
    const loop = Animated.loop(Animated.timing(progress, {
      toValue: 1,
      duration: asset.frames * 1000 / asset.fps,
      easing: Easing.linear,
      useNativeDriver: true,
    }));
    loop.start();
    return () => loop.stop();
  }, [animated, asset, progress, uri]);

  const transform = useMemo(() => {
    if (!asset) return [];
    const input: number[] = [];
    const x: number[] = [];
    const y: number[] = [];
    for (let frame = 0; frame < asset.frames; frame++) {
      const start = frame / asset.frames;
      const end = (frame + 1) / asset.frames;
      const column = frame % asset.columns;
      const row = Math.floor(frame / asset.columns);
      input.push(start, Math.max(start, end - 0.000001));
      x.push(-column * size, -column * size);
      y.push(-row * size, -row * size);
    }
    input.push(1); x.push(0); y.push(0);
    return [
      { translateX: progress.interpolate({ inputRange: input, outputRange: x }) },
      { translateY: progress.interpolate({ inputRange: input, outputRange: y }) },
    ];
  }, [asset, progress, size]);

  if (!uri || !asset || !animated) {
    return (
      <PixelAvatar
        spriteId={spriteId}
        size={size}
        activity={fallbackActivity}
        breathing={animated}
        animated={animated}
        bare
        interactive={false}
      />
    );
  }

  return (
    <View style={{ width: size, height: size, overflow: 'hidden' }}>
      <Animated.View style={{ width: size, height: size, transform }}>
        <Image
          source={{ uri }}
          resizeMode="stretch"
          fadeDuration={0}
          style={{ width: size * asset.columns, height: size * asset.rows }}
        />
      </Animated.View>
    </View>
  );
}
