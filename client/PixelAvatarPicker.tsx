import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { hapticGoalCelebration } from '../src/utils/haptics';
import PixelAvatar, { PIXEL_SPRITES, pickDefaultSprite, type PixelSpriteId } from './PixelAvatar';
import { C, Card, s } from './ui';

const STORAGE_KEY = 'reshape.pixel_sprite';
const listeners = new Set<(id: PixelSpriteId) => void>();

export function useUserPixelSprite(seed: string) {
  const [spriteId, setSpriteId] = useState<PixelSpriteId>(() => pickDefaultSprite(seed));

  useEffect(() => {
    const listener = (id: PixelSpriteId) => setSpriteId(id);
    listeners.add(listener);
    void AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
      if (saved && PIXEL_SPRITES.some((p) => p.id === saved)) {
        setSpriteId(saved as PixelSpriteId);
      } else {
        const chosen = pickDefaultSprite(seed);
        setSpriteId(chosen);
        listeners.forEach(listener => listener(chosen));
        void AsyncStorage.setItem(STORAGE_KEY, chosen).catch(() => undefined);
      }
    });
    return () => { listeners.delete(listener); };
  }, [seed]);

  const chooseSprite = async (id: PixelSpriteId) => {
    setSpriteId(id);
    listeners.forEach(listener => listener(id));
    await AsyncStorage.setItem(STORAGE_KEY, id);
    void hapticGoalCelebration();
  };

  return { spriteId, chooseSprite };
}

export default function PixelAvatarPicker({ seed }: { seed: string }) {
  const { spriteId, chooseSprite } = useUserPixelSprite(seed);

  return (
    <Card style={{ gap: 12 }}>
      <Text style={s.label}>Your Pixel Companion</Text>
      <Text style={s.sub}>
        Every user gets a cute Stardew-style sprite automatically—tap any below to switch anytime.
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {PIXEL_SPRITES.map((item) => {
          const active = spriteId === item.id;
          return (
            <Pressable
              key={item.id}
              accessibilityLabel={`Choose ${item.label}`}
              onPress={() => void chooseSprite(item.id)}
              style={{ alignItems: 'center', gap: 6 }}
            >
              <View
                style={{
                  borderRadius: 16,
                  borderWidth: active ? 2 : 0,
                  borderColor: C.coral,
                  padding: active ? 2 : 0,
                }}
              >
                <PixelAvatar spriteId={item.id} size={52} onPress={() => void chooseSprite(item.id)} />
              </View>
              <Text style={{ color: active ? C.coral : C.muted, fontSize: 11, fontWeight: '600' }}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}
