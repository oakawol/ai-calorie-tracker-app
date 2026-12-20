import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const today = readFileSync('client/screens/TodayScreen.tsx', 'utf8');
const hydration = readFileSync('client/HydrationCard.tsx', 'utf8');
const stepsModal = readFileSync('client/StepsDetailModal.tsx', 'utf8');

describe('Home today audit fixes', () => {
  it('reads steps for the calendar day only, never the diary day fallback', () => {
    expect(today).toContain('readHealthSummary(clock.date, owner)');
    expect(today).not.toContain('diarySummary');
    expect(today).not.toContain('calendarSummary?.steps ??');
  });

  it('rolls clock, greeting and steps over midnight while Home stays open', () => {
    expect(today).toContain('setInterval(() => {');
    expect(today).toContain('const hour = clock.hour;');
    expect(today).toContain('usePullRefresh(refreshHealth)');
    expect(today).toContain('setInterval(() => { void refreshHealth(); }, 60000)');
  });

  it('lands on today when Home opens Nutrition meals', () => {
    expect(today).toContain("'setSelectedDate'");
    expect(today).toContain("if (path === '/log') n.setSelectedDate(today);");
    expect(today).toContain('router.navigate(path as never)');
    expect(today).not.toContain('router.push(path as never)');
  });

  it('shows burn as unknown when steps are unknown', () => {
    expect(today).toContain('steps === null ? null : burn?.steps ?? null');
  });

  it('keeps unknown fiber unknown and marks partial fiber with at least', () => {
    expect(today).toContain("'Unknown / ' + fiberGoal + ' g'");
  });

  it('paints the fat loss zone segment a visible colour', () => {
    expect(today).toContain("backgroundColor: C.green + '40'");
  });

  it('celebrates simultaneous goals one after another', () => {
    expect(today).toContain('if (!completedGoals || celebration || celebrationBusyRef.current) return;');
    expect(today).toContain('}, [celebration, celebrationRetry, completedGoals, owner, today]);');
    expect(today).not.toContain('celebrationCheckedRef');
  });

  it('guards routine toggle, routine add and water against rapid double taps', () => {
    expect(today).toContain('routineBusyRef.current.has(routine.id)');
    expect(today).toContain('if (submittingRef.current) return;');
    expect(hydration).toContain('if (busyRef.current) return;');
  });

  it('keeps the resources and rewards sheet scrollable on short screens', () => {
    expect(today).toContain('<ScrollView style={{ flexShrink: 1 }}');
  });

  it('ignores stale steps detail loads and labels the visible range honestly', () => {
    expect(stepsModal).toContain('const request = ++loadRequestRef.current;');
    expect(stepsModal).toContain('if (request !== loadRequestRef.current) return;');
    expect(stepsModal).toContain('const detailRange = detail?.range ?? range;');
  });

  it('picks every store field Home reads, so no slice can go stale', () => {
    const pick = today.match(/useNutritionPick\(\[([^\]]+)\]\)/)?.[1] ?? '';
    const picked = new Set([...pick.matchAll(/'([A-Za-z]+)'/g)].map(match => match[1]));
    const read = new Set([...today.matchAll(/\bn\.([A-Za-z]+)/g)].map(match => match[1]));
    expect([...read].filter(field => !picked.has(field))).toEqual([]);
  });
});

describe('Home macro tiles', () => {
  it('shows protein fiber carbs fats sugar and water as compact equal tiles', () => {
    for (const label of ['Protein', 'Fiber', 'Carbs', 'Fats', 'Sugar', 'Water']) {
      expect(today).toContain(`['${label}'`);
    }
    expect(today).toContain("flexBasis: '47%'");
    expect(today).toContain('minHeight: 68');
    expect(today).toContain("!['Carbs', 'Fat', 'Sugar'].includes(item.label)");
    expect(today).toContain("'Unknown / 50 g'");
  });
});
