import React, { useEffect, useRef } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { getFestivalForDate, VRAT_QUICK_FOODS, type VratQuickFood } from '../src/data/indianFestivals';
import { useNutrition } from '../src/store';
import { hapticFoodUploaded, hapticGoalCelebration, hapticTabSelect } from '../src/utils/haptics';
import { C, Card, s } from './ui';

interface FestiveBannerProps {
  selectedDate: string;
  festiveMode: boolean;
  onToggleFestiveMode: () => void;
}

export default function FestiveBanner({ selectedDate, festiveMode, onToggleFestiveMode }: FestiveBannerProps) {
  const n = useNutrition();
  const festival = getFestivalForDate(selectedDate);
  const lastCelebratedRef = useRef<string | null>(null);

  useEffect(() => {
    if (festival && lastCelebratedRef.current !== festival.date) {
      lastCelebratedRef.current = festival.date;
      void hapticGoalCelebration();
    }
  }, [festival]);

  if (!festival) return null;

  const quickLogVrat = async (item: VratQuickFood) => {
    await n.addFood(
      {
        id: item.id,
        name: item.name,
        serving: item.serving,
        macros: item.macros,
        source: 'manual',
      },
      'snack',
      selectedDate
    );
    void hapticFoodUploaded();
  };

  return (
    <Card style={{ borderColor: '#FF6B4A40', backgroundColor: '#19141C' }}>
      <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[s.label, { color: C.coral }]}>
            {festival.emoji} {festival.name}
          </Text>
          <Text style={s.sub}>{festival.greeting}</Text>
        </View>
        {festival.isFeastDay && (
          <Pressable
            accessibilityLabel="Toggle Festive Mode"
            onPress={() => {
              void hapticTabSelect();
              onToggleFestiveMode();
            }}
            style={[
              s.pill,
              {
                backgroundColor: festiveMode ? '#FF6B4A28' : '#FFFFFF10',
                borderColor: festiveMode ? C.coral : '#FFFFFF18',
                borderWidth: 1,
              },
            ]}
          >
            <Text style={{ color: festiveMode ? C.coral : C.muted, fontSize: 12, fontWeight: '600' }}>
              {festiveMode ? 'Festive +20% ON' : 'Festive Mode'}
            </Text>
          </Pressable>
        )}
      </View>

      {festival.isFastingDay && (
        <View style={{ marginTop: 12, gap: 8 }}>
          <Text style={[s.sub, { fontSize: 12 }]}>Fasting / Vrat Quick-Log (1-tap):</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {VRAT_QUICK_FOODS.map((item) => (
              <Pressable
                key={item.id}
                accessibilityLabel={`Quick log ${item.name}`}
                onPress={() => void quickLogVrat(item)}
                style={[
                  s.pill,
                  {
                    backgroundColor: '#FFFFFF0D',
                    borderColor: '#FFFFFF1A',
                    borderWidth: 1,
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                  },
                ]}
              >
                <Text style={{ color: C.text, fontSize: 12, fontWeight: '500' }}>
                  + {item.name} ({item.macros.calories} kcal)
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
    </Card>
  );
}
