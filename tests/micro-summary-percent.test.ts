import { describe, expect, it } from 'vitest';
import { microSummary } from '../shared/microSummary';
import type { FoodLog } from '../shared/types';

const log = (patch: Partial<FoodLog>): FoodLog => ({
  id: 'log',
  name: 'Custom food',
  serving: '1 serving',
  source: 'manual',
  macros: { calories: 100, protein: 5, carbs: 10, fat: 3 },
  date: '2026-12-17',
  meal: 'lunch',
  createdAt: '2026-12-17T06:00:00.000Z',
  ...patch,
});

describe('micronutrient percentages', () => {
  it('keeps tiny positive totals below one percent instead of rounding them to zero', () => {
    const summary = microSummary([log({
      micronutrients: {
        vitamin_a_mcg: 4,
        vitamin_c_mg: 0.4,
        vitamin_d_mcg: 0.04,
        vitamin_b12_mcg: 0.01,
        vitamin_b3_mg: 8,
        calcium_mg: 500,
        iron_mg: 9,
      },
    })], []);
    const row = (key: string) => summary.rows.find(item => item.key === key)!;

    expect(row('vitamin_a_mcg')).toMatchObject({ value: 4, pct: 0, pctLabel: '<1%', known: true });
    expect(row('vitamin_d_mcg')).toMatchObject({ value: 0.04, valueLabel: '0.04', pctLabel: '<1%' });
    expect(row('vitamin_b12_mcg').pctLabel).toBe('<1%');
    expect(summary.vitaminsPct).toBe(10);
    expect(summary.mineralsPct).toBe(50);
    expect(summary.low.map(item => item.label)).toEqual(['Vitamin D', 'Vitamin B12', 'Iron', 'Calcium']);
    expect(summary.low.slice(0, 2).map(item => item.pctLabel)).toEqual(['<1%', '<1%']);
  });

  it('shows the lowest vitamins and minerals so both overall bars are represented', () => {
    const summary = microSummary([log({
      micronutrients: {
        vitamin_a_mcg: 0,
        vitamin_c_mg: 0,
        vitamin_d_mcg: 0,
        vitamin_b12_mcg: 0,
        vitamin_b3_mg: 8,
        calcium_mg: 500,
        iron_mg: 9,
        potassium_mg: 1750,
        magnesium_mg: 200,
        zinc_mg: 5.5,
      },
    })], []);

    expect(summary.vitaminsPct).toBe(10);
    expect(summary.mineralsPct).toBe(50);
    expect(summary.low.map(item => [item.label, item.pctLabel])).toEqual([
      ['Vitamin A', '0%'],
      ['Vitamin C', '0%'],
      ['Iron', '50%'],
      ['Calcium', '50%'],
    ]);
  });

  it('keeps missing nutrients unknown while preserving a real known zero', () => {
    const summary = microSummary([log({
      micronutrients: { vitamin_a_mcg: 0, calcium_mg: 0 },
    })], []);
    const row = (key: string) => summary.rows.find(item => item.key === key)!;

    expect(row('vitamin_a_mcg')).toMatchObject({ known: true, pctLabel: '0%' });
    expect(row('vitamin_c_mg')).toMatchObject({ known: false, pctLabel: 'Unknown' });
    expect(row('iron_mg')).toMatchObject({ known: false, pctLabel: 'Unknown' });
    expect(summary.low.map(item => item.label)).toEqual(['Vitamin A', 'Calcium']);
    expect(summary.vitaminsKnown).toBe(1);
    expect(summary.mineralsKnown).toBe(1);
  });

  it('marks partial coverage percentages as a floor', () => {
    const summary = microSummary([
      log({ id: 'known', micronutrients: { vitamin_a_mcg: 90 } }),
      log({ id: 'unknown', name: 'Mystery food' }),
    ], []);
    const vitaminA = summary.rows.find(item => item.key === 'vitamin_a_mcg')!;

    expect(vitaminA).toMatchObject({ known: true, coveragePct: 50, pct: 10, pctLabel: '≥10%', valueLabel: '≥90' });
  });

  it('averages exact percentages before rounding the group result', () => {
    const summary = microSummary([log({
      micronutrients: { vitamin_b3_mg: 0.2384, vitamin_b6_mg: 0.01937 },
    })], []);

    expect(summary.rows.find(item => item.key === 'vitamin_b3_mg')?.pct).toBe(1);
    expect(summary.rows.find(item => item.key === 'vitamin_b6_mg')?.pct).toBe(1);
    expect(summary.vitaminsPct).toBe(1);

    const tiny = microSummary([log({ micronutrients: { vitamin_a_mcg: 4 } })], []);
    expect(tiny.vitaminsPct).toBe(0);
    expect(tiny.vitaminsPctLabel).toBe('<1% partial 1 of 11 known');
    expect(tiny.mineralsPctLabel).toBe('Unknown');
  });

  it('does not lose a known nutrient when coverage rounds below one percent', () => {
    const entries = [
      log({ id: 'known', micronutrients: { vitamin_a_mcg: 900 } }),
      ...Array.from({ length: 200 }, (_, index) => log({ id: `unknown-${index}`, name: 'Mystery food' })),
    ];
    const vitaminA = microSummary(entries, []).rows.find(item => item.key === 'vitamin_a_mcg')!;

    expect(vitaminA.known).toBe(true);
    expect(vitaminA.coverageLabel).toBe('<1%');
    expect(vitaminA.pctLabel).toBe('≥100%');
  });
});
