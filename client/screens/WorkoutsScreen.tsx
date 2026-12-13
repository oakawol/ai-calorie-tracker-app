import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Svg, { Circle, Line, Polygon, Text as SvgText } from 'react-native-svg';
import { Activity, BarChart3, Bike, CalendarDays, Check, Dumbbell, Flame, HeartPulse, Leaf, Play, Plus, Sparkles, Timer, Trash2, Waves, X } from 'lucide-react-native';
import { useNutrition } from '../../src/store';
import { localDate, parseLocalDate, shiftDate } from '../../shared/dates';
import type { WorkoutExercise, WorkoutLog } from '../../shared/types';
import {
  EXERCISE_CATALOG, MUSCLE_GROUPS, activityStreaks, analyticsSummary, buildWeeklyPlan,
  estimateStrengthCalories, exerciseTotals, exerciseVolume, findAppleHealthOverlap,
  lowCoverageMuscles, matchCatalogExercises, muscleCoverage, radarValues, templateSession,
  trainingCalendar, trainingDay, volumeTrend, workoutVolume,
  type ExerciseDef, type MuscleGroup,
} from '../../shared/workouts';
import { getScannerCredentials } from '../../src/lib/scannerSettings';
import { hapticGoalCelebration, hapticTabSelect, hapticWheelTick } from '../../src/utils/haptics';
import PixelAvatar, { PIXEL_SPRITES, type PixelSpriteId } from '../PixelAvatar';
import { EXERCISE_LIBRARY, filterExercises, libraryExerciseById } from '../exercises/catalog';
import ExerciseAnimation from '../exercises/ExerciseAnimation';
import DetailedMuscleMap from '../exercises/MuscleMap';
import { ZONE_LABELS, type ExerciseEntry } from '../exercises/types';
import { C, Card, Heading, Page, Button, Field, Progress, s } from '../ui';

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const REST_IDEAS = [
  { name: 'Gentle yoga flow', detail: 'Slow stretches and deep breathing at home', minutes: 20, icon: Leaf },
  { name: 'Easy neighbourhood walk', detail: 'A relaxed stroll with no pace pressure', minutes: 30, icon: Activity },
  { name: 'Light swimming', detail: 'Easy laps that loosen tired muscles', minutes: 25, icon: Waves },
  { name: 'Easy cycling', detail: 'Flat roads and a comfortable gear', minutes: 30, icon: Bike },
];

function coverageColor(value: number): string {
  if (value >= 70) return C.green;
  if (value >= 40) return C.yellow;
  if (value > 0) return C.coral;
  return C.muted;
}

export function MuscleMap({ coverage, height = 210 }: { coverage: Record<MuscleGroup, number>; height?: number }) {
  return <DetailedMuscleMap coverage={coverage} height={height} />;
}

function AnimatedExerciseFigure({ exercise }: { exercise: ExerciseEntry }) {
  return (
    <View style={{ gap: 10 }}>
      <ExerciseAnimation exercise={exercise} height={248} />
      <View style={{ backgroundColor: C.cardInner, borderRadius: 18, paddingVertical: 8 }}>
        <DetailedMuscleMap zones={[exercise.zones[0]!]} secondaryZones={exercise.zones.slice(1)} height={176} />
      </View>
    </View>
  );
}

