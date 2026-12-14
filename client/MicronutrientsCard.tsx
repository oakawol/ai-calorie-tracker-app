import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Check, ChevronDown, ChevronUp } from 'lucide-react-native';
import type { FoodLog, IndianFood, Micronutrients } from '../shared/types';
import { getBundledIndianFoods } from '../src/services/indianFoods';
import { hapticTabSelect } from '../src/utils/haptics';
import { C, Card, Progress, s } from './ui';

const FOODS = getBundledIndianFoods();
const BY_ID = new Map<string, IndianFood>(FOODS.map(f => [f.id, f]));
const BY_NAME = new Map<string, IndianFood>(FOODS.map(f => [f.name.toLowerCase(), f]));

export interface MicroTarget { key: keyof Micronutrients; label: string; unit: string; rda: number; group: 'vitamins' | 'minerals' | 'other' }

export const MICRO_TARGETS: MicroTarget[] = [
  { key: 'vitamin_a_mcg', label: 'Vitamin A', unit: 'mcg', rda: 900, group: 'vitamins' },
  { key: 'vitamin_c_mg', label: 'Vitamin C', unit: 'mg', rda: 90, group: 'vitamins' },
  { key: 'vitamin_d_mcg', label: 'Vitamin D', unit: 'mcg', rda: 15, group: 'vitamins' },
  { key: 'vitamin_e_mg', label: 'Vitamin E', unit: 'mg', rda: 15, group: 'vitamins' },
  { key: 'vitamin_k_mcg', label: 'Vitamin K', unit: 'mcg', rda: 120, group: 'vitamins' },
  { key: 'vitamin_b1_mg', label: 'Vitamin B1', unit: 'mg', rda: 1.2, group: 'vitamins' },
  { key: 'vitamin_b2_mg', label: 'Vitamin B2', unit: 'mg', rda: 1.3, group: 'vitamins' },
  { key: 'vitamin_b3_mg', label: 'Vitamin B3', unit: 'mg', rda: 16, group: 'vitamins' },
  { key: 'vitamin_b6_mg', label: 'Vitamin B6', unit: 'mg', rda: 1.3, group: 'vitamins' },
  { key: 'vitamin_b12_mcg', label: 'Vitamin B12', unit: 'mcg', rda: 2.4, group: 'vitamins' },
  { key: 'folate_mcg', label: 'Folate', unit: 'mcg', rda: 400, group: 'vitamins' },
  { key: 'iron_mg', label: 'Iron', unit: 'mg', rda: 18, group: 'minerals' },
  { key: 'calcium_mg', label: 'Calcium', unit: 'mg', rda: 1000, group: 'minerals' },
  { key: 'potassium_mg', label: 'Potassium', unit: 'mg', rda: 3500, group: 'minerals' },
  { key: 'magnesium_mg', label: 'Magnesium', unit: 'mg', rda: 400, group: 'minerals' },
  { key: 'zinc_mg', label: 'Zinc', unit: 'mg', rda: 11, group: 'minerals' },
  { key: 'fiber_g', label: 'Fiber', unit: 'g', rda: 30, group: 'other' },
  { key: 'sugar_g', label: 'Sugar', unit: 'g', rda: 50, group: 'other' },
  { key: 'sodium_mg', label: 'Sodium', unit: 'mg', rda: 2300, group: 'other' },
  { key: 'saturated_fat_g', label: 'Saturated fat', unit: 'g', rda: 20, group: 'other' },
];

export interface MicroRow extends MicroTarget { value: number; pct: number }
export interface MicroSummary {
  rows: MicroRow[];
  vitaminsPct: number;
  mineralsPct: number;
  low: MicroRow[];
  fiberG: number;
  sugarG: number;
  matched: number;
}

function servingMultiplier(entry: FoodLog): number {
  const match = entry.serving.match(/^\s*([\d.]+)\s*[×x]/i);
  const value = match ? Number(match[1]) : 1;
  return Number.isFinite(value) && value > 0 && value <= 100 ? value : 1;
}

