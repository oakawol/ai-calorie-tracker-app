import React, { useState } from 'react';
import { Text, View } from 'react-native';
import LottiePlayer, { type LottieDiagnostic } from './LottiePlayer';
import { C, s } from './ui';
import { FeedbackPressable } from './Motion';

const moon = require('../assets/weather/moon.json');
const flame = require('../assets/animations/streak-flame.json');

export default function AnimationDiagnosticCard() {
  const [diagnostic, setDiagnostic] = useState<LottieDiagnostic | null>(null);
  const [testKey, setTestKey] = useState(0);
  const status = diagnostic
    ? [
      `Native player ${diagnostic.nativeView ? 'yes' : 'no'}`,
      `Loaded ${diagnostic.loaded ? 'yes' : 'waiting'}`,
      `Failed ${diagnostic.failed ? 'yes' : 'no'}`,
      `Reduce Motion ${diagnostic.reducedMotion ? 'on' : 'off'}`,
      `Low Power ${diagnostic.lowPower ? 'on' : 'off'}`,
      `App ${diagnostic.appState}`,
      `Play calls ${diagnostic.playCalls}`,
      `Finish calls ${diagnostic.finishCalls}`,
      `Cancelled ${diagnostic.cancelledFinishes}`,
    ].join(' · ')
    : 'Checking animation player';

  return (
    <View style={{ gap: 10, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.cardInner, padding: 14 }}>
      <Text style={{ color: C.text, fontWeight: '900', fontSize: 15 }}>Animation test</Text>
      <Text style={s.sub}>Both icons below should move continuously.</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 28 }}>
        <LottiePlayer
          key={`moon:${testKey}`}
          source={moon}
          sourceKey={`diagnostic:moon:${testKey}`}
          width={92}
          height={92}
          active
          loop
          speed={1.5}
          forcePlay
          onDiagnostic={setDiagnostic}
          fallback={<Text style={{ color: C.coral, fontWeight: '900' }}>No native player</Text>}
        />
        <LottiePlayer
          key={`flame:${testKey}`}
          source={flame}
          sourceKey={`diagnostic:flame:${testKey}`}
          width={92}
          height={92}
          active
          loop
          speed={1.2}
          forcePlay
          fallback={<Text style={{ color: C.coral, fontWeight: '900' }}>No native player</Text>}
        />
      </View>
      <Text style={s.sub}>{status}</Text>
      <FeedbackPressable
        accessibilityRole="button"
        accessibilityLabel="Restart animation test"
        onPress={() => setTestKey(value => value + 1)}
        style={({ pressed }) => ({
          minHeight: 42,
          borderRadius: 999,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: C.coral,
          opacity: pressed ? 0.82 : 1,
        })}
      >
        <Text style={{ color: '#FFFFFF', fontWeight: '900' }}>Restart animation test</Text>
      </FeedbackPressable>
    </View>
  );
}
