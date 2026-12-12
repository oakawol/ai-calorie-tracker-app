import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
export default function NotFound() { return <View style={{ flex: 1, backgroundColor: '#0A0A0F', alignItems: 'center', justifyContent: 'center', gap: 20 }}><Text style={{ color: 'white', fontSize: 24 }}>This page is off the menu.</Text><Pressable onPress={() => router.replace('/')}><Text style={{ color: '#FF6B4A' }}>Back to today</Text></Pressable></View>; }
