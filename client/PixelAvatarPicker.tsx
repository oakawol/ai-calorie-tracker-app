import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Check } from 'lucide-react-native';
import { hapticGoalCelebration } from '../src/utils/haptics';
import { useNutrition } from '../src/store';
import PixelAvatar, {
  avatarSpritesForSex,
  isAvatarSpriteId,
  isPixelSpriteId,
  type AvatarSex,
  type PixelSpriteId,
} from './PixelAvatar';
import { C, Card, s } from './ui';

const STORAGE_KEY = 'reshape.pixel_sprite';
const listeners = new Set<(id: PixelSpriteId) => void>();

export function useUserPixelSprite(_seed: string, preferredId?: string) {
  const [spriteId, setSpriteId] = useState<PixelSpriteId>(() =>
    isPixelSpriteId(preferredId) ? preferredId : 'male-01',
  );

  useEffect(() => {
    const listener = (id: PixelSpriteId) => setSpriteId(id);
    listeners.add(listener);
    if (isPixelSpriteId(preferredId)) {
      setSpriteId(preferredId);
      listeners.forEach(item => item(preferredId));
      void AsyncStorage.setItem(STORAGE_KEY, preferredId).catch(() => undefined);
    } else {
      void AsyncStorage.getItem(STORAGE_KEY).then(saved => {
        // Older builds auto saved a random creature here. Only an avatar
        // sprite counts as a user choice unless the profile itself chose a
        // legacy sprite through preferredId above.
        if (isAvatarSpriteId(saved ?? undefined)) {
          setSpriteId(saved as PixelSpriteId);
          listeners.forEach(item => item(saved as PixelSpriteId));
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
  const { width } = useWindowDimensions();
  const scrollRef = useRef<ScrollView>(null);
  const selectedIndex = Math.max(0, sprites.findIndex(sprite => sprite.id === value));
  const sidePadding = Math.max(24, Math.min(width, 570) / 2 - ITEM_WIDTH / 2 - 44);
  const lastIndex = useRef(selectedIndex);

  useEffect(() => {
    lastIndex.current = selectedIndex;
    const timer = setTimeout(() => {
      scrollRef.current?.scrollTo({ x: selectedIndex * ITEM_WIDTH, animated: true });
    }, 60);
    return () => clearTimeout(timer);
  }, [selectedIndex, sex]);

  const chooseIndex = (index: number, scroll = true) => {
    const clamped = Math.max(0, Math.min(sprites.length - 1, index));
    const sprite = sprites[clamped];
    if (!sprite) return;
    if (scroll) scrollRef.current?.scrollTo({ x: clamped * ITEM_WIDTH, animated: true });
    if (clamped !== lastIndex.current || sprite.id !== value) {
      lastIndex.current = clamped;
      void hapticGoalCelebration();
      onChange(sprite.id);
    }
  };

  const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    chooseIndex(Math.round(event.nativeEvent.contentOffset.x / ITEM_WIDTH), false);
  };

  return (
    <View style={{ gap: 8 }}>
      <ScrollView
        ref={scrollRef}
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        snapToInterval={ITEM_WIDTH}
        decelerationRate="fast"
        contentContainerStyle={{ paddingHorizontal: sidePadding, alignItems: 'center' }}
        onMomentumScrollEnd={settle}
        onScrollEndDrag={settle}
        scrollEventThrottle={16}
      >
        {sprites.map((sprite, index) => {
          const active = sprite.id === value;
          return (
            <Pressable
              key={sprite.id}
              accessibilityRole="radio"
              accessibilityLabel={`Choose avatar ${sprite.label}`}
              accessibilityState={{ checked: active }}
              onPress={() => chooseIndex(index)}
              style={{ width: ITEM_WIDTH, alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 6 }}
            >
              <View
                style={{
                  width: active ? 92 : 66,
                  height: active ? 92 : 66,
                  borderRadius: active ? 24 : 18,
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
                }}
              >
                <PixelAvatar spriteId={sprite.id} size={active ? 82 : 58} selected={active} bare interactive={false} />
                {active && (
                  <View style={{ position: 'absolute', right: -5, top: -5, width: 28, height: 28, borderRadius: 14, backgroundColor: '#8A5A2B', borderWidth: 2, borderColor: '#FFF1CF', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-8deg' }] }}>
                    <Check color="#FFF8EC" size={16} strokeWidth={3.4} />
                  </View>
                )}
              </View>
              <Text style={{ color: active ? C.text : C.muted, fontSize: active ? 13 : 11, fontWeight: '800' }}>{sprite.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <Text style={{ color: C.muted, fontSize: 11, textAlign: 'center', fontWeight: '700' }}>
        Swipe to choose your sprite. Every sprite is free.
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