function AvatarWorkout({ avatarId, seed, label }: { avatarId?: string; seed: string; label: string }) {
  const bounce = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(bounce, { toValue: 1, duration: 520, useNativeDriver: true }),
      Animated.timing(bounce, { toValue: 0, duration: 520, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [bounce]);
  const spriteId = PIXEL_SPRITES.some((item) => item.id === avatarId) ? (avatarId as PixelSpriteId) : undefined;
  return (
    <View style={{ alignItems: 'center', gap: 8 }}>
      <Animated.View style={{ transform: [{ translateY: bounce.interpolate({ inputRange: [0, 1], outputRange: [0, -10] }) }] }}>
        <PixelAvatar spriteId={spriteId} seed={seed} size={84} />
      </Animated.View>
      <Animated.View style={{ transform: [{ rotate: bounce.interpolate({ inputRange: [0, 1], outputRange: ['-14deg', '14deg'] }) }] }}>
        <Dumbbell color={C.coral} size={30} />
      </Animated.View>
      <Text style={[s.sub, { textAlign: 'center', fontWeight: '700', color: C.text }]}>{label}</Text>
    </View>
  );
}

function RestTimer() {
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [total, setTotal] = useState(90);
  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => {
      if (secondsLeft === 1) void hapticGoalCelebration();
      setSecondsLeft(secondsLeft - 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);
  return (
    <View style={{ gap: 10, borderTopWidth: 1, borderColor: C.line, paddingTop: 14 }}>
      <View style={s.row}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Timer color={C.coral} size={19} />
          <Text style={s.label}>Rest timer</Text>
        </View>
        <Text style={{ color: secondsLeft > 0 ? C.coral : C.muted, fontSize: 22, fontWeight: '800' }}>
          {secondsLeft > 0 ? `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}` : 'Ready'}
        </Text>
      </View>
      {secondsLeft > 0 && <Progress value={secondsLeft / total} color={C.coral} />}
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {[60, 90, 120, 180].map((seconds) => (
          <Pressable key={seconds} accessibilityLabel={`Start ${seconds} second rest`} onPress={() => { void hapticWheelTick(); setTotal(seconds); setSecondsLeft(seconds); }} style={s.pill}>
            <Text style={s.pillText}>{seconds}s rest</Text>
          </Pressable>
        ))}
        {secondsLeft > 0 && (
          <Pressable accessibilityLabel="Stop rest timer" onPress={() => setSecondsLeft(0)} style={s.pill}>
            <Text style={[s.pillText, { color: C.danger }]}>Stop</Text>
          </Pressable>
        )}
      </View>
      <Text style={s.sub}>A strong haptic buzz tells you when rest ends.</Text>
    </View>
  );
}

function Radar({ workouts }: { workouts: WorkoutLog[] }) {
  const values = radarValues(workouts);
  const center = 110;
  const radius = 78;
  const point = (index: number, scale: number) => {
    const angle = (Math.PI * 2 * index) / 6 - Math.PI / 2;
    return `${center + Math.cos(angle) * radius * scale},${center + Math.sin(angle) * radius * scale}`;
  };
  return (
    <Svg viewBox="0 0 220 220" width="100%" height={240} accessibilityLabel="Weekly load radar">
      {[0.33, 0.66, 1].map((scale) => (
        <Polygon key={scale} points={values.map((_, index) => point(index, scale)).join(' ')} fill="none" stroke={C.line} strokeWidth={1} />
      ))}
      {values.map((item, index) => {
        const [x, y] = point(index, 1).split(',').map(Number);
        const [lx, ly] = point(index, 1.18).split(',').map(Number);
        return (
          <React.Fragment key={item.muscle}>
            <Line x1={center} y1={center} x2={x} y2={y} stroke={C.line} strokeWidth={1} />
            <SvgText x={lx} y={ly} fill={C.muted} fontSize={10} textAnchor="middle">{item.muscle}</SvgText>
          </React.Fragment>
        );
      })}
      <Polygon points={values.map((item, index) => point(index, Math.max(0.04, item.value))).join(' ')} fill={C.coral} fillOpacity={0.32} stroke={C.coral} strokeWidth={2} />
      {values.map((item, index) => {
        const [x, y] = point(index, Math.max(0.04, item.value)).split(',').map(Number);
        return <Circle key={item.muscle} cx={x} cy={y} r={3.5} fill={C.coral} />;
      })}
    </Svg>
  );
}

type Panel = 'none' | 'add' | 'build' | 'picker' | 'plan' | 'cardio' | 'ai';

export default function WorkoutsScreen() {
  const n = useNutrition();
  const today = localDate();
  const [selectedDate, setSelectedDate] = useState(today);
  const [panel, setPanel] = useState<Panel>('none');
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [draftTitle, setDraftTitle] = useState('Strength session');
  const [draft, setDraft] = useState<WorkoutExercise[]>([]);
  const [draftMinutes, setDraftMinutes] = useState('45');
  const [detail, setDetail] = useState<ExerciseEntry | null>(null);
  const [pickerMuscle, setPickerMuscle] = useState<MuscleGroup | 'All'>('All');
  const [pickerSetting, setPickerSetting] = useState<'All' | 'Home' | 'Gym'>('All');
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerLimit, setPickerLimit] = useState(30);
  const [cardioName, setCardioName] = useState('Cardio');
  const [cardioMinutes, setCardioMinutes] = useState('30');
  const [cardioCalories, setCardioCalories] = useState('180');
  const [gymAccess, setGymAccess] = useState(true);
  const [planDays, setPlanDays] = useState(3);
  const [planGoal, setPlanGoal] = useState('Build muscle');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiMessage, setAiMessage] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [timeframe, setTimeframe] = useState(30);
  const [calendarDay, setCalendarDay] = useState(today);
  const [overlap, setOverlap] = useState<{ apple: WorkoutLog; pending: Omit<WorkoutLog, 'id' | 'createdAt'> } | null>(null);

  const todayWeekday = parseLocalDate(selectedDate).getDay();
  const planSession = n.workoutPlan?.sessions.find((session) => session.weekday === todayWeekday);
  const dayWorkouts = n.workouts.filter((workout) => workout.date === selectedDate);
  const todayCalories = n.workouts.filter((workout) => workout.date === today).reduce((sum, workout) => sum + workout.calories, 0);
  const dynamicOn = n.profile.dynamicCalories ?? n.appSettings.dynamicCalories;
  const rangeWorkouts = useMemo(
    () => n.workouts.filter((workout) => workout.date >= shiftDate(today, -(timeframe - 1)) && workout.date <= today),
    [n.workouts, timeframe, today],
  );
  const summary = analyticsSummary(n.workouts, timeframe, today);
  const coverage = muscleCoverage(rangeWorkouts);
  const streaks = activityStreaks(n.workouts, today);
  const calendar = trainingCalendar(n.workouts, today, 35);
  const selectedTrainingDay = trainingDay(n.workouts, calendarDay);
  const trend = volumeTrend(n.workouts, today, 14);
  const maxTrend = Math.max(1, ...trend.map((item) => item.volumeKg));
  const totals = exerciseTotals(rangeWorkouts);
  const draftVolume = draft.reduce((sum, exercise) => sum + exerciseVolume(exercise), 0);

  const startDraft = (title: string, exercises: WorkoutExercise[]) => {
    void hapticTabSelect();
    setDraftTitle(title);
    setDraft(JSON.parse(JSON.stringify(exercises)) as WorkoutExercise[]);
    setPanel('build');
    setMessage('');
  };

  const addExerciseToDraft = (def: ExerciseDef) => {
    void hapticGoalCelebration();
    setDraft((current) => [...current, { exerciseId: def.id, name: def.name, muscle: def.muscle, sets: [{ reps: 10, weightKg: 0 }, { reps: 10, weightKg: 0 }, { reps: 10, weightKg: 0 }] }]);
    setPanel('build');
  };

  const saveWorkout = async (pending: Omit<WorkoutLog, 'id' | 'createdAt'>, force = false) => {
    if (!force) {
      const clash = findAppleHealthOverlap(n.workouts, new Date().toISOString(), pending.minutes);
      if (clash) {
        setOverlap({ apple: clash, pending });
        return;
      }
    }
    await n.addWorkout(pending);
    setDraft([]);
    setPanel('none');
    setOverlap(null);
    setMessage('Workout saved. Its calories now count in today food budget.');
  };

  const finishStrength = () => {
    const minutes = Math.max(1, Math.round(Number(draftMinutes) || 0));
    if (!draft.length) { setMessage('Add at least one exercise first.'); return; }
    void saveWorkout({
      date: selectedDate,
      kind: 'strength',
      title: draftTitle.trim() || 'Strength session',
      minutes,
      calories: estimateStrengthCalories(minutes, n.profile.weight),
      exercises: draft,
      source: 'manual',
    }).catch((error) => setMessage(error instanceof Error ? error.message : 'Could not save workout.'));
  };

  const finishCardio = () => {
    const minutes = Math.round(Number(cardioMinutes) || 0);
    const calories = Math.round(Number(cardioCalories) || 0);
    if (minutes <= 0 || calories < 0) { setMessage('Add cardio minutes and calories.'); return; }
    void saveWorkout({ date: selectedDate, kind: 'cardio', title: cardioName.trim() || 'Cardio', minutes, calories, source: 'manual' })
      .catch((error) => setMessage(error instanceof Error ? error.message : 'Could not save cardio.'));
  };

  const runAiCustomise = async () => {
    setAiBusy(true);
    setAiMessage('');
    try {
      const credentials = await getScannerCredentials();
      if (!credentials.apiKey) {
        setAiMessage('No Gemini key is saved yet. Add your own key in Settings under Gemini API key, or use the local template below. Nothing was sent anywhere.');
        return;
      }
      const names = EXERCISE_CATALOG.map((item) => item.name).join(', ');
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': credentials.apiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `Pick 5 exercises for this request: ${aiPrompt || 'a balanced full body session'}. Choose only from this list: ${names}. Reply with a JSON array of exercise names only.` }] }],
          generationConfig: { maxOutputTokens: 300 },
        }),
      });
      if (!response.ok) throw new Error('Gemini could not build the session right now. Your key stays saved in Settings.');
      const data = await response.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? '';
      const matched = matchCatalogExercises(text.replace(/[\[\]"]/g, '').split(','));
      if (!matched.length) throw new Error('Gemini replied without catalog exercises. Try a clearer request or the local template.');
      startDraft('AI customised session', matched.map((def) => ({ exerciseId: def.id, name: def.name, muscle: def.muscle, sets: [{ reps: 10, weightKg: 0 }, { reps: 10, weightKg: 0 }, { reps: 10, weightKg: 0 }] })));
      setAiMessage('');
    } catch (error) {
      setAiMessage(error instanceof Error ? error.message : 'AI customise failed. The local template still works offline.');
    } finally {
      setAiBusy(false);
    }
  };

  const updateSet = (exerciseIndex: number, setIndex: number, patch: Partial<{ reps: number; weightKg: number; done: boolean }>) => {
    setDraft((current) => current.map((exercise, index) => index !== exerciseIndex ? exercise : {
      ...exercise,
      sets: exercise.sets.map((set, inner) => inner !== setIndex ? set : { ...set, ...patch }),
    }));
  };

  return (
    <Page>
      <Heading eyebrow="TRAIN WITH YOUR COMPANION" title="Workouts" subtitle="Plan, lift, rest and watch your garden of strength grow." />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {Array.from({ length: 7 }, (_, index) => shiftDate(today, index - 6)).map((date) => {
          const active = date === selectedDate;
          const hasWorkout = n.workouts.some((workout) => workout.date === date);
          return (
            <Pressable
              key={date}
              accessibilityLabel={`Select ${date}`}
              onPress={() => { void hapticTabSelect(); setSelectedDate(date); }}
              style={{ flex: 1, alignItems: 'center', gap: 3, paddingVertical: 10, borderRadius: 14, backgroundColor: active ? C.coral : C.card, borderWidth: 1, borderColor: active ? C.coral : C.line }}
            >
              <Text style={{ color: active ? C.onAccent : C.muted, fontSize: 10, fontWeight: '700' }}>{WEEKDAY_NAMES[parseLocalDate(date).getDay()]!.slice(0, 3)}</Text>
              <Text style={{ color: active ? C.onAccent : C.text, fontSize: 16, fontWeight: '800' }}>{Number(date.slice(8))}</Text>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: hasWorkout ? (active ? C.onAccent : C.green) : 'transparent' }} />
            </Pressable>
          );
        })}
      </View>

      <Card>
        <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap' }}>
          <AvatarWorkout avatarId={n.profile.avatarId} seed={n.user?.id ?? n.profile.displayName} label={planSession ? planSession.name : 'Rest day hero'} />
          <View style={{ flex: 1, minWidth: 220, gap: 10 }}>
            {planSession ? (
              <>
                <Text style={s.eyebrow}>TODAY PLAN · {WEEKDAY_NAMES[todayWeekday]!.toUpperCase()}</Text>
                <Text style={[s.title, { fontSize: 26 }]}>{planSession.name}</Text>
                <Text style={s.sub}>{planSession.muscles} · {planSession.exercises.length} exercises · about {planSession.exercises.length * 9} minutes</Text>
                <MuscleMap coverage={Object.fromEntries(MUSCLE_GROUPS.map((muscle) => [muscle, planSession.muscles.includes(muscle) ? 90 : 10])) as Record<MuscleGroup, number>} height={150} />
                <Button title="Start today workout" onPress={() => startDraft(planSession.name, planSession.exercises)} />
              </>
            ) : (
              <>
                <Text style={s.eyebrow}>ACTIVE REST DAY</Text>
                <Text style={[s.title, { fontSize: 26 }]}>Grow by recovering</Text>
                <Text style={s.sub}>No hard session is planned for {WEEKDAY_NAMES[todayWeekday]!}. Light movement keeps blood flowing while muscles repair.</Text>
                {REST_IDEAS.map((idea) => {
                  const Icon = idea.icon;
                  return (
                    <Pressable
                      key={idea.name}
                      accessibilityLabel={`Log ${idea.name}`}
                      onPress={() => { void hapticTabSelect(); setCardioName(idea.name); setCardioMinutes(String(idea.minutes)); setCardioCalories(String(Math.round(idea.minutes * 4))); setPanel('cardio'); }}
                      style={{ flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: C.cardInner, borderRadius: 14, padding: 12 }}
                    >
                      <Icon color={C.green} size={22} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: C.text, fontWeight: '700' }}>{idea.name}</Text>
                        <Text style={s.sub}>{idea.detail} · {idea.minutes} min</Text>
                      </View>
                      <Plus color={C.coral} size={18} />
                    </Pressable>
                  );
                })}
              </>
            )}
          </View>
        </View>
        <View style={{ backgroundColor: C.cardInner, borderRadius: 14, padding: 14, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Flame color={C.coral} size={18} />
            <Text style={{ color: C.text, fontWeight: '800' }}>Exercise calories feed your food budget</Text>
          </View>
          <Text style={s.sub}>
            {todayCalories > 0
              ? `You burned ${todayCalories} kcal from workouts today. ${dynamicOn ? `Dynamic Calories adds it to your eating target, now ${n.goals.calories + todayCalories} kcal.` : 'Turn on Dynamic Calories in Profile to add it to your eating target.'}`
              : `Log a workout and its calories ${dynamicOn ? 'will raise today eating target above ' + n.goals.calories + ' kcal' : 'can raise your eating target when Dynamic Calories is on'}.`}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 160 }}><Button title="Add Session" onPress={() => { void hapticTabSelect(); setPanel(panel === 'add' ? 'none' : 'add'); }} /></View>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Button title={showAnalytics ? 'Hide Workout Analytics' : 'Workout Analytics'} secondary onPress={() => { void hapticTabSelect(); setShowAnalytics(!showAnalytics); }} />
          </View>
        </View>
        {!!message && <Text accessibilityRole="alert" style={s.sub}>{message}</Text>}
      </Card>

      {panel === 'add' && (
        <Card>
          <Text style={s.label}>Add a session</Text>
          <Text style={s.sub}>Choose how you want to train today.</Text>
          {[
            { title: 'From active plan', detail: n.workoutPlan ? `${n.workoutPlan.name} with ${n.workoutPlan.daysPerWeek} days a week` : 'No plan yet. Create one below.', action: () => planSession ? startDraft(planSession.name, planSession.exercises) : setPanel('plan') },
            { title: 'Saved sessions', detail: n.savedSessions.length ? `${n.savedSessions.length} saved for one tap repeat` : 'Save a session once and repeat it anytime', action: () => setPanel('add') },
            { title: 'Build on the go', detail: 'Pick exercises from the catalog and log sets', action: () => startDraft('Strength session', []) },
            { title: 'Customise with AI', detail: 'Uses your own Gemini key from Settings', action: () => setPanel('ai') },
            { title: 'Cardio log', detail: 'Simple time and calories only', action: () => setPanel('cardio') },
            { title: n.workoutPlan ? 'Change my weekly plan' : 'Create my weekly plan', detail: 'Answer gym access and days and goal', action: () => setPanel('plan') },
          ].map((option) => (
            <Pressable key={option.title} accessibilityLabel={option.title} onPress={() => { void hapticTabSelect(); option.action(); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.cardInner, borderRadius: 14, padding: 14 }}>
              <Dumbbell color={C.coral} size={20} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontWeight: '800' }}>{option.title}</Text>
                <Text style={s.sub}>{option.detail}</Text>
              </View>
              <Play color={C.muted} size={17} />
            </Pressable>
          ))}
          <Text style={[s.label, { marginTop: 6 }]}>Saved sessions</Text>
          {n.savedSessions.length === 0 && <Text style={s.sub}>Nothing saved yet. Build a session and tap Save this session for later.</Text>}
          {n.savedSessions.map((session) => (
            <View key={session.id} style={{ backgroundColor: C.cardInner, borderRadius: 14, padding: 14, gap: 8 }}>
              <View style={s.row}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.text, fontWeight: '800' }}>{session.name}</Text>
                  <Text style={s.sub}>{session.muscles} · {session.exercises.length} exercises{session.lastTrainedAt ? ` · last trained ${session.lastTrainedAt.slice(0, 10)}` : ''}</Text>
                </View>
                <Pressable accessibilityLabel={`Delete saved session ${session.name}`} onPress={() => void n.deleteSession(session.id)}><Trash2 color={C.danger} size={18} /></Pressable>
              </View>
              <Text style={s.sub}>{session.exercises.map((exercise) => exercise.name).join(' · ')}</Text>
              <Button title="Repeat this session" onPress={() => startDraft(session.name, session.exercises)} />
            </View>
          ))}
          {n.workoutPlan && (
            <>
              <Text style={[s.label, { marginTop: 6 }]}>Active plan by weekday</Text>
              {n.workoutPlan.sessions.map((session) => (
                <View key={session.weekday} style={s.row}>
                  <Text style={{ color: C.text, fontWeight: '700' }}>{WEEKDAY_NAMES[session.weekday]}</Text>
                  <Text style={s.sub}>{session.name} · {session.exercises.length} exercises</Text>
                </View>
              ))}
            </>
          )}
        </Card>
      )}

      {panel === 'plan' && (
        <Card>
          <Text style={s.label}>Create your weekly plan</Text>
          <Text style={s.sub}>Do you have gym access?</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[true, false].map((value) => (
              <Pressable key={String(value)} accessibilityLabel={value ? 'I have gym access' : 'Home workouts only'} onPress={() => { void hapticTabSelect(); setGymAccess(value); }} style={[s.pill, gymAccess === value && { backgroundColor: C.coral }]}>
                <Text style={[s.pillText, gymAccess === value && { color: C.onAccent }]}>{value ? 'Gym access' : 'Home only'}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.sub}>Training days per week</Text>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {[2, 3, 4, 5, 6].map((days) => (
              <Pressable key={days} accessibilityLabel={`${days} days per week`} onPress={() => { void hapticWheelTick(); setPlanDays(days); }} style={[s.pill, planDays === days && { backgroundColor: C.coral }]}>
                <Text style={[s.pillText, planDays === days && { color: C.onAccent }]}>{days} days</Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.sub}>Your goal</Text>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {['Build muscle', 'Build strength', 'Lose fat', 'Stay fit'].map((goal) => (
              <Pressable key={goal} accessibilityLabel={`Goal ${goal}`} onPress={() => { void hapticTabSelect(); setPlanGoal(goal); }} style={[s.pill, planGoal === goal && { backgroundColor: C.coral }]}>
                <Text style={[s.pillText, planGoal === goal && { color: C.onAccent }]}>{goal}</Text>
              </Pressable>
            ))}
          </View>
          <Button title="Generate my weekly plan" onPress={() => void n.setWorkoutPlan(buildWeeklyPlan({ gymAccess, daysPerWeek: planDays, goal: planGoal })).then(() => { setPanel('add'); setMessage('Weekly plan ready. Sessions sit on fixed weekdays with rest between.'); })} />
          {n.workoutPlan && <Button title="Remove active plan" secondary onPress={() => void n.setWorkoutPlan(null)} />}
        </Card>
      )}

      {panel === 'ai' && (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Sparkles color={C.coral} size={20} />
            <Text style={s.label}>Customise with AI</Text>
          </View>
          <Text style={s.sub}>Tell Gemini what you want. It uses only your own key saved in Settings and picks from our exercise catalog.</Text>
          <Field label="What kind of session" value={aiPrompt} onChange={setAiPrompt} />
          <Button title={aiBusy ? 'Building your session' : 'Build with Gemini'} disabled={aiBusy} onPress={() => void runAiCustomise()} />
          {!!aiMessage && <Text accessibilityRole="alert" style={s.sub}>{aiMessage}</Text>}
          <Text style={s.sub}>No key or no internet. This local template is made on your phone with no AI.</Text>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {['Full body', 'Upper body', 'Legs'].map((goal) => (
              <Pressable key={goal} accessibilityLabel={`Local template ${goal}`} onPress={() => { const template = templateSession(goal, gymAccess); startDraft(template.name, template.exercises); }} style={s.pill}>
                <Text style={s.pillText}>Local template · {goal}</Text>
              </Pressable>
            ))}
          </View>
        </Card>
      )}

      {panel === 'cardio' && (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <HeartPulse color={C.coral} size={20} />
            <Text style={s.label}>Cardio log</Text>
          </View>
          <Text style={s.sub}>Only time and calories. Keep it simple.</Text>
          <Field label="Activity name" value={cardioName} onChange={setCardioName} />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Field label="Minutes" value={cardioMinutes} onChange={setCardioMinutes} keyboard />
            <Field label="Calories burned" value={cardioCalories} onChange={setCardioCalories} keyboard />
          </View>
          <Button title="Save cardio" onPress={finishCardio} />
        </Card>
      )}

      {(panel === 'build' || panel === 'picker') && (
        <Card>
          <Field label="Session name" value={draftTitle} onChange={setDraftTitle} />
          <View style={s.row}>
            <Text style={s.sub}>{draft.length} exercises · volume {Math.round(draftVolume).toLocaleString()} kg</Text>
            <Text style={[s.sub, { color: C.coral, fontWeight: '800' }]}>about {estimateStrengthCalories(Math.max(1, Number(draftMinutes) || 1), n.profile.weight)} kcal</Text>
          </View>
          {draft.length === 0 && <Text style={s.sub}>Your session is empty. Pick your first exercise from the catalog below.</Text>}
          {draft.map((exercise, exerciseIndex) => {
            const def = libraryExerciseById(exercise.exerciseId);
            return (
              <View key={`${exercise.exerciseId}-${exerciseIndex}`} style={{ backgroundColor: C.cardInner, borderRadius: 16, padding: 14, gap: 10 }}>
                <View style={s.row}>
                  <Pressable accessibilityLabel={`How to do ${exercise.name}`} onPress={() => def && setDetail(def)} style={{ flex: 1 }}>
                    <Text style={{ color: C.text, fontWeight: '800', fontSize: 16 }}>{exercise.name}</Text>
                    <Text style={s.sub}>{exercise.muscle} · volume {Math.round(exerciseVolume(exercise)).toLocaleString()} kg · tap for animation and how to</Text>
                  </Pressable>
                  <Pressable accessibilityLabel={`Remove ${exercise.name}`} onPress={() => setDraft(draft.filter((_, index) => index !== exerciseIndex))}><X color={C.danger} size={19} /></Pressable>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Text style={[s.sub, { width: 52 }]}>Set</Text>
                  <Text style={[s.sub, { flex: 1 }]}>Reps</Text>
                  <Text style={[s.sub, { flex: 1 }]}>Weight kg</Text>
                  <Text style={[s.sub, { width: 64, textAlign: 'center' }]}>Log set</Text>
                </View>
                {exercise.sets.map((set, setIndex) => (
                  <View key={setIndex} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                    <Text style={{ color: C.muted, width: 52, fontWeight: '700' }}>{setIndex + 1}</Text>
                    <TextInput accessibilityLabel={`${exercise.name} set ${setIndex + 1} reps`} keyboardType="number-pad" value={String(set.reps)} onChangeText={(value) => updateSet(exerciseIndex, setIndex, { reps: Math.max(0, Math.round(Number(value) || 0)) })} style={[s.input, { flex: 1, paddingVertical: 9 }]} />
                    <TextInput accessibilityLabel={`${exercise.name} set ${setIndex + 1} weight`} keyboardType="decimal-pad" value={String(set.weightKg ?? 0)} onChangeText={(value) => updateSet(exerciseIndex, setIndex, { weightKg: Math.max(0, Number(value) || 0) })} style={[s.input, { flex: 1, paddingVertical: 9 }]} />
                    <Pressable accessibilityLabel={`Log set ${setIndex + 1} of ${exercise.name}`} onPress={() => { void hapticGoalCelebration(); updateSet(exerciseIndex, setIndex, { done: !set.done }); }} style={{ width: 64, alignItems: 'center', paddingVertical: 10, borderRadius: 10, backgroundColor: set.done ? C.green : C.card }}>
                      <Check color={set.done ? C.onAccent : C.muted} size={18} />
                    </Pressable>
                  </View>
                ))}
                <Pressable accessibilityLabel={`Add set to ${exercise.name}`} onPress={() => { void hapticTabSelect(); setDraft(draft.map((item, index) => index === exerciseIndex ? { ...item, sets: [...item.sets, { reps: item.sets.at(-1)?.reps ?? 10, weightKg: item.sets.at(-1)?.weightKg ?? 0 }] } : item)); }} style={s.pill}>
                  <Text style={s.pillText}>Add set</Text>
                </Pressable>
              </View>
            );
          })}
          <RestTimer />
          <Field label="Session minutes" value={draftMinutes} onChange={setDraftMinutes} keyboard />
          <Button title="Finish and save workout" onPress={finishStrength} />
          <Button title="Save this session for later" secondary onPress={() => {
            if (!draft.length) { setMessage('Add exercises before saving this session.'); return; }
            void n.saveSession({ name: draftTitle.trim() || 'Saved session', muscles: [...new Set(draft.map((exercise) => exercise.muscle))].join(' and '), exercises: draft, lastTrainedAt: new Date().toISOString() })
              .then(() => setMessage('Session saved. Repeat it in one tap from Add Session.'));
          }} />
          <Text style={[s.label, { marginTop: 4 }]}>Exercise library · {EXERCISE_LIBRARY.length} exercises</Text>
          <Text style={s.sub}>Gym machines and cables plus full home training. Every push up and pull up variation included. Tap one to watch the figure perform it.</Text>
          <TextInput
            accessibilityLabel="Search exercises"
            placeholder="Search push up, pull up, glutes, cable..."
            placeholderTextColor={C.muted}
            value={pickerQuery}
            onChangeText={(value) => { setPickerQuery(value); setPickerLimit(30); }}
            style={s.input}
          />
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {(['All', 'Home', 'Gym'] as const).map((setting) => (
              <Pressable key={setting} accessibilityLabel={`Show ${setting} exercises`} onPress={() => { void hapticTabSelect(); setPickerSetting(setting); setPickerLimit(30); }} style={[s.pill, pickerSetting === setting && { backgroundColor: C.coral }]}>
                <Text style={[s.pillText, pickerSetting === setting && { color: C.onAccent }]}>{setting === 'All' ? 'Home and gym' : setting}</Text>
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {(['All', ...MUSCLE_GROUPS] as const).map((muscle) => (
              <Pressable key={muscle} accessibilityLabel={`Show ${muscle} exercises`} onPress={() => { void hapticTabSelect(); setPickerMuscle(muscle); setPanel('picker'); setPickerLimit(30); }} style={[s.pill, pickerMuscle === muscle && { backgroundColor: C.coral }]}>
                <Text style={[s.pillText, pickerMuscle === muscle && { color: C.onAccent }]}>{muscle}</Text>
              </Pressable>
            ))}
          </View>
          {(() => {
            const filtered = filterExercises({ muscle: pickerMuscle, setting: pickerSetting, query: pickerQuery });
            return (
              <>
                <Text style={s.sub}>{filtered.length} exercises found{filtered.length > pickerLimit ? ` · showing ${pickerLimit}` : ''}</Text>
                {filtered.length === 0 && <Text style={s.sub}>No exercise matches that search. Try a muscle like glutes or equipment like cable.</Text>}
                {filtered.slice(0, pickerLimit).map((item) => (
                  <View key={item.id} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', borderTopWidth: 1, borderColor: C.line, paddingTop: 12 }}>
                    <Pressable accessibilityLabel={`View ${item.name}`} onPress={() => setDetail(item)} style={{ flex: 1, flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                      <View style={{ width: 82 }}>
                        <ExerciseAnimation exercise={item} height={62} staticPhase={0.3} showControls={false} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: C.text, fontWeight: '800' }}>{item.name}</Text>
                        <Text style={s.sub}>{item.zones.map((zone) => ZONE_LABELS[zone]).join(' · ')}</Text>
                        <Text style={s.sub}>{item.equipment} · {item.setting} · {item.difficulty}</Text>
                      </View>
                    </Pressable>
                    <Pressable accessibilityLabel={`Add ${item.name}`} onPress={() => addExerciseToDraft(item)} style={{ backgroundColor: C.coral, borderRadius: 999, padding: 10 }}>
                      <Plus color={C.onAccent} size={18} />
                    </Pressable>
                  </View>
                ))}
                {filtered.length > pickerLimit && (
                  <Button title={`Show more exercises (${filtered.length - pickerLimit} left)`} secondary onPress={() => setPickerLimit(pickerLimit + 30)} />
                )}
              </>
            );
          })()}
        </Card>
      )}

      <Card>
        <View style={s.row}>
          <Text style={s.label}>{selectedDate === today ? 'Today workouts' : `Workouts on ${selectedDate}`}</Text>
          <CalendarDays color={C.muted} size={19} />
        </View>
        {dayWorkouts.length === 0 && <Text style={s.sub}>Nothing logged this day yet. Rest counts too when it is planned.</Text>}
        {dayWorkouts.map((workout) => (
          <View key={workout.id} style={{ backgroundColor: C.cardInner, borderRadius: 14, padding: 14, gap: 6 }}>
            <View style={s.row}>
              <Text style={{ color: C.text, fontWeight: '800', flex: 1 }}>{workout.title}</Text>
              <Pressable accessibilityLabel={`Delete ${workout.title}`} onPress={() => void n.deleteWorkout(workout.id)}><Trash2 color={C.danger} size={17} /></Pressable>
            </View>
            <Text style={s.sub}>
              {workout.kind === 'strength' ? 'Strength' : 'Cardio'} · {workout.minutes} min · {workout.calories} kcal
              {workoutVolume(workout) > 0 ? ` · volume ${Math.round(workoutVolume(workout)).toLocaleString()} kg` : ''}
              {workout.source === 'appleHealth' ? ' · Apple Health' : ''}
            </Text>
            {!!workout.exercises?.length && <Text style={s.sub}>{workout.exercises.map((exercise) => exercise.name).join(' · ')}</Text>}
          </View>
        ))}
      </Card>

      {showAnalytics && (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <BarChart3 color={C.coral} size={21} />
            <Text style={s.label}>Workout Analytics</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[7, 30, 90].map((days) => (
              <Pressable key={days} accessibilityLabel={`Analytics last ${days} days`} onPress={() => { void hapticTabSelect(); setTimeframe(days); }} style={[s.pill, timeframe === days && { backgroundColor: C.coral }]}>
                <Text style={[s.pillText, timeframe === days && { color: C.onAccent }]}>{days} days</Text>
              </Pressable>
            ))}
          </View>
          {rangeWorkouts.length === 0 ? (
            <Text style={s.sub}>No workouts in this window yet. Log your first session and every chart here fills from your real training.</Text>
          ) : (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {[
                  ['Days trained', String(summary.days)],
                  ['Volume kg', summary.volumeKg.toLocaleString()],
                  ['Strength sets', String(summary.strengthSets)],
                  ['Consistency', `${summary.consistencyPercent}%`],
                  ['Minutes', String(summary.minutes)],
                  ['Calories', `${summary.calories} kcal`],
                ].map(([label, value]) => (
                  <View key={label} style={{ flexGrow: 1, minWidth: 100, backgroundColor: C.cardInner, borderRadius: 14, padding: 13, gap: 3 }}>
                    <Text style={{ color: C.text, fontSize: 21, fontWeight: '800' }}>{value}</Text>
                    <Text style={s.sub}>{label}</Text>
                  </View>
                ))}
              </View>
              <Text style={s.label}>Muscle balance {summary.balancePercent}%</Text>
              <MuscleMap coverage={coverage} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {MUSCLE_GROUPS.map((muscle) => (
                  <View key={muscle} style={[s.pill, { backgroundColor: C.cardInner }]}>
                    <Text style={[s.pillText, { color: coverageColor(coverage[muscle]) }]}>{muscle} {coverage[muscle]}%</Text>
                  </View>
                ))}
              </View>
              {lowCoverageMuscles(rangeWorkouts).length > 0 && (
                <Text style={s.sub}>Lower logged coverage: {lowCoverageMuscles(rangeWorkouts).join(' · ')}. Add one exercise for these next week.</Text>
              )}
              <Text style={s.label}>Weekly load radar</Text>
              <Text style={s.sub}>Shoulders, Chest, Arms, Legs, Core and Back against your most trained muscle.</Text>
              <Radar workouts={rangeWorkouts} />
              <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
                <View style={{ flex: 1, minWidth: 140, backgroundColor: C.cardInner, borderRadius: 14, padding: 14 }}>
                  <Text style={{ color: C.text, fontSize: 24, fontWeight: '800' }}>{streaks.current} days</Text>
                  <Text style={s.sub}>Current activity streak</Text>
                </View>
                <View style={{ flex: 1, minWidth: 140, backgroundColor: C.cardInner, borderRadius: 14, padding: 14 }}>
                  <Text style={{ color: C.text, fontSize: 24, fontWeight: '800' }}>{streaks.best} days</Text>
                  <Text style={s.sub}>Best activity streak</Text>
                </View>
              </View>
              <Text style={s.label}>Training load calendar</Text>
              <Text style={s.sub}>Last 35 days. Brighter means more volume. Tap a day for detail.</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {calendar.map((day) => {
                  const intensity = day.sessions === 0 ? 0.12 : Math.min(1, 0.35 + day.volumeKg / 8000);
                  return (
                    <Pressable
                      key={day.date}
                      accessibilityLabel={`Training on ${day.date}`}
                      onPress={() => { void hapticTabSelect(); setCalendarDay(day.date); }}
                      style={{ width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: day.sessions ? C.green : C.cardInner, opacity: intensity, borderWidth: calendarDay === day.date ? 2 : 0, borderColor: C.coral }}
                    >
                      <Text style={{ color: day.sessions ? C.onAccent : C.muted, fontSize: 11, fontWeight: '800' }}>{Number(day.date.slice(8))}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={{ backgroundColor: C.cardInner, borderRadius: 14, padding: 14, gap: 4 }}>
                <Text style={{ color: C.text, fontWeight: '800' }}>{calendarDay}</Text>
                <Text style={s.sub}>{selectedTrainingDay.sessions} sessions · {selectedTrainingDay.sets} sets · {selectedTrainingDay.volumeKg.toLocaleString()} kg volume · {selectedTrainingDay.exercises} exercises · {selectedTrainingDay.minutes} minutes</Text>
              </View>
              <Text style={s.label}>Exercises by volume</Text>
              {totals.length === 0 && <Text style={s.sub}>No strength exercises in this window.</Text>}
              {totals.slice(0, 10).map((item) => (
                <View key={item.name} style={s.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: C.text, fontWeight: '700' }}>{item.name}</Text>
                    <Text style={s.sub}>{item.muscle} · {item.sets} sets</Text>
                  </View>
                  <Text style={{ color: C.coral, fontWeight: '800' }}>{item.volumeKg.toLocaleString()} kg</Text>
                </View>
              ))}
              <Text style={s.label}>Volume trend</Text>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 5, height: 110 }}>
                {trend.map((item) => (
                  <View key={item.date} style={{ flex: 1, alignItems: 'center', gap: 5 }}>
                    <View style={{ width: '100%', height: Math.max(4, (item.volumeKg / maxTrend) * 84), borderRadius: 5, backgroundColor: item.volumeKg ? C.coral : C.cardInner }} />
                    <Text style={{ color: C.muted, fontSize: 8 }}>{Number(item.date.slice(8))}</Text>
                  </View>
                ))}
              </View>
            </>
          )}
        </Card>
      )}

      <Modal visible={!!detail} transparent animationType="slide" onRequestClose={() => setDetail(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end', padding: 14 }}>
          <Card style={{ maxHeight: '94%' }}>
            {detail && (
              <>
                <View style={s.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.title, { fontSize: 25 }]}>{detail.name}</Text>
                    <Text style={s.sub}>{detail.muscle} · {detail.equipment}</Text>
                  </View>
                  <Pressable accessibilityLabel="Close exercise detail" onPress={() => setDetail(null)}><X color={C.muted} size={22} /></Pressable>
                </View>
                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {detail.zones.map((zone, index) => (
                    <View key={zone} style={[s.pill, index === 0 && { backgroundColor: '#FF453A' }]}>
                      <Text style={[s.pillText, index === 0 && { color: '#FFFFFF' }]}>{ZONE_LABELS[zone]}{index === 0 ? ' · main' : ''}</Text>
                    </View>
                  ))}
                  <View style={s.pill}><Text style={s.pillText}>{detail.setting}</Text></View>
                  <View style={s.pill}><Text style={s.pillText}>{detail.difficulty}</Text></View>
                </View>
                <AnimatedExerciseFigure exercise={detail} />
                <Text style={s.label}>How to do it</Text>
                {detail.steps.map((step, index) => (
                  <Text key={step} style={s.sub}>{index + 1}. {step}.</Text>
                ))}
                <View style={{ backgroundColor: C.cardInner, borderRadius: 12, padding: 12 }}>
                  <Text style={[s.sub, { color: C.text }]}>Form cue: {detail.cue}</Text>
                </View>
                <Button title={`Add ${detail.name} to session`} onPress={() => { addExerciseToDraft(detail); setDetail(null); }} />
                </ScrollView>
              </>
            )}
          </Card>
        </View>
      </Modal>

      <Modal visible={!!overlap} transparent animationType="fade" onRequestClose={() => setOverlap(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'center', padding: 20 }}>
          <Card>
            <Text style={s.label}>Possible duplicate workout</Text>
            <Text style={s.sub}>
              Apple Health already has {overlap?.apple.title} for {overlap?.apple.minutes} minutes at this time. Keeping both can double count calories in your food budget. Which one should stay?
            </Text>
            <Button title="Keep Apple Health only" onPress={() => { setOverlap(null); setDraft([]); setPanel('none'); setMessage('Kept the Apple Health workout and skipped the manual copy.'); }} />
            <Button title="Keep my manual workout only" secondary onPress={() => {
              if (!overlap) return;
              void n.deleteWorkout(overlap.apple.id).then(() => saveWorkout(overlap.pending, true));
            }} />
            <Button title="Keep both" secondary onPress={() => { if (overlap) void saveWorkout(overlap.pending, true); }} />
          </Card>
        </View>
      </Modal>
    </Page>
  );
}
