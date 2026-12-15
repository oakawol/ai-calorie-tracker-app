import { useAppTheme } from '../../src/theme/ThemeContext';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Modal, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { preparePhotoBase64 } from '../../src/services/preparePhoto';
import { Camera, Droplets, Flame, Footprints, ImagePlus, Sparkles } from 'lucide-react-native';
import { useNutrition } from '../../src/store';
import { smoothWeightTrend } from '../../shared/algorithms';
import { calculateWeeklySummary, sumMacros } from '../../shared/nutrition';
import { localDate, shiftDate } from '../../shared/dates';
import { getHealthStatus, readHealthSummary, HEALTH_PROVIDER_NAME } from '../../src/services/healthKit';
import { hapticGoalCelebration, hapticStrongSelection } from '../../src/utils/haptics';
import WeeklyWrappedModal from '../WeeklyWrappedModal';
import PixelGardenCard from '../PixelGardenCard';
import { C, s, Page, Card, Heading, Button, Field, Progress } from '../ui';

export default function ProgressScreen() {
  useAppTheme(); // rerender in place on theme change, keep scroll position
  const n = useNutrition();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compact = width < 430;
  const photoTile = Math.max(72, Math.floor((Math.min(width, 700) - (width < 350 ? 28 : 36) - (width < 350 ? 30 : 34) - 20) / 3));
  const today = localDate();
  const [range, setRange] = useState(30);
  const [open, setOpen] = useState(false);
  const [wrappedOpen, setWrappedOpen] = useState(false);
  const [weight, setWeight] = useState('');
  const [error, setError] = useState('');
  const [bodyFat, setBodyFat] = useState('');
  const [waist, setWaist] = useState('');
  const [chest, setChest] = useState('');
  const [arm, setArm] = useState('');
  const [thigh, setThigh] = useState('');
  const [biomarkerName, setBiomarkerName] = useState('');
  const [biomarkerValue, setBiomarkerValue] = useState('');
  const [steps, setSteps] = useState<number | null>(null);
  const [stepsNote, setStepsNote] = useState(`Checking ${HEALTH_PROVIDER_NAME} for today steps.`);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [photoBusy, setPhotoBusy] = useState(false);

  const rangeStart = shiftDate(today, -range + 1);
  const data = n.weights.filter((item) => item.date >= rangeStart && item.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const smoothed = smoothWeightTrend(n.weights).filter((item) => item.date >= rangeStart && item.date <= today);
  const values = [...data.map((item) => item.weight), ...smoothed.map((item) => item.trend), n.profile.targetWeight];
  const min = (values.length ? Math.min(...values) : 70) - 0.5;
  const max = (values.length ? Math.max(...values) : 73) + 0.5;
  const dayNumber = (date: string) => {
    const [year, month, day] = date.split('-').map(Number);
    return Date.UTC(year!, month! - 1, day!) / 86400000;
  };
  const xFor = (date: string) => 30 + ((dayNumber(date) - dayNumber(rangeStart)) / Math.max(1, range - 1)) * 680;
  const yFor = (value: number) => 200 - ((value - min) / (max - min)) * 160;
  const points = data.map((item) => ({ x: xFor(item.date), y: yFor(item.weight) }));
  const trendPoints = smoothed.map((item) => ({ x: xFor(item.date), y: yFor(item.trend) }));
  const rawLine = points.map((point, index) => `${index ? 'L' : 'M'}${point.x},${point.y}`).join(' ');
  const line = trendPoints.map((point, index) => `${index ? 'L' : 'M'}${point.x},${point.y}`).join(' ');
  const week = calculateWeeklySummary(n.logs, n.goals);
  const latestWeight = [...n.weights].sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  const current = latestWeight?.weight ?? n.profile.weight;
  const weekLogs = n.logs.filter((log) => log.date >= shiftDate(today, -6) && log.date <= today);
  const todayLogs = n.logs.filter((log) => log.date === today);
  const todayMacros = sumMacros(todayLogs);
  const avgProteinG = week.loggedDays ? weekLogs.reduce((acc, log) => acc + log.macros.protein, 0) / week.loggedDays : 0;
  const weightDeltaKg = smoothed.length >= 2 ? smoothed.at(-1)!.trend - smoothed[0]!.trend : 0;
  const todayWater = n.waterLogs.filter((log) => log.date === today).reduce((sum, log) => sum + log.amountMl, 0);
  const waterGoal = n.profile.waterGoalMl ?? n.goals.waterMl ?? 2500;
  const latestBody = [...n.bodyLogs].sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  const latestPhoto = [...n.progressPhotos].sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  const topFood = Object.entries(weekLogs.reduce<Record<string, number>>((acc, log) => { acc[log.name] = (acc[log.name] ?? 0) + 1; return acc; }, {})).sort((a, b) => b[1] - a[1])[0]?.[0];

  const loadSteps = useCallback(async () => {
    try {
      const status = await getHealthStatus(n.user?.id);
      if (!status.enabled) {
        setSteps(null);
        setStepsNote(`Connect ${HEALTH_PROVIDER_NAME} in Settings to see real steps here. No step count is invented.`);
        return;
      }
      const summary = await readHealthSummary(today, n.user?.id);
      setSteps(summary.steps);
      setStepsNote(summary.steps === null ? `${HEALTH_PROVIDER_NAME} shared no step reading for today.` : `From ${HEALTH_PROVIDER_NAME} today.`);
    } catch {
      setSteps(null);
      setStepsNote(`${HEALTH_PROVIDER_NAME} steps could not load right now.`);
    }
  }, [n.user?.id, today]);

  useEffect(() => { void loadSteps(); }, [loadSteps, n.healthSyncMessage]);

  const capturePhoto = async () => {
    if (photoBusy) return;
    setPhotoBusy(true);
    setError('');
    try {
      const photo = await camera.current?.takePictureAsync({ quality: 0.85 });
      if (!photo?.uri) throw new Error('Unable to capture photo. Try again.');
      const base64 = await preparePhotoBase64(photo.uri, photo.width, photo.height, 800);
      const photoId = await n.uploadMealPhoto(base64);
      await n.addProgressPhoto(photoId ? { date: today, photoId } : { date: today, image: `data:image/jpeg;base64,${base64}` });
      void hapticGoalCelebration();
      setCameraOpen(false);
    } catch (captureError) {
      setError(captureError instanceof Error ? captureError.message : 'Photo could not save.');
    } finally {
      setPhotoBusy(false);
    }
  };

  return (
    <Page>
      <Heading eyebrow="THE BIGGER PICTURE" title="Small steps. Real progress." subtitle="Weight, body, water, steps and your weekly story in one garden." action={<Button title="＋ Log weight" onPress={() => setOpen(true)} />} />
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        {[
          ['Current weight', current.toFixed(1), 'kg'],
          ['Your goal', String(n.profile.targetWeight), 'kg'],
          ['Days nourished', String(week.loggedDays), 'this week'],
        ].map(([label, value, unit], index) => (
          <Card key={label} style={{ flexGrow: 1, flexBasis: compact ? (index === 2 ? '100%' : '47%') : '30%', minWidth: 0, gap: 6 }}>
            <Text numberOfLines={2} style={[s.sub, { fontSize: 11.5, lineHeight: 16, fontWeight: '800' }]}>{label}</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color: C.text, fontSize: compact ? 23 : 26, lineHeight: 31, fontWeight: '900', includeFontPadding: true }}>{value} <Text style={[s.sub, { fontSize: 11 }]}>{unit}</Text></Text>
          </Card>
        ))}
      </View>

      <Card>
        <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center', gap: 12 }}>
          <View style={{ gap: 6, flex: compact ? undefined : 1, minWidth: 0 }}>
            <Text style={s.label}>Weight</Text>
            <Text style={s.sub}>Latest {current.toFixed(1)} kg{latestWeight ? ` on ${latestWeight.date}` : ' from your profile'} · target {n.profile.targetWeight} kg shown as the green dashed line.</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6, alignSelf: compact ? 'flex-start' : 'auto' }}>
            {[7, 30, 90].map((days) => (
              <Pressable key={days} accessibilityLabel={`${days} day trend`} onPress={() => { if (range !== days) void hapticStrongSelection(); setRange(days); }} style={[s.pill, range === days && { backgroundColor: C.coral }]}>
                <Text style={[s.pillText, range === days && { color: C.onAccent }]}>{days}D</Text>
              </Pressable>
            ))}
          </View>
        </View>
        {data.length ? (
          <Svg viewBox="0 0 740 240" width="100%" height={compact ? 178 : 210}>
            <Defs>
              <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={C.coral} stopOpacity={0.2} />
                <Stop offset="1" stopColor={C.coral} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {[40, 90, 140, 190].map((y) => <Line key={y} x1={25} x2={720} y1={y} y2={y} stroke={C.line} strokeDasharray="4 5" />)}
            <Line x1={25} x2={720} y1={yFor(n.profile.targetWeight)} y2={yFor(n.profile.targetWeight)} stroke={C.green} strokeWidth={2} strokeDasharray="7 6" />
            {!!line && <Path d={`${line} L ${points.at(-1)?.x ?? 710},225 L 30,225 Z`} fill="url(#fade)" />}
            {!!rawLine && <Path d={rawLine} stroke={C.muted} strokeOpacity={0.35} strokeWidth={1} fill="none" />}
            {points.map((point, index) => <Circle key={index} cx={point.x} cy={point.y} r={2.5} fill={C.muted} opacity={0.45} />)}
            {!!line && <Path d={line} stroke={C.coral} strokeWidth={3} fill="none" />}
            {trendPoints.length > 0 && <Circle cx={trendPoints.at(-1)?.x} cy={trendPoints.at(-1)?.y} r={5} fill={C.coral} />}
          </Svg>
        ) : (
          <View style={{ alignItems: 'center', gap: 6, paddingVertical: 26, paddingHorizontal: 18, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.cardInner }}>
            <Text style={{ color: C.text, fontSize: 15, lineHeight: 21, fontWeight: '900', textAlign: 'center', includeFontPadding: true }}>Your trend starts here</Text>
            <Text style={[s.sub, { fontSize: 12, lineHeight: 18, textAlign: 'center' }]}>Log your first weight and the chart will grow with you.</Text>
          </View>
        )}
        <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
          <Text style={[s.sub, { fontSize: 11 }]}>{new Date(rangeStart + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</Text>
          <Text style={[s.sub, { fontSize: 11 }]}>{min.toFixed(1)} to {max.toFixed(1)} kg · target {n.profile.targetWeight} kg</Text>
          <Text style={[s.sub, { fontSize: 11 }]}>Today</Text>
        </View>
        <Button title="Add weight" secondary onPress={() => setOpen(true)} />
      </Card>

      <View style={[s.row, { flexWrap: 'wrap', alignItems: 'stretch' }]}>
        <Card style={{ flexGrow: 1, flexBasis: compact ? '47%' : '30%', minWidth: 0, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Footprints color={C.green} size={20} /><Text style={s.label}>Steps</Text></View>
          <Text style={{ color: C.text, fontSize: compact ? 24 : 28, lineHeight: 32, fontWeight: '900', includeFontPadding: true }}>{steps === null ? '—' : steps.toLocaleString()}</Text>
          <Text style={s.sub}>Goal {(n.profile.dailyStepsGoal ?? 8000).toLocaleString()} steps. {stepsNote}</Text>
          {steps !== null && <Progress value={steps / (n.profile.dailyStepsGoal ?? 8000)} color={C.green} />}
        </Card>
        <Card style={{ flexGrow: 1, flexBasis: compact ? '47%' : '30%', minWidth: 0, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Droplets color={C.blue} size={20} /><Text style={s.label}>Water today</Text></View>
          <Text style={{ color: C.text, fontSize: compact ? 24 : 28, lineHeight: 32, fontWeight: '900', includeFontPadding: true }}>{(todayWater / 1000).toFixed(2)} L</Text>
          <Text style={s.sub}>of {(waterGoal / 1000).toFixed(2)} L goal from your water logs.</Text>
          <Progress value={todayWater / waterGoal} color={C.blue} />
        </Card>
        <Card style={{ flexGrow: 1, flexBasis: compact ? '100%' : '30%', minWidth: 0, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Flame color={C.coral} size={20} /><Text style={s.label}>Streak</Text></View>
          <Text style={{ color: C.text, fontSize: compact ? 24 : 28, lineHeight: 32, fontWeight: '900', includeFontPadding: true }}>{n.streak.current} days</Text>
          <Text style={s.sub}>Longest {n.streak.longest} days · {n.streak.freezes} freezes ready.</Text>
        </Card>
      </View>

      <Card>
        <Text style={s.label}>Body</Text>
        <Text style={s.sub}>
          {latestBody
            ? `Latest on ${latestBody.date}${latestBody.bodyFatPct !== undefined ? ` · body fat ${latestBody.bodyFatPct}%` : ''}${latestBody.waistCm ? ` · waist ${latestBody.waistCm} cm` : ''}${latestBody.chestCm ? ` · chest ${latestBody.chestCm} cm` : ''}${latestBody.armCm ? ` · arm ${latestBody.armCm} cm` : ''}${latestBody.thighCm ? ` · thigh ${latestBody.thighCm} cm` : ''}`
            : n.profile.bodyFatPct !== undefined
              ? `Profile body fat ${n.profile.bodyFatPct}%. Add measurements to track change over time.`
              : 'No body measurements yet. Add body fat or tape measurements below.'}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          <Field label="Body fat percent" value={bodyFat} onChange={setBodyFat} keyboard />
          <Field label="Waist cm" value={waist} onChange={setWaist} keyboard />
          <Field label="Chest cm" value={chest} onChange={setChest} keyboard />
          <Field label="Arm cm" value={arm} onChange={setArm} keyboard />
          <Field label="Thigh cm" value={thigh} onChange={setThigh} keyboard />
        </View>
        <Button title="Save body measurements" secondary onPress={() => {
          const num = (value: string) => value.trim() ? Number(value) : undefined;
          const entry = { date: today, bodyFatPct: num(bodyFat), waistCm: num(waist), chestCm: num(chest), armCm: num(arm), thighCm: num(thigh) };
          if ([entry.bodyFatPct, entry.waistCm, entry.chestCm, entry.armCm, entry.thighCm].every((value) => value === undefined)) { setError('Add at least one body measurement.'); return; }
          if ([entry.bodyFatPct, entry.waistCm, entry.chestCm, entry.armCm, entry.thighCm].some(value => value !== undefined && (!Number.isFinite(value) || value <= 0 || value > 300))) { setError('Enter measurements as valid numbers.'); return; }
          if (entry.bodyFatPct !== undefined && (entry.bodyFatPct < 5 || entry.bodyFatPct > 60)) { setError('Body fat should be between 5 and 60 percent.'); return; }
          void n.addBodyLog(entry).then(() => {
            if (entry.bodyFatPct !== undefined) void n.updateProfile({ bodyFatPct: entry.bodyFatPct }).catch(() => undefined);
            setBodyFat(''); setWaist(''); setChest(''); setArm(''); setThigh(''); setError('');
          }).catch((saveError) => setError(saveError instanceof Error ? saveError.message : 'Could not save body log.'));
        }} />
      </Card>

      <Card>
        <Text style={s.label}>Biomarkers</Text>
        {n.biomarkers.length === 0 && <Text style={s.sub}>No biomarkers yet. Add lab values like HbA1c or vitamin D with the value from your report. We store only what you type.</Text>}
        {[...n.biomarkers].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8).map((item) => (
          <View key={item.id} style={[s.row, { flexWrap: 'wrap', alignItems: 'flex-start' }]}>
            <Text style={{ flex: 1, minWidth: 110, color: C.text, fontWeight: '700', lineHeight: 20, includeFontPadding: true }}>{item.name}</Text>
            <Text style={[s.sub, { flexShrink: 1 }]}>{item.value} · {item.date}</Text>
          </View>
        ))}
        <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
          <Field label="Biomarker name" value={biomarkerName} onChange={setBiomarkerName} />
          <Field label="Value with unit" value={biomarkerValue} onChange={setBiomarkerValue} />
        </View>
        <Button title="Add biomarker" secondary onPress={() => {
          if (!biomarkerName.trim() || !biomarkerValue.trim()) { setError('Add a biomarker name and value.'); return; }
          void n.addBiomarker({ date: today, name: biomarkerName.trim(), value: biomarkerValue.trim() })
            .then(() => { setBiomarkerName(''); setBiomarkerValue(''); setError(''); }).catch((saveError) => setError(saveError instanceof Error ? saveError.message : 'Could not save biomarker.'));
        }} />
      </Card>

      <Card>
        <View style={s.row}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.label}>Photos</Text>
            <Text style={s.sub}>{n.progressPhotos.length} progress photos{latestPhoto ? ` · latest ${latestPhoto.date}` : ' · add your first photo to see change clearly'}.</Text>
          </View>
          <ImagePlus color={C.coral} size={24} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {[...n.progressPhotos].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6).map((photo) => (
            photo.image
              ? <Image key={photo.id} source={{ uri: photo.image }} accessibilityLabel={`Progress photo ${photo.date}`} style={{ width: photoTile, height: Math.round(photoTile * 1.26), borderRadius: 14 }} />
              : <View key={photo.id} style={{ width: photoTile, height: Math.round(photoTile * 1.26), borderRadius: 14, backgroundColor: C.cardInner, alignItems: 'center', justifyContent: 'center', padding: 8 }}>
                  <Camera color={C.muted} size={22} />
                  <Text style={[s.sub, { textAlign: 'center', fontSize: 11 }]}>{photo.date}</Text>
                  <Text style={[s.sub, { textAlign: 'center', fontSize: 10 }]}>Private cloud photo</Text>
                </View>
          ))}
        </View>
        <Text style={s.sub}>Signed in photos save privately to your Oakawol account. Guest photos stay on this device. There is no gallery picker library in this build, so capture uses the in app camera.</Text>
        <Button title="Add progress photo" onPress={() => {
          if (!permission?.granted) {
            void requestPermission().then((result) => {
              if (result.granted) setCameraOpen(true);
              else setError('Camera access is off. Enable it in device settings to add a progress photo.');
            });
          } else setCameraOpen(true);
        }} />
      </Card>

      <Card>
        <Text style={s.label}>This week, in balance</Text>
        <Text style={s.sub}>Based on {week.loggedDays} logged days. Missing days are not counted.</Text>
        {([['Protein', week.proteinAdherence, C.green], ['Carbs', week.carbsAdherence, C.blue], ['Fat', week.fatAdherence, C.yellow]] as const).map(([label, value, color]) => (
          <View key={label} style={{ gap: 10 }}>
            <View style={[s.row, { flexWrap: 'wrap' }]}><Text numberOfLines={2} style={[s.sub, { fontSize: 11.5, lineHeight: 16, fontWeight: '800' }]}>{label}</Text><Text style={{ color, fontSize: 13 }}>{value}% adherence</Text></View>
            <Progress value={value / 100} color={color} />
          </View>
        ))}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Sparkles color={C.coral} size={19} />
          <Text style={s.sub}>Weekly Wrapped is ready from your real last seven days.</Text>
        </View>
        <Button title="View Weekly Wrapped" secondary onPress={() => { void hapticStrongSelection(); setWrappedOpen(true); }} />
      </Card>

      <PixelGardenCard calories={todayMacros.calories} calorieGoal={n.goals.calories} protein={todayMacros.protein} proteinGoal={n.goals.protein} waterMl={todayWater} waterGoalMl={waterGoal} mealsLogged={todayLogs.length} />
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}

      <WeeklyWrappedModal
        visible={wrappedOpen}
        onClose={() => setWrappedOpen(false)}
        streakDays={n.streak.current}
        avgProteinG={avgProteinG}
        mealsLogged={weekLogs.length}
        weightDeltaKg={weightDeltaKg}
        loggedDays={week.loggedDays}
        avgCalories={week.average.calories}
        topFood={topFood}
        waterLitres={n.waterLogs.filter((log) => log.date >= shiftDate(today, -6)).reduce((sum, log) => sum + log.amountMl, 0) / 1000}
      />

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', paddingHorizontal: compact ? 14 : 24, paddingTop: insets.top + 14, paddingBottom: insets.bottom + 14 }}>
          <Card style={{ width: '100%', maxWidth: 440, alignSelf: 'center' }}>
            <Text style={s.label}>A moment to check in</Text>
            <Field label="Weight (kg)" value={weight} onChange={setWeight} keyboard />
            {!!error && <Text style={s.error}>{error}</Text>}
            <Button title="Save weight" onPress={() => {
              const value = Number(weight);
              if (!Number.isFinite(value) || value < 30 || value > 400) { setError('Enter a weight between 30 and 400 kg.'); return; }
              void n.addWeight(value).then(() => { setOpen(false); setWeight(''); setError(''); }).catch((saveError) => setError(String(saveError.message)));
            }} />
            <Button title="Cancel" secondary onPress={() => setOpen(false)} />
          </Card>
        </View>
      </Modal>

      <Modal visible={cameraOpen} animationType="slide" onRequestClose={() => setCameraOpen(false)}>
        <View style={{ flex: 1, backgroundColor: C.bg, paddingHorizontal: compact ? 16 : 20, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16, gap: 14, justifyContent: 'center' }}>
          <Text style={s.label}>Progress photo</Text>
          <Text style={s.sub}>Same light and same pose each time makes change easy to see.</Text>
          {permission?.granted && <CameraView ref={camera} style={{ height: Math.min(460, Math.max(320, width * 1.18)), width: '100%', borderRadius: 20, overflow: 'hidden' }} facing="back" />}
          {!!error && <Text style={s.error}>{error}</Text>}
          <Button title={photoBusy ? 'Saving photo' : 'Capture and save'} disabled={photoBusy} onPress={() => void capturePhoto()} />
          <Button title="Cancel" secondary onPress={() => setCameraOpen(false)} />
        </View>
      </Modal>
    </Page>
  );
}
