import React, { useEffect, useMemo, useState } from 'react';
import { InteractionManager, Text, View } from 'react-native';
import Check from 'lucide-react-native/icons/check';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronUp from 'lucide-react-native/icons/chevron-up';
import type { FoodLog } from '../shared/types';
import { formatMicroValue, MICRO_TARGETS, microSummary as summarizeMicros, type MicroRow, type MicroSummary, type MicroTarget } from '../shared/microSummary';
import { getLoadedBundledFoods, isBundledFoodsLoaded, loadIndianFoods } from '../src/services/indianFoods';
import { hapticTabSelect } from '../src/utils/haptics';
import { C, Card, Progress, s } from './ui';
import { FeedbackPressable } from './Motion';

export { MICRO_TARGETS };
export type { MicroRow, MicroSummary, MicroTarget };
/**
 * Uses the catalogue only when it is already loaded, so Home first paint
 * never waits for the lazy food data. Screens rerender through
 * useFoodCatalogueReady once loading finishes.
 */
const summaryCache = new WeakMap<readonly FoodLog[], WeakMap<object, MicroSummary>>();
export function microSummary(entries: readonly FoodLog[]): MicroSummary {
  const catalogue = getLoadedBundledFoods();
  let byCatalogue = summaryCache.get(entries);
  if (!byCatalogue) {
    byCatalogue = new WeakMap();
    summaryCache.set(entries, byCatalogue);
  }
  const cached = byCatalogue.get(catalogue);
  if (cached) return cached;
  const summary = summarizeMicros(entries, catalogue);
  byCatalogue.set(catalogue, summary);
  return summary;
}

export function useFoodCatalogueReady(): boolean {
  const [ready, setReady] = useState(isBundledFoodsLoaded);
  useEffect(() => {
    if (ready) return undefined;
    // Home mounts this hook on the first frame, but the catalogue parse
    // must not compete with splash and first scroll. Totals render from
    // the entries alone, then recompute when the catalogue lands. A
    // screen that truly needs search loads it on its own first focus,
    // and the hard fallback guarantees this still fills in on its own.
    let active = true;
    let started = false;
    let delayTimer: ReturnType<typeof setTimeout> | null = null;
    const load = () => {
      if (started) return;
      started = true;
      void loadIndianFoods().then(() => { if (active) setReady(true); }).catch(() => undefined);
    };
    const task = InteractionManager.runAfterInteractions(() => {
      delayTimer = setTimeout(load, 1400);
    });
    const fallback = setTimeout(load, 3200);
    return () => {
      active = false;
      task.cancel();
      clearTimeout(fallback);
      if (delayTimer) clearTimeout(delayTimer);
    };
  }, [ready]);
  return ready;
}

export function LowChips({ low, onPress }: { low: MicroRow[]; onPress?: () => void }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
    {low.map(row => <FeedbackPressable key={row.key} accessibilityRole="button" accessibilityLabel={'Low nutrient ' + row.label + ' ' + row.pctLabel.replace('%', ' percent')} onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6 }}>
      <Text style={{ color: C.text, fontSize: 12, fontWeight: '800' }}>{row.label}</Text>
      <Text style={{ color: (row.exactPct ?? 0) >= 50 ? C.green : C.coral, fontSize: 12, fontWeight: '900' }}>{row.pctLabel}</Text>
    </FeedbackPressable>)}
  </View>;
}

export default function MicronutrientsCard({ entries, defaultExpanded = false }: { entries: FoodLog[]; defaultExpanded?: boolean }) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const catalogueReady = useFoodCatalogueReady();
  const summary = useMemo(() => microSummary(entries), [entries, catalogueReady]);
  const toggle = () => { void hapticTabSelect(); setExpanded(v => !v); };
  return <Card>
    <FeedbackPressable accessibilityRole="button" accessibilityLabel="Toggle full vitamins and minerals list" accessibilityState={{ expanded }} onPress={toggle} style={s.row}>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={s.label}>Vitamins and Minerals</Text>
        <Text style={s.sub}>{summary.matched ? 'Estimated from ' + summary.matched + ' of ' + summary.totalEntries + ' foods. Coverage ' + summary.coveragePct + ' percent.' : 'Add ingredient quantities or a matched food to estimate vitamins and minerals.'}</Text>
      </View>
      {expanded ? <ChevronUp color={C.muted} size={20} /> : <ChevronDown color={C.muted} size={20} />}
    </FeedbackPressable>
    {([['Vitamins', summary.vitaminsPct, summary.vitaminsPctLabel, C.lavender], ['Minerals', summary.mineralsPct, summary.mineralsPctLabel, C.periwinkle]] as const).map(([label, pct, pctLabel, color]) => <View key={label} style={{ gap: 6 }}>
      <View style={s.row}><Text style={{ color: C.text, fontSize: 14, fontWeight: '800' }}>{label}</Text><Text style={{ color, fontSize: 16, fontWeight: '900' }}>{pctLabel}</Text></View>
      <Progress value={(pct ?? 0) / 100} color={color} />
    </View>)}
    <LowChips low={summary.low} onPress={toggle} />
    {expanded && <View style={{ gap: 12 }}>
      {(['vitamins', 'minerals', 'other'] as const).map(group => <View key={group} style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <View style={{ width: 20, height: 20, borderRadius: 6, backgroundColor: C.coral, borderColor: C.coral, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Check color={C.onAccent} size={13} strokeWidth={3.2} />
          </View>
          <Text style={{ color: C.text, fontSize: 13, fontWeight: '900', textTransform: 'capitalize' }}>{group === 'other' ? 'Fiber sugar and limits' : group}</Text>
        </View>
        {summary.rows.filter(row => row.group === group).map(row => <View key={row.key} style={{ gap: 5 }}>
          <View style={s.row}>
            <Text style={[s.sub, { fontSize: 12 }]}>{row.label}</Text>
            <Text style={[s.sub, { fontSize: 12, color: C.text, fontWeight: '700' }]}>{row.known ? row.valueLabel + ' / ' + formatMicroValue(row.rda) + ' ' + row.unit + ' (' + row.pctLabel + ')' + (row.coveragePct < 100 ? ' · ' + row.coverageLabel + ' known' : '') : 'Unknown'}</Text>
          </View>
          <Progress value={row.value / row.rda} color={(row.exactPct ?? 0) >= 70 ? C.green : (row.exactPct ?? 0) >= 35 ? C.yellow : C.coral} />
        </View>)}
      </View>)}
      <Text style={[s.sub, { fontSize: 11 }]}>Daily values are general guidance. Unknown nutrients stay blank and are never counted as zero.</Text>
    </View>}
  </Card>;
}
