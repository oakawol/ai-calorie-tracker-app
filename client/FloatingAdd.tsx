import React, { useRef, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Camera, Mic, Plus, Search, Sparkles, X } from 'lucide-react-native';
import { hapticTabSelect } from '../src/utils/haptics';
import { C } from './ui';

const ACTIONS = [
  { label: 'Voice meal', note: 'Bol kar batao', mode: 'Voice', icon: Mic },
  { label: 'Camera AI', note: 'Photo se estimate', mode: 'AI Photo', icon: Camera },
  { label: 'Describe meal', note: 'Type karke AI log', mode: 'Describe', icon: Sparkles },
  { label: 'Search food', note: 'Typo chalega', mode: 'Search', icon: Search },
] as const;

export default function FloatingAdd() {
  const [open, setOpen] = useState(false);
  const anim = useRef(new Animated.Value(0)).current;
  const toggle = () => {
    void hapticTabSelect();
    const next = !open;
    setOpen(next);
    Animated.spring(anim, { toValue: next ? 1 : 0, damping: 16, stiffness: 220, useNativeDriver: true }).start();
  };
  const go = (mode: string) => {
    void hapticTabSelect();
    setOpen(false);
    anim.setValue(0);
    router.push({ pathname: '/log', params: { mode } });
  };
  return <View pointerEvents="box-none" style={{ position: 'absolute', right: 18, bottom: 104, zIndex: 55, alignItems: 'flex-end', gap: 10 }}>
    {open && ACTIONS.map((action, i) => {
      const Icon = action.icon;
      return <Animated.View key={action.label} style={{ opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [14 + i * 4, 0] }) }, { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }}>
        <Pressable accessibilityRole="button" accessibilityLabel={action.label} onPress={() => go(action.mode)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 999, paddingVertical: 10, paddingLeft: 12, paddingRight: 16, shadowColor: '#000', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.25, shadowRadius: 9, elevation: 8 }}>
          <View style={{ width: 36, height: 36, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardInner }}>
            <Icon color={C.coral} size={18} />
          </View>
          <View style={{ gap: 1 }}>
            <Text style={{ color: C.text, fontSize: 13, fontWeight: '800' }}>{action.label}</Text>
            <Text style={{ color: C.muted, fontSize: 11 }}>{action.note}</Text>
          </View>
        </Pressable>
      </Animated.View>;
    })}
    <Pressable accessibilityRole="button" accessibilityLabel={open ? 'Close add meal menu' : 'Add meal'} accessibilityState={{ expanded: open }} onPress={toggle}
      style={{ width: 62, height: 62, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: C.coral, borderWidth: 2, borderColor: C.line, shadowColor: '#000', shadowOffset: { width: 0, height: 7 }, shadowOpacity: 0.32, shadowRadius: 12, elevation: 10 }}>
      {open ? <X color={C.onAccent} size={27} /> : <Plus color={C.onAccent} size={30} />}
    </Pressable>
  </View>;
}
