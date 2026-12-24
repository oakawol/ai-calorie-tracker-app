import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lastSeenLabel } from '../shared/presenceStatus';

const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const count = (text: string, needle: string) => text.split(needle).length - 1;

const logScreen = read('client/screens/LogScreen.tsx');
const stepsDetail = read('client/StepsDetailModal.tsx');
const stepsCard = read('client/StepsChatCard.tsx');
const roomProfile = read('client/RoomProfile.tsx');
const presence = read('shared/presenceStatus.ts');
const journey = read('client/CurrentJourneyCard.tsx');
const progress = read('client/screens/ProgressScreen.tsx');
const weather = read('client/IndoreWeather.tsx');
const weatherIcon = read('client/AnimatedWeatherIcon.tsx');
const motion = read('client/Motion.tsx');
const ui = read('client/ui.tsx');
const companion = read('src/components/GlobalCompanion.tsx');
const aiChat = read('client/screens/AiChatScreen.tsx');
const mealPhoto = read('client/PrivateMealPhoto.tsx');
const avatar = read('client/ProfileAvatar.tsx');
const emojiPicker = read('client/EmojiReactionPicker.tsx');

describe('round 15 date strip and cached formatters', () => {
  it('uses fixed English names in the date strip with no Intl per cell', () => {
    expect(logScreen).toContain(
      "const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;",
    );
    expect(logScreen).toContain(
      "const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;",
    );
    expect(logScreen).toContain('WEEKDAY_SHORT[day.getDay()]');
    expect(logScreen).toContain('MONTH_SHORT[day.getMonth()]');
    const strip = logScreen.slice(logScreen.indexOf('const nutritionDateStrip'));
    expect(strip.slice(0, 2200)).not.toContain('toLocaleDateString');
    // The fixed names are exactly the en-US short names they replace.
    const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
    const month = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
    for (let day = 0; day < 7; day += 1) {
      // 2026-12-20 is a Sunday in UTC.
      expect(weekday.format(new Date(Date.UTC(2026, 11, 20 + day))))
        .toBe(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day]);
    }
    for (let index = 0; index < 12; index += 1) {
      expect(month.format(new Date(Date.UTC(2026, index, 15))))
        .toBe(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][index]);
    }
  });

  it('builds each Intl formatter once in steps, room, presence, journey, progress and weather', () => {
    for (const source of [stepsDetail, stepsCard, roomProfile, presence, journey, progress, weather]) {
      expect(source).not.toMatch(/\.toLocale(DateString|TimeString|String)\(/);
      expect(source).toContain('new Intl.DateTimeFormat(');
    }
    expect(count(stepsDetail, 'new Intl.')).toBe(4);
    expect(count(stepsCard, 'new Intl.')).toBe(3);
    expect(count(roomProfile, 'new Intl.')).toBe(2);
    expect(count(presence, 'new Intl.')).toBe(2);
    expect(presence).toContain('chatClockLabel(date.getTime())');
    expect(count(journey, 'new Intl.')).toBe(2);
    expect(count(progress, 'new Intl.')).toBe(2);
    expect(count(weather, 'new Intl.')).toBe(1);
  });

  it('keeps presence labels identical with the cached formatters', () => {
    const now = new Date(2026, 11, 16, 12, 0).getTime();
    const at = (year: number, month: number, day: number, hour: number, minute: number) =>
      new Date(year, month, day, hour, minute).getTime();
    expect(lastSeenLabel(at(2026, 11, 16, 0, 5), now)).toMatch(/^Last seen today /);
    expect(lastSeenLabel(at(2026, 11, 15, 22, 22), now)).toMatch(/^Last seen yesterday /);
    expect(lastSeenLabel(at(2026, 11, 13, 21, 30), now)).toMatch(/^Last seen 13 Dec /);
    expect(lastSeenLabel(at(2025, 10, 20, 9, 15), now)).toMatch(/^Last seen 20 Nov 2025 /);
    expect(lastSeenLabel(undefined, now)).toBe('Last seen a while ago');
  });

  it('computes shared render values once', () => {
    expect(count(weather, 'glassTokens(C)')).toBe(1);
    expect(count(weather, 'updatedClock(weather.updatedAt)')).toBe(1);
    expect(count(stepsDetail, 'glassTokens(C)')).toBe(1);
    expect(count(stepsDetail, 'distanceLabel(detail.totalDistanceMeters')).toBe(1);
    expect(count(stepsDetail, 'distanceLabel(selectedBucket.distanceMeters')).toBe(1);
    expect(count(journey, 'bulkPlan(weeklyRate, latestWeight)')).toBe(1);
    expect(count(roomProfile, 'sizeLabel(item.originalBytes || item.bytes)')).toBe(1);
    expect(stepsCard).toContain('const goalText = NUMBER_FORMAT.format(snapshot.goal);');
    expect(stepsCard).toContain('const burnText = NUMBER_FORMAT.format(snapshot.burnKcal);');
  });
});

