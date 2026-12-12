import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { RESHAPE_APP_ICONS, setReshapeAppIcon, type ReshapeIconKey } from '../src/services/appIcon';
import { hapticTabSelect } from '../src/utils/haptics';
import { C, Card, s } from './ui';

export default function AppIconPicker() {
  const [selected, setSelected] = useState<ReshapeIconKey>('default');
  const [status, setStatus] = useState('');

  const handleSelect = async (key: ReshapeIconKey) => {
    void hapticTabSelect();
    setSelected(key);
    const res = await setReshapeAppIcon(key);
    setStatus(res.applied ? 'Home Screen icon updated!' : 'Preview selected (requires iOS native build to apply).');
  };

  return (
    <Card style={{ gap: 12 }}>
      <Text style={s.label}>App Icon</Text>
      <Text style={s.sub}>Personalize your iPhone Home Screen icon.</Text>
      <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
        {RESHAPE_APP_ICONS.map((item) => {
          const active = selected === item.key;
          return (
            <Pressable
              key={item.key}
              accessibilityLabel={`Select ${item.label} app icon`}
              onPress={() => void handleSelect(item.key)}
              style={{ alignItems: 'center', gap: 6 }}
            >
              <View
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 14,
                  backgroundColor: item.bg,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: active ? 2.5 : 1,
                  borderColor: active ? C.coral : '#FFFFFF22',
                }}
              >
                <View
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 13,
                    borderWidth: 4,
                    borderColor: item.ring,
                  }}
                />
              </View>
              <Text style={{ color: active ? C.coral : C.muted, fontSize: 11, fontWeight: '600' }}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {!!status && <Text style={[s.sub, { fontSize: 12 }]}>{status}</Text>}
    </Card>
  );
}
