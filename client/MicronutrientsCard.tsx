import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Text, View } from 'react-native';
import Check from 'lucide-react-native/icons/check';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronUp from 'lucide-react-native/icons/chevron-up';
import type { FoodLog } from '../shared/types';
import { formatMicroValue, microPercentSpokenLabel, microRowTone, MICRO_TARGETS, microSummary as summarizeMicros, spokenMicroLabel, type MicroRow, type MicroSummary, type MicroTarget } from '../shared/microSummary';
import { getLoadedBundledFoods, isBundledFoodsLoaded, loadIndianFoods, subscribeBundledFoodsLoaded } from '../src/services/indianFoods';
import { hapticTabSelect } from '../src/utils/haptics';
import { scheduleAfterUiIdle } from '../src/utils/uiIdle';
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

const noCatalogueSubscription = () => () => {};
const catalogueNotRequested = () => false;
export function useFoodCatalogueReady(enabled = true): boolean {
  const ready = useSyncExternalStore(enabled ? subscribeBundledFoodsLoaded : noCatalogueSubscription, enabled ? isBundledFoodsLoaded : catalogueNotRequested, enabled ? isBundledFoodsLoaded : catalogueNotRequested);
  useEffect(() => {
    if (!enabled || ready) return;
    // Never block the first paint or active gesture. Other consumers can
    // initiate the same coalesced load; every subscriber sees completion.
    return scheduleAfterUiIdle(() => { void loadIndianFoods().catch(() => undefined); });
  }, [enabled, ready]);
  return ready;
}

const estimatedPercentLabel = (label: string, estimated: boolean, partial = false) => {
  if (label === 'Unknown') return '—';
  const incomplete = partial || label.includes(' partial') || label.startsWith('≥') || label.endsWith('*');
  const base = label.replace(/^≈?≥?/, '').replace(/\s+partial.*$/, '').replace(/\*$/, '');
  return ((estimated || label.startsWith('≈')) ? '≈' : '') + base + (incomplete ? '*' : '');
};
const estimatedSpokenPercent = (row: MicroRow) => row.estimated
  ? (row.coveragePct < 100 ? 'Estimated partial total, ' : 'Estimated ') + microPercentSpokenLabel(row.exactPct, false)
  : microPercentSpokenLabel(row.exactPct, row.coveragePct < 100);

export function LowChips({ low, onPress }: { low: MicroRow[]; onPress?: () => void }) {
  if (!low.length) return null;
  const chipStyle = {
    flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6,
    minHeight: 44, backgroundColor: C.cardInner, borderColor: C.line,
    borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 10,
  };
  const chipText = (row: MicroRow) => <>
    <Text style={{ color: C.text, fontSize: 12, fontWeight: '800' }}>{row.label}</Text>
    <Text style={{ color: C[microRowTone(row.key, row.exactPct)], fontSize: 12, fontWeight: '900' }}>{estimatedPercentLabel(row.pctLabel, Boolean(row.estimated), row.coveragePct < 100)}</Text>
  </>;
  // Without its own action the chip is visual only. The card around it
  // carries one button label, so chips never nest a second button.
  if (!onPress) {
    return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {low.map(row => <View key={row.key} style={chipStyle}>{chipText(row)}</View>)}
    </View>;
  }
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
    {low.map(row => <FeedbackPressable key={row.key} accessibilityRole="button"
      accessibilityLabel={'Low nutrient ' + row.label + ' ' + estimatedSpokenPercent(row) + ' of daily value'}
      accessibilityHint="Opens the full vitamins and minerals list"
      onPress={onPress} style={chipStyle}>
      {chipText(row)}
    </FeedbackPressable>)}
  </View>;
}

function MicronutrientsCard({ entries, defaultExpanded = false }: { entries: FoodLog[]; defaultExpanded?: boolean }) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const catalogueReady = useFoodCatalogueReady();
  const summary = useMemo(() => microSummary(entries), [entries, catalogueReady]);
  const groupedRows = useMemo(() => {
    const groups: Record<'vitamins' | 'minerals' | 'other', MicroRow[]> = { vitamins: [], minerals: [], other: [] };
    for (const row of summary.rows) {
      if (row.group === 'vitamins' || row.group === 'minerals' || row.group === 'other') {
        groups[row.group].push(row);
      }
    }
    return groups;
  }, [summary.rows]);
  const estimatedVitamins = groupedRows.vitamins.some(row => row.estimated);
  const estimatedMinerals = groupedRows.minerals.some(row => row.estimated);
  const hasEstimate = estimatedVitamins || estimatedMinerals || groupedRows.other.some(row => row.estimated);
  const toggle = () => { void hapticTabSelect(); setExpanded(v => !v); };
  return <Card>
    <FeedbackPressable accessibilityRole="button" accessibilityLabel="Toggle full vitamins and minerals list" accessibilityState={{ expanded }} onPress={toggle} style={s.row}>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={s.label}>Vitamins and Minerals</Text>
        <Text style={s.sub}>{summary.matched ? hasEstimate ? 'Includes estimated nutrients' : 'From your food log' : entries.length ? 'Nutrition data unavailable' : 'Log foods to see your nutrients'}</Text>
      </View>
      {expanded ? <ChevronUp color={C.muted} size={20} /> : <ChevronDown color={C.muted} size={20} />}
    </FeedbackPressable>
    {([['Vitamins', summary.vitaminsPct, summary.vitaminsPctLabel, C.lavender, estimatedVitamins], ['Minerals', summary.mineralsPct, summary.mineralsPctLabel, C.periwinkle, estimatedMinerals]] as const).map(([label, pct, pctLabel, color, estimated]) => <View key={label} style={{ gap: 6 }}>
      <View style={s.row}><Text style={{ color: C.text, fontSize: 14, fontWeight: '800' }}>{label}</Text><Text style={{ color, fontSize: 16, fontWeight: '900' }}>{estimatedPercentLabel(pctLabel, estimated, pctLabel.startsWith('≥'))}</Text></View>
      <Progress value={(pct ?? 0) / 100} color={color} accessibilityLabel={label + ' progress'} accessibilityValueText={(estimated ? 'Estimated, ' : '') + spokenMicroLabel(pctLabel)} />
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
        {groupedRows[group].map(row => <View key={row.key} style={{ gap: 5 }}>
          <View style={s.row}>
            <Text style={[s.sub, { fontSize: 12 }]}>{row.label}</Text>
            <Text style={[s.sub, { fontSize: 12, color: C.text, fontWeight: '700' }]}>{row.known ? ((row.estimated ? '≈' : '') + formatMicroValue(row.value) + (row.coveragePct < 100 ? '*' : '')) + ' / ' + formatMicroValue(row.rda) + ' ' + row.unit + ' (' + estimatedPercentLabel(row.pctLabel, Boolean(row.estimated), row.coveragePct < 100) + ')' : '—'}</Text>
          </View>
          <Progress value={row.value / row.rda} color={C[microRowTone(row.key, row.exactPct)]} accessibilityLabel={row.label + ' progress'} accessibilityValueText={row.known ? estimatedSpokenPercent(row) + ' of daily value' : 'Unknown'} />
        </View>)}
      </View>)}
      <Text style={[s.sub, { fontSize: 11 }]}>≈ estimated · * partial total · — no data.</Text>
    </View>}
  </Card>;
}

export default React.memo(MicronutrientsCard);
