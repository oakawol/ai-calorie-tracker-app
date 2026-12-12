import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import catalogue from '../data/indian-foods.json';
import type { FoodLog, IndianFood, Micronutrients } from '../shared/types';
import { hapticTabSelect } from '../src/utils/haptics';
import { C, Card, Progress, s } from './ui';

const FOODS_BY_NAME = new Map<string, IndianFood>(
  (catalogue as IndianFood[]).map((f) => [f.name.toLowerCase(), f])
);

const RDA_TARGETS: { key: keyof Micronutrients; label: string; unit: string; rda: number; color: string }[] = [
  { key: 'fiber_g', label: 'Fiber', unit: 'g', rda: 30, color: C.green },
  { key: 'vitamin_d_mcg', label: 'Vitamin D', unit: 'mcg', rda: 15, color: C.yellow },
  { key: 'vitamin_b12_mcg', label: 'Vitamin B12', unit: 'mcg', rda: 2.4, color: C.blue },
  { key: 'vitamin_c_mg', label: 'Vitamin C', unit: 'mg', rda: 90, color: C.coral },
  { key: 'vitamin_a_mcg', label: 'Vitamin A', unit: 'mcg', rda: 900, color: C.yellow },
  { key: 'iron_mg', label: 'Iron', unit: 'mg', rda: 18, color: C.coral },
  { key: 'calcium_mg', label: 'Calcium', unit: 'mg', rda: 1000, color: C.blue },
  { key: 'potassium_mg', label: 'Potassium', unit: 'mg', rda: 3500, color: C.green },
  { key: 'magnesium_mg', label: 'Magnesium', unit: 'mg', rda: 400, color: C.blue },
  { key: 'zinc_mg', label: 'Zinc', unit: 'mg', rda: 11, color: C.yellow },
];

export default function MicronutrientsCard({ entries }: { entries: FoodLog[] }) {
  const [expanded, setExpanded] = useState(false);

  const totals = useMemo(() => {
    const acc: Record<string, number> = {};
    for (const entry of entries) {
      const match = FOODS_BY_NAME.get(entry.name.toLowerCase());
      const micros = match?.micronutrients;
      if (!micros) continue;
      for (const item of RDA_TARGETS) {
        acc[item.key] = (acc[item.key] ?? 0) + (micros[item.key] ?? 0);
      }
    }
    return acc;
  }, [entries]);

  const visibleItems = expanded ? RDA_TARGETS : RDA_TARGETS.slice(0, 4);

  return (
    <Card>
      <Pressable
        accessibilityLabel="Toggle vitamins and minerals"
        onPress={() => {
          void hapticTabSelect();
          setExpanded((v) => !v);
        }}
        style={[s.row, { justifyContent: 'space-between' }]}
      >
        <View style={{ gap: 4 }}>
          <Text style={s.label}>Vitamins & Minerals</Text>
          <Text style={s.sub}>Daily % RDA from logged Indian & whole foods</Text>
        </View>
        {expanded ? <ChevronUp color={C.muted} size={20} /> : <ChevronDown color={C.muted} size={20} />}
      </Pressable>

      <View style={{ gap: 10 }}>
        {visibleItems.map((item) => {
          const val = Math.round((totals[item.key] ?? 0) * 10) / 10;
          const pct = Math.min(100, Math.round((val / item.rda) * 100));
          return (
            <View key={item.key} style={{ gap: 6 }}>
              <View style={s.row}>
                <Text style={s.sub}>{item.label}</Text>
                <Text style={[s.sub, { color: C.text }]}>
                  {val} / {item.rda} {item.unit} ({pct}%)
                </Text>
              </View>
              <Progress value={val / item.rda} color={item.color} />
            </View>
          );
        })}
      </View>
    </Card>
  );
}
