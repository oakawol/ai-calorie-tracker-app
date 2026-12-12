import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NutritionProvider } from '../src/store';
import './global.css';
export default function RootLayout() {
  return <GestureHandlerRootView style={{ flex: 1 }}><SafeAreaProvider><NutritionProvider>
    <StatusBar style="light" /><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#0A0A0F' }, animation: 'fade' }} />
  </NutritionProvider></SafeAreaProvider></GestureHandlerRootView>;
}
