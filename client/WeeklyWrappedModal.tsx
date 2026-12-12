import React from 'react';
import { Modal, Pressable, Share, Text, View } from 'react-native';
import { Flame, Share2, X } from 'lucide-react-native';
import { hapticGoalCelebration, hapticTabSelect } from '../src/utils/haptics';
import { C, Card, s } from './ui';

interface WeeklyWrappedModalProps {
  visible: boolean;
  onClose: () => void;
  streakDays: number;
  avgProteinG: number;
  mealsLogged: number;
  weightDeltaKg: number;
}

export default function WeeklyWrappedModal({
  visible,
  onClose,
  streakDays,
  avgProteinG,
  mealsLogged,
  weightDeltaKg,
}: WeeklyWrappedModalProps) {
  const deltaLabel =
    weightDeltaKg === 0
      ? '0.0 kg'
      : `${weightDeltaKg > 0 ? '+' : ''}${weightDeltaKg.toFixed(1)} kg`;

  const handleShare = async () => {
    void hapticGoalCelebration();
    await Share.share({
      message: `🔥 ${streakDays}-day Oakawol Calorie Tracker streak! Logged ${mealsLogged} meals this week, averaging ${Math.round(avgProteinG)}g protein/day (${deltaLabel} weight trend).`,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.78)',
          justifyContent: 'center',
          padding: 20,
        }}
      >
        <Card style={{ borderColor: '#FF6B4A50', backgroundColor: '#12121A', gap: 16 }}>
          <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
            <Text style={{ color: C.coral, fontSize: 12, fontWeight: '700', letterSpacing: 1.2 }}>
              WEEKLY WRAPPED
            </Text>
            <Pressable
              accessibilityLabel="Close Weekly Wrapped"
              onPress={() => {
                void hapticTabSelect();
                onClose();
              }}
            >
              <X color={C.muted} size={20} />
            </Pressable>
          </View>

          <Text style={{ color: C.text, fontSize: 24, fontWeight: '700' }}>
            Your week, in balance.
          </Text>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            <View style={{ flex: 1, minWidth: 120, backgroundColor: '#FFFFFF08', padding: 14, borderRadius: 14, gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Flame color={C.coral} size={16} />
                <Text style={s.sub}>Streak</Text>
              </View>
              <Text style={{ color: C.text, fontSize: 22, fontWeight: '700' }}>{streakDays} days</Text>
            </View>

            <View style={{ flex: 1, minWidth: 120, backgroundColor: '#FFFFFF08', padding: 14, borderRadius: 14, gap: 4 }}>
              <Text style={s.sub}>Avg Protein</Text>
              <Text style={{ color: C.green, fontSize: 22, fontWeight: '700' }}>{Math.round(avgProteinG)} g</Text>
            </View>

            <View style={{ flex: 1, minWidth: 120, backgroundColor: '#FFFFFF08', padding: 14, borderRadius: 14, gap: 4 }}>
              <Text style={s.sub}>Meals Logged</Text>
              <Text style={{ color: C.blue, fontSize: 22, fontWeight: '700' }}>{mealsLogged}</Text>
            </View>

            <View style={{ flex: 1, minWidth: 120, backgroundColor: '#FFFFFF08', padding: 14, borderRadius: 14, gap: 4 }}>
              <Text style={s.sub}>Weight Trend</Text>
              <Text style={{ color: C.yellow, fontSize: 22, fontWeight: '700' }}>{deltaLabel}</Text>
            </View>
          </View>

          <Pressable
            accessibilityLabel="Share Weekly Wrapped"
            onPress={() => void handleShare()}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              backgroundColor: C.coral,
              paddingVertical: 14,
              borderRadius: 14,
            }}
          >
            <Share2 color="#0A0A0F" size={18} />
            <Text style={{ color: '#0A0A0F', fontWeight: '700', fontSize: 15 }}>Share Summary</Text>
          </Pressable>
        </Card>
      </View>
    </Modal>
  );
}
