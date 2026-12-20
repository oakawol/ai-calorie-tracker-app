import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const screen = readFileSync('client/screens/LogScreen.tsx', 'utf8');
const panel = screen.slice(screen.indexOf('const FoodSearchPanel'), screen.indexOf('export default function LogScreen'));
const parent = screen.slice(screen.indexOf('export default function LogScreen'));

describe('food search instant typing', () => {
  it('keeps the search text inside an isolated memoized panel', () => {
    expect(panel).toContain('const FoodSearchPanel = React.memo(function FoodSearchPanel');
    expect(panel).toContain("const [query, setQuery] = useState('');");
    expect(parent).not.toContain("const [query, setQuery] = useState('');");
    expect(parent).toContain('<FoodSearchPanel');
  });

  it('updates the AI log label from the live query on every keystroke', () => {
    expect(panel).toContain('value={query} onChangeText={changeQuery}');
    expect(panel).toContain('AI log “{query.trim()}”');
    expect(panel).not.toContain('AI log “{debouncedQuery.trim()}”');
  });

  it('debounces only the expensive catalogue search and memoizes the list', () => {
    expect(panel).toContain('setTimeout(() => setDebouncedQuery(query), 120)');
    expect(panel).toContain('const results = useMemo(() => {');
    expect(panel).toContain('searchIndianFoods(debouncedQuery, indianFoods, recentFoods, 20)');
    expect(panel).not.toContain('logs: Parameters<typeof searchIndianFoods>');
    expect(panel).not.toContain('searchIndianFoods(query,');
    expect(parent).not.toContain('searchIndianFoods(');
  });

  it('always sends the latest full text when a card is tapped', () => {
    expect(panel).toContain('queryRef.current = value;');
    expect(panel).toContain('onAiLog(queryRef.current.trim())');
    expect(panel).toContain('const searched = queryRef.current.trim();');
    expect(panel).toContain('if (queryRef.current.trim() === searched) setPackaged(found);');
  });

  it('clears packaged results without rerendering the parent screen', () => {
    expect(panel).toContain('setPackaged(current => current.length ? [] : current);');
    expect(parent).not.toContain('setResults');
  });

  it('memoizes diary slices so micros do not recompute while typing', () => {
    expect(parent).toContain('const entries = useMemo(() => n.logs.filter');
    expect(parent).toContain('const micros = useMemo(() => microSummary(entries), [entries, catalogueReady]);');
  });
});
