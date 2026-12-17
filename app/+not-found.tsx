import React from 'react';
import { View, Text } from 'react-native';
import { router } from 'expo-router';
import { C } from '../client/ui';
import { useAppTheme } from '../src/theme/ThemeContext';
import { FeedbackPressable } from '../client/Motion';

export default function NotFound() {
  useAppTheme();
  return (
    <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', gap: 20, paddingHorizontal: 24 }}>
      <Text style={{ color: C.text, fontSize: 24, fontWeight: '800', textAlign: 'center' }}>This page is off the menu.</Text>
      <FeedbackPressable
        accessibilityRole="button"
        accessibilityLabel="Back to today"
        hitSlop={10}
        onPress={() => router.replace('/')}
        style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 999, backgroundColor: C.card, borderWidth: 1, borderColor: C.line })}
      >
        <Text style={{ color: C.coral, fontSize: 16, fontWeight: '800' }}>Back to today</Text>
      </FeedbackPressable>
    </View>
  );
}
