import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Check } from 'lucide-react-native';
import { hapticGoalCelebration } from '../src/utils/haptics';
import { useNutrition } from '../src/store';
import PixelAvatar, {
  avatarSpritesForSex,
  isPixelSpriteId,
  normalizeAvatarSpriteId,
  type AvatarSex,
  type PixelSpriteId,
} from './PixelAvatar';
import { C, Card, s } from './ui';

const STORAGE_KEY = 'reshape.pixel_sprite';
const listeners = new Set<(id: PixelSpriteId) => void>();

export function useUserPixelSprite(_seed: string, preferredId?: string) {
  const [spriteId, setSpriteId] = useState<PixelSpriteId>(() =>
    normalizeAvatarSpriteId(preferredId) ?? (isPixelSpriteId(preferredId) ? preferredId : 'male-01'),
  );

  useEffect(() => {
    const listener = (id: PixelSpriteId) => setSpriteId(id);
    listeners.add(listener);
    const normalizedPreferred = normalizeAvatarSpriteId(preferredId) ?? (isPixelSpriteId(preferredId) ? preferredId : undefined);
    if (normalizedPreferred) {
      setSpriteId(normalizedPreferred);
      listeners.forEach(item => item(normalizedPreferred));
      void AsyncStorage.setItem(STORAGE_KEY, normalizedPreferred).catch(() => undefined);
    } else {
      void AsyncStorage.getItem(STORAGE_KEY).then(saved => {
        // Older builds auto saved a random creature here. Only an avatar
        // sprite counts as a user choice unless the profile itself chose a
        // legacy sprite through preferredId above.
        const normalizedSaved = normalizeAvatarSpriteId(saved ?? undefined);
        if (normalizedSaved) {
          setSpriteId(normalizedSaved);
          listeners.forEach(item => item(normalizedSaved));
        }
      }).catch(() => undefined);
    }
    return () => { listeners.delete(listener); };
  }, [preferredId]);

  const chooseSprite = async (id: PixelSpriteId) => {
    setSpriteId(id);
    listeners.forEach(listener => listener(id));
    await AsyncStorage.setItem(STORAGE_KEY, id).catch(() => undefined);
    void hapticGoalCelebration();
  };

  return { spriteId, chooseSprite };
}

const ITEM_WIDTH = 96;

export function AvatarCarousel({ sex, value, onChange }: {
  sex: AvatarSex;
  value: PixelSpriteId;
  onChange: (id: PixelSpriteId) => void;
}) {
  const sprites = avatarSpritesForSex(sex);
  const scrollRef = useRef<ScrollView>(null);
  const selectedIndex = Math.max(0, sprites.findIndex(sprite => sprite.id === value));
  const [containerWidth, setContainerWidth] = useState(0);
  const sidePadding = Math.max(0, (containerWidth - ITEM_WIDTH) / 2);
  const lastIndex = useRef(selectedIndex);
  const programmaticUntil = useRef(0);
  const centeredKey = useRef('');

  const scrollToIndex = (index: number, animated: boolean) => {
    programmaticUntil.current = Date.now() + (animated ? 650 : 120);
    scrollRef.current?.scrollTo({ x: index * ITEM_WIDTH, animated });
  };

  useEffect(() => {
    if (!containerWidth) return;
    const key = `${sex}:${containerWidth}`;
    const firstCenter = centeredKey.current !== key;
    centeredKey.current = key;
    lastIndex.current = selectedIndex;
    if (firstCenter) {
      const timer = setTimeout(() => scrollToIndex(selectedIndex, false), 0);
      return () => clearTimeout(timer);
    }
  }, [containerWidth, selectedIndex, sex]);

  const chooseIndex = (index: number, scroll = true) => {
    const clamped = Math.max(0, Math.min(sprites.length - 1, index));
    const sprite = sprites[clamped];
    if (!sprite) return;
    if (scroll) scrollToIndex(clamped, true);
    if (clamped !== lastIndex.current || sprite.id !== value) {
      lastIndex.current = clamped;
      void hapticGoalCelebration();
      onChange(sprite.id);
    }
  };

  const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (Date.now() < programmaticUntil.current) return;
    chooseIndex(Math.round(event.nativeEvent.contentOffset.x / ITEM_WIDTH), false);
  };

  return (
    <View style={{ gap: 8 }} onLayout={event => setContainerWidth(event.nativeEvent.layout.width)}>
      <ScrollView
        ref={scrollRef}
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        snapToInterval={ITEM_WIDTH}
        decelerationRate="fast"
        contentOffset={{ x: selectedIndex * ITEM_WIDTH, y: 0 }}
        contentContainerStyle={{ paddingHorizontal: sidePadding, alignItems: 'center' }}
        onMomentumScrollEnd={settle}
        scrollEventThrottle={16}
      >
        {sprites.map((sprite, index) => {
          const active = sprite.id === value;
          return (
            <Pressable
              key={sprite.id}
              accessibilityRole="radio"
              accessibilityLabel={`Choose sprite ${index + 1}`}
              accessibilityState={{ checked: active }}
              onPress={() => chooseIndex(index)}
              style={{ width: ITEM_WIDTH, height: 104, alignItems: 'center', justifyContent: 'center' }}
            >
              <View
                style={{
                  width: 92,
                  height: 92,
                  borderRadius: 24,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: active ? '#FFF1CF' : C.cardInner,
                  borderWidth: active ? 3 : 1,
                  borderColor: active ? '#8A5A2B' : C.line,
                  shadowColor: '#F5B841',
                  shadowOffset: { width: 0, height: 4 },
                  shadowOpacity: active ? 0.45 : 0,
                  shadowRadius: 10,
                  elevation: active ? 6 : 0,
                  transform: [{ scale: active ? 1 : 0.72 }],
                }}
              >
                <PixelAvatar spriteId={sprite.id} size={82} selected={active} bare interactive={false} />
                {active && (
                  <View style={{ position: 'absolute', right: -5, top: -5, width: 28, height: 28, borderRadius: 14, backgroundColor: '#8A5A2B', borderWidth: 2, borderColor: '#FFF1CF', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-8deg' }] }}>
                    <Check color="#FFF8EC" size={16} strokeWidth={3.4} />
                  </View>
                )}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
      <Text style={{ color: C.muted, fontSize: 11, textAlign: 'center', fontWeight: '700' }}>
        Tap or swipe to choose your sprite. Every sprite is free.
      </Text>
    </View>
  );
}

export default function PixelAvatarPicker({ seed }: { seed: string }) {
  const n = useNutrition();
  const sex: AvatarSex = n.profile.sex === 'female' ? 'female' : 'male';
  const { spriteId, chooseSprite } = useUserPixelSprite(seed, n.profile.avatarId);
  const value: PixelSpriteId = avatarSpritesForSex(sex).some(sprite => sprite.id === spriteId)
    ? spriteId
    : avatarSpritesForSex(sex)[0]!.id;

  const choose = (id: PixelSpriteId) => {
    void chooseSprite(id);
    void n.updateProfile({ avatarId: id }).catch(() => undefined);
  };

  return (
    <Card style={{ gap: 12 }}>
      <Text style={s.label}>Your sprite avatar</Text>
      <Text style={s.sub}>Swipe and pick the sprite that feels like you. You can change it anytime.</Text>
      <AvatarCarousel sex={sex} value={value} onChange={choose} />
    </Card>
  );
}