export function microSummary(entries: readonly FoodLog[]): MicroSummary {
  const totals = new Map<keyof Micronutrients, number>();
  let matched = 0;
  for (const entry of entries) {
    const food = (entry.foodId ? BY_ID.get(entry.foodId) : undefined) ?? BY_NAME.get(entry.name.toLowerCase());
    const micros = food?.micronutrients;
    const scale = servingMultiplier(entry);
    let entryMatched = false;
    if (micros) {
      entryMatched = true;
      for (const target of MICRO_TARGETS) {
        totals.set(target.key, (totals.get(target.key) ?? 0) + (micros[target.key] ?? 0) * scale);
      }
    } else {
      const direct: [keyof Micronutrients, number | undefined][] = [
        ['fiber_g', entry.fiber], ['sugar_g', entry.sugar],
        ['sodium_mg', entry.sodiumMg], ['saturated_fat_g', entry.saturatedFat],
      ];
      for (const [key, value] of direct) {
        if (value !== undefined) {
          entryMatched = true;
          totals.set(key, (totals.get(key) ?? 0) + value * scale);
        }
      }
    }
    if (entryMatched) matched += 1;
  }
  const rows = MICRO_TARGETS.map(target => {
    const value = Math.round((totals.get(target.key) ?? 0) * 10) / 10;
    return { ...target, value, pct: Math.min(100, Math.round(value / target.rda * 100)) };
  });
  const groupPct = (group: MicroTarget['group']) => {
    const groupRows = rows.filter(row => row.group === group);
    return groupRows.length ? Math.round(groupRows.reduce((sum, row) => sum + row.pct, 0) / groupRows.length) : 0;
  };
  const low = rows.filter(row => row.group !== 'other').sort((a, b) => a.pct - b.pct).slice(0, 4);
  return {
    rows,
    vitaminsPct: groupPct('vitamins'),
    mineralsPct: groupPct('minerals'),
    low,
    fiberG: rows.find(row => row.key === 'fiber_g')?.value ?? 0,
    sugarG: rows.find(row => row.key === 'sugar_g')?.value ?? 0,
    matched,
  };
}

export function LowChips({ low, onPress }: { low: MicroRow[]; onPress?: () => void }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
    {low.map(row => <Pressable key={row.key} accessibilityRole="button" accessibilityLabel={'Low nutrient ' + row.label + ' ' + row.pct + ' percent'} onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6 }}>
      <Text style={{ color: '#4A2E18', fontSize: 12, fontWeight: '800' }}>{row.label}</Text>
      <Text style={{ color: row.pct >= 50 ? '#1F6B43' : '#B94727', fontSize: 12, fontWeight: '900' }}>{row.pct}%</Text>
    </Pressable>)}
  </View>;
}

export default function MicronutrientsCard({ entries, defaultExpanded = false }: { entries: FoodLog[]; defaultExpanded?: boolean }) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const summary = useMemo(() => microSummary(entries), [entries]);
  const toggle = () => { void hapticTabSelect(); setExpanded(v => !v); };
  return <Card>
    <Pressable accessibilityRole="button" accessibilityLabel="Toggle full vitamins and minerals list" accessibilityState={{ expanded }} onPress={toggle} style={s.row}>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={s.label}>Vitamins and Minerals</Text>
        <Text style={s.sub}>{summary.matched ? 'Estimated from ' + summary.matched + ' matched foods in your diary.' : 'Log a matched whole food to see vitamin and mineral estimates.'}</Text>
      </View>
      {expanded ? <ChevronUp color={C.muted} size={20} /> : <ChevronDown color={C.muted} size={20} />}
    </Pressable>
    {([['Vitamins', summary.vitaminsPct, C.yellow], ['Minerals', summary.mineralsPct, C.blue]] as const).map(([label, pct, color]) => <View key={label} style={{ gap: 6 }}>
      <View style={s.row}><Text style={{ color: C.text, fontSize: 14, fontWeight: '800' }}>{label}</Text><Text style={{ color, fontSize: 16, fontWeight: '900' }}>{pct}%</Text></View>
      <Progress value={pct / 100} color={color} />
    </View>)}
    <Text style={[s.sub, { fontSize: 12 }]}>Lowest right now. Tap a chip for the full list.</Text>
    <LowChips low={summary.low} onPress={toggle} />
    {expanded && <View style={{ gap: 12 }}>
      {(['vitamins', 'minerals', 'other'] as const).map(group => <View key={group} style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <View style={{ width: 20, height: 20, borderRadius: 6, backgroundColor: '#FFF1CF', borderColor: '#8A5A2B', borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-6deg' }] }}>
            <Check color="#4A2E18" size={13} strokeWidth={3.2} />
          </View>
          <Text style={{ color: C.text, fontSize: 13, fontWeight: '900', textTransform: 'capitalize' }}>{group === 'other' ? 'Fiber sugar and limits' : group}</Text>
        </View>
        {summary.rows.filter(row => row.group === group).map(row => <View key={row.key} style={{ gap: 5 }}>
          <View style={s.row}>
            <Text style={[s.sub, { fontSize: 12 }]}>{row.label}</Text>
            <Text style={[s.sub, { fontSize: 12, color: C.text, fontWeight: '700' }]}>{row.value} / {row.rda} {row.unit} ({row.pct}%)</Text>
          </View>
          <Progress value={row.value / row.rda} color={row.pct >= 70 ? C.green : row.pct >= 35 ? C.yellow : C.coral} />
        </View>)}
      </View>)}
      <Text style={[s.sub, { fontSize: 11 }]}>Daily values are general guidance. Unmatched foods cannot add to these estimates yet.</Text>
    </View>}
  </Card>;
}