describe('round 15 weather, motion and glass', () => {
  it('requires each weather Lottie only for its kind and caches it', () => {
    expect(weatherIcon).toContain('const SOURCE_LOADERS: Record<WeatherIconKind, () => unknown> = {');
    expect(weatherIcon).toContain('const sourceCache = new Map<WeatherIconKind, unknown>();');
    expect(weatherIcon).toContain('source = SOURCE_LOADERS[kind]();');
    expect(weatherIcon).toContain('source={weatherSource(kind)}');
    expect(weatherIcon).not.toContain('const SOURCES');
    for (const kind of ['sun', 'moon', 'cloud', 'rain', 'thunderstorm', 'snow', 'fog', 'haze']) {
      expect(weatherIcon).toContain(`${kind}: () => require('../assets/weather/${kind}.json')`);
    }
  });

  it('avoids flatten and recreating animated nodes in Motion', () => {
    expect(motion).not.toContain('StyleSheet.flatten');
    expect(motion).toContain('function pressableBase(');
    // Last opacity and transform win, as flatten resolved them.
    expect(motion).toContain("if ('opacity' in viewStyle) opacity = typeof viewStyle.opacity === 'number' ? viewStyle.opacity : 1;");
    expect(motion).toContain("if ('transform' in viewStyle) transform = Array.isArray(viewStyle.transform) ? viewStyle.transform : undefined;");
    expect(count(motion, 'Animated.multiply(')).toBe(1);
    expect(motion).toContain('useMemo(() => Animated.multiply(opacity, base.opacity)');
    expect(count(motion, '.interpolate(')).toBe(6);
    expect(count(motion, 'useMemo(')).toBeGreaterThanOrEqual(8);
  });

  it('caches the four frozen glass token variants', () => {
    for (const variant of ['darkAndroid', 'darkOther', 'lightAndroid', 'lightOther']) {
      expect(ui).toContain(`${variant}: Object.freeze({`);
    }
    expect(count(ui, 'Object.freeze({')).toBe(4);
    expect(ui).toContain("if (Platform.OS === 'android') return dark ? GLASS_TOKENS.darkAndroid : GLASS_TOKENS.lightAndroid;");
    expect(ui).toContain('return dark ? GLASS_TOKENS.darkOther : GLASS_TOKENS.lightOther;');
    // Neutral opaque tones replace the blue-tinted translucent card surfaces.
    for (const tone of ['#111111', '#1B1B1B', '#FFFFFF', '#F4F4F6']) {
      expect(ui).toContain(tone);
    }
    expect(ui).not.toContain("surface: 'rgba(");
  });
});

describe('round 15 linear max, stable voice and same state guards', () => {
  it('finds the latest log and weight in one pass with the same tie winner', () => {
    expect(companion).not.toContain('[...n.logs].sort(');
    expect(companion).toContain('log.createdAt.localeCompare(latest.createdAt) > 0');
    expect(aiChat).not.toContain('[...matches].sort(');
    expect(aiChat).not.toContain('[...n.waterLogs].filter(log => log.date === today).sort(');
    expect(aiChat).toContain('function latestByCreatedAt<');
    expect(aiChat).toContain('item.createdAt.localeCompare(latest.createdAt) > 0');
    // Weight keeps the last entry on a date tie, like ascending sort at(-1).
    expect(aiChat).not.toContain('sort((a, b) => a.date.localeCompare(b.date)).at(-1)');
    expect(aiChat).toContain('log.date.localeCompare(latestWeightLog.date) >= 0');
  });

  it('keeps the voice press handler stable with fresh context from a ref', () => {
    expect(aiChat).toContain('const buildContextRef = useRef(buildCurrentContext);');
    expect(aiChat).toContain('buildContextRef.current = buildCurrentContext;');
    expect(aiChat).toContain('const handleVoicePress = useCallback(() => {');
    expect(aiChat).toContain('setVoiceContext(buildContextRef.current());');
    expect(aiChat).toContain('onVoicePress={handleVoicePress}');
  });

  it('does not set the same photo or avatar state again on mount', () => {
    expect(mealPhoto).toContain('current.key === remoteKey && current.uri === cached ? current');
    expect(mealPhoto).toContain('current.key === remoteKey && current.uri === null ? current');
    expect(avatar).toContain('current.identity === identity && current.uri === localPhotoUri ? current');
    expect(avatar).toContain('current.identity === identity && current.uri === next ? current');
    expect(progress).toContain('current.key === key && current.uri === cached ? current');
    expect(roomProfile).toContain('current === saved ? current : saved');
  });
});

describe('round 15 emoji picker index', () => {
  it('precomputes category headers and binary searches them on scroll', () => {
    expect(emojiPicker).toContain('function indexRows(rows: Row[], offsets: number[]): RowIndex {');
    expect(emojiPicker).toContain('categoryIndex: Map<number, number>;');
    expect(emojiPicker).toContain('function categoryAtOffset(');
    expect(emojiPicker).toContain('while (low < high) {');
    expect(emojiPicker).toContain('const index = categoryIndex.get(category);');
    expect(emojiPicker).not.toContain('rows.findIndex(');
    // Recent block shifts the shared index instead of rescanning rows.
    expect(emojiPicker).toContain('shiftedCategoryIndex.set(category, index + recentRows.length);');
    expect(emojiPicker).toContain('headerOffsets: [0, ...section.headerOffsets.map(offset => offset + recentHeight)]');
  });
});
