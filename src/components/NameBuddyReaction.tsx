import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Text, View } from 'react-native';
import PixelAvatar from '../../client/PixelAvatar';
import { hapticGoalCelebration } from '../utils/haptics';
import { firstNameFrom } from '../../shared/name';

export function NameBuddyReaction({ name }: { name: string }) {
  const firstName = firstNameFrom(name);
  const valid = firstName.length >= 2;
  const progress = useRef(new Animated.Value(0)).current;
  const celebrated = useRef('');

  useEffect(() => {
    if (!valid) {
      celebrated.current = '';
      Animated.timing(progress, { toValue: 0, duration: 160, useNativeDriver: true }).start();
      return;
    }
    const timer = setTimeout(() => {
      Animated.spring(progress, { toValue: 1, damping: 11, stiffness: 190, mass: 0.8, useNativeDriver: true }).start();
      if (celebrated.current !== firstName.toLocaleLowerCase()) {
        celebrated.current = firstName.toLocaleLowerCase();
        void hapticGoalCelebration();
        AccessibilityInfo.announceForAccessibility(`Cool name, ${firstName}!`);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [firstName, progress, valid]);

  if (!valid) return null;
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });
  const scale = progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.86, 1.04, 1] });
  const bob = progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -5, 0] });

  return <Animated.View
    accessibilityRole="alert"
    accessibilityLabel={`Cool name, ${firstName}! Nice to meet you.`}
    style={{ opacity: progress, transform: [{ translateY }, { scale }], flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingTop: 2 }}
  >
    <Animated.View style={{ transform: [{ translateY: bob }] }}>
      <PixelAvatar seed={firstName} size={58} />
    </Animated.View>
    <View style={{ flex: 1, position: 'relative', backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 2, borderRadius: 14, paddingHorizontal: 15, paddingVertical: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 7, elevation: 5 }}>
      <View style={{ position: 'absolute', left: -9, bottom: 15, width: 16, height: 16, backgroundColor: '#FFF1CF', borderLeftWidth: 2, borderBottomWidth: 2, borderColor: '#8A5A2B', transform: [{ rotate: '45deg' }] }} />
      <Text style={{ color: '#4A2E18', fontSize: 17, lineHeight: 23, fontWeight: '800' }}>Cool name, {firstName}! 🌻</Text>
      <Text style={{ color: '#77512E', fontSize: 12, lineHeight: 17, marginTop: 2 }}>Nice to meet you, dude. Let’s build your cozy plan.</Text>
    </View>
  </Animated.View>;
}
