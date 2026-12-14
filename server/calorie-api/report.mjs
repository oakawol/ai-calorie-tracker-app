// Weekly report aggregation and a dependency free vector PDF writer.
// Design: Oakawol wooden board and parchment Stardew premium theme.
// Every number comes from the synced diary. Missing data is labelled
// as not recorded instead of being invented.
import crypto from 'node:crypto';
import fs from 'node:fs';

let MICRO_CATALOGUE = { keys: [], foods: {} };
try {
  MICRO_CATALOGUE = JSON.parse(fs.readFileSync(new URL('./micro-catalogue.json', import.meta.url), 'utf8'));
} catch { /* micronutrient estimates simply stay empty without the catalogue */ }

export const MICRO_TARGETS = [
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
  { key: 'folate_mcg', label: 'Folate (B9)', unit: 'mcg', rda: 400, group: 'vitamins' },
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

export function weekRange(end = new Date()) {
  const day = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()));
  const start = new Date(day.getTime() - 6 * 86400000);
  const fmt = d => d.toISOString().slice(0, 10);
  return { start: fmt(start), end: fmt(day), key: fmt(start) };
}

const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const inRange = (date, range) => typeof date === 'string' && date >= range.start && date <= range.end;
function servingMultiplier(log) {
  const match = String(log?.serving || '').match(/^\s*([\d.]+)\s*[×x]/i);
  const value = match ? Number(match[1]) : 1;
  return Number.isFinite(value) && value > 0 && value <= 100 ? value : 1;
}
function microFor(log) {
  const values = MICRO_CATALOGUE.foods?.[log.foodId] || MICRO_CATALOGUE.foods?.[String(log.name || '').toLowerCase()];
  if (!values) return null;
  const scale = servingMultiplier(log);
  const out = {};
  MICRO_CATALOGUE.keys.forEach((key, i) => { out[key] = num(values[i]) * scale; });
  return out;
}

export function buildWeeklyReport(diary, range = weekRange()) {
  const profile = diary?.profile || {};
  const goals = diary?.goals || {};
  const logs = Array.isArray(diary?.logs) ? diary.logs.filter(l => inRange(l.date, range)) : [];
  const dates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${range.start}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });
  const waterLogs = Array.isArray(diary?.waterLogs) ? diary.waterLogs.filter(w => inRange(w.date, range)) : [];
  const sleepLogs = Array.isArray(diary?.sleepLogs) ? diary.sleepLogs.filter(w => inRange(w.date, range)) : [];
  const workouts = Array.isArray(diary?.workouts) ? diary.workouts.filter(w => inRange(w.date, range)) : [];
  const allWeights = Array.isArray(diary?.weights)
    ? diary.weights.filter(w => w.date && num(w.weight) > 0).sort((a, b) => a.date.localeCompare(b.date)) : [];
  const weekWeights = allWeights.filter(w => inRange(w.date, range));

  const micros = {};
  let microMatched = 0;
  const foods = new Map();
  const days = dates.map(date => ({
    date, calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, meals: 0,
    waterMl: waterLogs.filter(w => w.date === date).reduce((s, w) => s + num(w.amountMl), 0),
    foodWaterMl: 0,
    sleepHours: sleepLogs.filter(w => w.date === date).reduce((s, w) => s + num(w.hours), 0) || null,
    workouts: workouts.filter(w => w.date === date).length,
  }));
  const byDate = new Map(days.map(d => [d.date, d]));
  for (const log of logs) {
    const m = log.macros || {};
    const day = byDate.get(log.date);
    if (day) {
      day.calories += num(m.calories); day.protein += num(m.protein);
      day.carbs += num(m.carbs); day.fat += num(m.fat); day.meals += 1;
      day.foodWaterMl += num(log.waterMl);
    }
    foods.set(log.name, (foods.get(log.name) || 0) + 1);
    const micro = microFor(log);
    if (micro) {
      microMatched += 1;
      for (const [key, value] of Object.entries(micro)) micros[key] = (micros[key] || 0) + value;
      if (day) day.fiber += micro.fiber_g || 0;
    }
  }
  const logged = days.filter(d => d.meals > 0);
  const sum = key => days.reduce((s, d) => s + d[key], 0);
  const avgLogged = key => logged.length ? sum(key) / logged.length : 0;
  const weight = num(profile.weight) || (allWeights.at(-1)?.weight ?? null);
  const height = num(profile.height) || null;
  const bmi = weight && height ? weight / ((height / 100) ** 2) : null;
  let bmr = null;
  if (weight && height && num(profile.age)) {
    bmr = profile.bodyFatPct !== undefined && profile.bodyFatPct !== null
      ? 370 + 21.6 * weight * (1 - num(profile.bodyFatPct) / 100)
      : 10 * weight + 6.25 * height - 5 * num(profile.age) + (profile.sex === 'female' ? -161 : 5);
  }
  const maintenance = bmr ? Math.round(bmr * (num(profile.activity) || 1.375)) : null;
  const totals = {
    calories: Math.round(sum('calories')), protein: Math.round(sum('protein')),
    carbs: Math.round(sum('carbs')), fat: Math.round(sum('fat')),
    fiber: Math.round((micros.fiber_g || 0) * 10) / 10,
    waterMl: Math.round(sum('waterMl')), foodWaterMl: Math.round(sum('foodWaterMl')),
  };
  const deficitKcal = maintenance && logged.length ? Math.round(maintenance * logged.length - totals.calories) : null;
  const microRows = MICRO_TARGETS.map(t => {
    const value = Math.round((micros[t.key] || 0) * 10) / 10;
    const weeklyTarget = Math.round(t.rda * 7 * 10) / 10;
    return { ...t, value, weeklyTarget, pct: Math.min(100, Math.round(value / weeklyTarget * 100)) };
  });
  const category = keys => {
    const rows = microRows.filter(r => keys.includes(r.key));
    return { rows, pct: rows.length ? Math.round(rows.reduce((s, r) => s + r.pct, 0) / rows.length) : 0 };
  };
  const sleepTotal = sleepLogs.reduce((s, w) => s + num(w.hours), 0);
  return {
    range, profile, goals,
    name: profile.displayName || 'Friend',
    loggedDays: logged.length, meals: logs.length, days, totals,
    average: {
      calories: Math.round(avgLogged('calories')), protein: Math.round(avgLogged('protein')),
      carbs: Math.round(avgLogged('carbs')), fat: Math.round(avgLogged('fat')),
      fiber: Math.round(avgLogged('fiber') * 10) / 10,
    },
    topFoods: [...foods.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, count]) => ({ name, count })),
    waterAverageMl: Math.round(totals.waterMl / 7),
    weight, height, bmi: bmi ? Math.round(bmi * 10) / 10 : null,
    bmr: bmr ? Math.round(bmr) : null, maintenance, deficitKcal,
    estimatedKg: deficitKcal !== null ? Math.round(deficitKcal / 7700 * 100) / 100 : null,
    startWeight: num(profile.startWeight) || allWeights[0]?.weight || weight,
    latestWeight: allWeights.at(-1)?.weight || weight,
    goalWeight: num(profile.targetWeight) || null,
    allWeights, weekWeights,
    weightChangeKg: weekWeights.length >= 2
      ? Math.round((weekWeights.at(-1).weight - weekWeights[0].weight) * 10) / 10 : null,
    micros, microRows, microMatched,
    categories: {
      bone: category(['vitamin_d_mcg', 'vitamin_k_mcg', 'magnesium_mg', 'calcium_mg', 'zinc_mg']),
      blood: category(['iron_mg', 'zinc_mg', 'vitamin_k_mcg', 'vitamin_b12_mcg', 'folate_mcg']),
      cognitive: category(['magnesium_mg', 'vitamin_a_mcg', 'vitamin_b6_mg', 'vitamin_b1_mg', 'vitamin_b12_mcg']),
    },
    workouts, sleepLogs,
    workoutMinutes: workouts.reduce((s, w) => s + num(w.minutes), 0),
    workoutBurn: workouts.reduce((s, w) => s + num(w.calories), 0),
    strengthSessions: workouts.filter(w => w.kind === 'strength').length,
    cardioSessions: workouts.filter(w => w.kind === 'cardio').length,
    sleepTotal: Math.round(sleepTotal * 10) / 10,
    sleepAverage: sleepLogs.length ? Math.round(sleepTotal / sleepLogs.length * 10) / 10 : null,
    routines: Array.isArray(diary?.routines) ? diary.routines : [],
    bodyLogs: Array.isArray(diary?.bodyLogs) ? diary.bodyLogs.filter(w => inRange(w.date, range)) : [],
    biomarkers: Array.isArray(diary?.biomarkers) ? diary.biomarkers.filter(w => inRange(w.date, range)) : [],
    completedDays: Array.isArray(diary?.completedDays) ? diary.completedDays.filter(d => inRange(d, range)).length : 0,
  };
}

export function reportLines(report) {
  const lines = [
    'Oakawol Calorie Tracker', 'Your weekly report',
    `${report.range.start} to ${report.range.end}`, '',
    `Hello ${report.name},`,
    `You logged ${report.meals} meals on ${report.loggedDays} of 7 days.`, '',
    'Daily averages on logged days',
    `Calories: ${report.average.calories} kcal${report.goals.calories ? ` (goal ${report.goals.calories})` : ''}`,
    `Protein: ${report.average.protein} g${report.goals.protein ? ` (goal ${report.goals.protein} g)` : ''}`,
    `Carbs: ${report.average.carbs} g`, `Fat: ${report.average.fat} g`,
    `Fiber estimate: ${report.average.fiber} g`,
    `Water logged: ${report.totals.waterMl} ml this week`,
  ];
  if (report.weightChangeKg !== null) lines.push(`Weight change this week: ${report.weightChangeKg > 0 ? '+' : ''}${report.weightChangeKg} kg`);
  lines.push('', 'Day by day');
  for (const day of report.days) {
    lines.push(day.meals
      ? `${day.date}: ${Math.round(day.calories)} kcal, protein ${Math.round(day.protein)} g, ${day.meals} meals`
      : `${day.date}: not recorded`);
  }
  lines.push('', 'Foods you enjoyed most');
  if (!report.topFoods.length) lines.push('Nothing logged yet.');
  for (const food of report.topFoods) lines.push(`${food.name}: ${food.count} times`);
  lines.push('', 'Small steps still move you forward. Keep going at your pace.', '', 'Oakawol Calorie Tracker');
  return lines;
}

// ---- Vector canvas -------------------------------------------------------
const C = {
  parchment: [1, 0.965, 0.886], card: [1, 0.992, 0.961], ink: [0.231, 0.141, 0.075],
  muted: [0.45, 0.34, 0.23], wood: [0.541, 0.353, 0.169], woodDark: [0.35, 0.21, 0.09],
  border: [0.851, 0.725, 0.541], coral: [0.78, 0.318, 0.173], green: [0.243, 0.486, 0.31],
  yellow: [0.89, 0.627, 0.031], blue: [0.18, 0.431, 0.553], cream: [1, 0.941, 0.808],
  track: [0.91, 0.85, 0.72], white: [1, 1, 1], red: [0.75, 0.16, 0.12],
};
const esc = text => String(text ?? '')
  .replace(/[×]/g, 'x').replace(/[·•]/g, '-').replace(/[–—]/g, '-')
  .replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
  .replace(/[^\x20-\x7E]/g, '');
const fmt = (v, digits = 0) => Number(v || 0).toLocaleString('en-IN', {
  minimumFractionDigits: digits, maximumFractionDigits: digits,
});
const prettyDate = iso => {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
const dayLabel = iso => new Date(`${iso}T00:00:00Z`)
  .toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });

class Canvas {
  constructor() { this.ops = []; }
  color(c, stroke = false) { this.ops.push(`${c.join(' ')} ${stroke ? 'RG' : 'rg'}`); return this; }
  rect(x, y, w, h, fill, stroke, lw = 1) {
    if (fill) this.color(fill);
    if (stroke) { this.color(stroke, true); this.ops.push(`${lw} w`); }
    this.ops.push(`${x} ${y} ${w} ${h} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'}`);
    return this;
  }
  rrect(x, y, w, h, r, fill, stroke, lw = 1.2) {
    if (fill) this.color(fill);
    if (stroke) { this.color(stroke, true); this.ops.push(`${lw} w`); }
    const k = 0.5523 * r;
    this.ops.push([
      `${x + r} ${y} m`, `${x + w - r} ${y} l`,
      `${x + w - r + k} ${y} ${x + w} ${y + r - k} ${x + w} ${y + r} c`,
      `${x + w} ${y + h - r} l`,
      `${x + w} ${y + h - r + k} ${x + w - r + k} ${y + h} ${x + w - r} ${y + h} c`,
      `${x + r} ${y + h} l`,
      `${x + r - k} ${y + h} ${x} ${y + h - r + k} ${x} ${y + h - r} c`,
      `${x} ${y + r} l`,
      `${x} ${y + r - k} ${x + r - k} ${y} ${x + r} ${y} c`,
      fill && stroke ? 'B' : fill ? 'f' : 'S',
    ].join('\n'));
    return this;
  }
  circle(cx, cy, r, fill, stroke, lw = 1.2) {
    if (fill) this.color(fill);
    if (stroke) { this.color(stroke, true); this.ops.push(`${lw} w`); }
    const k = 0.5523 * r;
    this.ops.push([
      `${cx + r} ${cy} m`,
      `${cx + r} ${cy + k} ${cx + k} ${cy + r} ${cx} ${cy + r} c`,
      `${cx - k} ${cy + r} ${cx - r} ${cy + k} ${cx - r} ${cy} c`,
      `${cx - r} ${cy - k} ${cx - k} ${cy - r} ${cx} ${cy - r} c`,
      `${cx + k} ${cy - r} ${cx + r} ${cy - k} ${cx + r} ${cy} c`,
      fill && stroke ? 'B' : fill ? 'f' : 'S',
    ].join('\n'));
    return this;
  }
  line(x1, y1, x2, y2, stroke, lw = 1, dash = null) {
    this.color(stroke, true);
    this.ops.push(`${lw} w ${dash ? `[${dash}] 0 d` : '[] 0 d'} ${x1} ${y1} m ${x2} ${y2} l S [] 0 d`);
    return this;
  }
  text(str, x, y, size = 11, bold = false, color = C.ink, align = 'left') {
    const s = esc(str);
    const width = s.length * size * (bold ? 0.56 : 0.5);
    const tx = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
    this.color(color);
    this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${tx.toFixed(1)} ${y} Td (${s}) Tj ET`);
    return this;
  }
  wrap(str, x, y, maxWidth, size = 11, bold = false, color = C.ink, leading = null, align = 'left') {
    const charW = size * (bold ? 0.56 : 0.5);
    const maxChars = Math.max(8, Math.floor(maxWidth / charW));
    const words = String(str).split(/\s+/);
    const lines = [];
    let current = '';
    for (const word of words) {
      if ((current + ' ' + word).trim().length > maxChars && current) { lines.push(current); current = word; }
      else current = (current + ' ' + word).trim();
    }
    if (current) lines.push(current);
    lines.forEach((line, i) => this.text(line, align === 'center' ? x + maxWidth / 2 : x, y - i * (leading || size * 1.45), size, bold, color, align));
    return y - lines.length * (leading || size * 1.45);
  }
  bar(x, y, w, h, ratio, fill) {
    this.rrect(x, y, w, h, h / 2, C.track);
    const fw = Math.max(0, Math.min(1, ratio || 0)) * w;
    if (fw > 2) this.rrect(x, y, Math.max(fw, h), h, h / 2, fill);
    return this;
  }
  ring(cx, cy, r, ratio, color, label, sub) {
    this.circle(cx, cy, r, null, C.track, 7);
    const steps = Math.max(2, Math.round(48 * Math.min(1, Math.max(0, ratio))));
    this.color(color, true);
    this.ops.push('7 w 1 J');
    let path = '';
    for (let i = 0; i <= steps; i++) {
      const a = Math.PI / 2 - (i / 48) * Math.PI * 2;
      path += `${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)} ${i === 0 ? 'm' : 'l'} `;
    }
    this.ops.push(`${path} S`);
    this.text(label, cx, cy + 2, 15, true, C.ink, 'center');
    this.text(sub, cx, cy - 13, 8.5, false, C.muted, 'center');
    return this;
  }
  apple(cx, cy, r) {
    this.circle(cx - r * 0.42, cy - r * 0.1, r * 0.72, C.red);
    this.circle(cx + r * 0.42, cy - r * 0.1, r * 0.72, C.red);
    this.circle(cx, cy - r * 0.45, r * 0.78, C.red);
    this.line(cx, cy + r * 0.35, cx + r * 0.18, cy + r * 0.95, C.woodDark, 3);
    this.circle(cx + r * 0.55, cy + r * 0.82, r * 0.34, C.green);
    this.circle(cx - r * 0.45, cy + r * 0.18, r * 0.2, [1, 0.75, 0.65]);
    return this;
  }
  stream() { return this.ops.join('\n'); }
}

function pageShell(report, title, pageNo, totalPages) {
  const p = new Canvas();
  p.rect(0, 0, 595, 842, C.parchment);
  // faint pixel garden dots
  for (let x = 24; x < 580; x += 56) for (let y = 36; y < 740; y += 56) p.rect(x, y, 2.4, 2.4, [0.93, 0.85, 0.68]);
  // wooden board header
  p.rect(0, 766, 595, 76, C.wood);
  p.rect(0, 766, 595, 5, C.woodDark);
  for (let x = 0; x < 595; x += 74) p.line(x, 771, x, 842, [0.47, 0.3, 0.14], 1.4);
  p.rrect(34, 780, 48, 48, 10, C.cream, C.woodDark, 2);
  p.apple(58, 802, 15);
  p.text('Oakawol Calorie Tracker', 96, 808, 19, true, C.white);
  p.text(`Weekly Report  |  ${prettyDate(report.range.start)} - ${prettyDate(report.range.end)}`, 96, 786, 11, false, C.cream);
  p.text(title.toUpperCase(), 561, 800, 13, true, C.cream, 'right');
  p.text(`Page ${pageNo} of ${totalPages}`, 561, 34, 9, false, C.muted, 'right');
  p.text('Made from your synced diary. Estimates are labelled.', 34, 34, 9, false, C.muted);
  return p;
}
function card(p, x, y, w, h) { p.rrect(x, y, w, h, 14, C.card, C.border, 1.4); }
function sectionTitle(p, text, y) {
  p.text(text, 297.5, y, 19, true, C.woodDark, 'center');
  p.rect(257, y - 10, 81, 4, C.coral);
}
function chartCard(p, x, y, w, h, title, totalText, values, goal, color, unit) {
  card(p, x, y, w, h);
  p.circle(x + 20, y + h - 24, 7, color);
  p.text(title, x + 34, y + h - 29, 12.5, true);
  p.text(totalText, x + w - 14, y + h - 29, 10.5, true, C.muted, 'right');
  const plotX = x + 36, plotW = w - 54, base = y + 34, plotH = h - 92;
  const max = Math.max(goal || 0, ...values, 1) * 1.12;
  for (let i = 0; i <= 3; i++) {
    const gy = base + plotH * i / 3;
    p.line(plotX, gy, plotX + plotW, gy, [0.9, 0.83, 0.7], 0.7);
    p.text(fmt(max * i / 3), plotX - 3, gy - 3, 7, false, C.muted, 'right');
  }
  if (goal) {
    const gy = base + plotH * Math.min(1, goal / max);
    p.line(plotX, gy, plotX + plotW, gy, C.woodDark, 1.1, '5 4');
    p.text(`goal ${fmt(goal)}${unit}`, plotX + plotW, gy + 4, 7.5, false, C.woodDark, 'right');
  }
  const slot = plotW / 7;
  values.forEach((value, i) => {
    const bh = Math.max(value > 0 ? 4 : 0, plotH * value / max);
    if (bh) p.rrect(plotX + i * slot + slot * 0.24, base, slot * 0.52, bh, 3, color);
    else p.rect(plotX + i * slot + slot * 0.24, base, slot * 0.52, 2, C.track);
  });
  return p;
}
function dayLabels(p, report, x, y, w) {
  const slot = (w - 54) / 7;
  report.days.forEach((day, i) => {
    p.text(dayLabel(day.date).slice(0, 2), x + 36 + i * slot + slot / 2, y, 8, false, C.muted, 'center');
  });
}

function summaryPage(report, pageNo, total) {
  const p = pageShell(report, 'Summary', pageNo, total);
  const profile = report.profile;
  card(p, 34, 640, 527, 104);
  p.circle(92, 692, 34, C.cream, C.border, 2);
  p.apple(92, 690, 22);
  p.text(report.name, 146, 712, 17, true);
  p.text(profile.goal === 'lose' ? 'Goal: Lose weight' : profile.goal === 'gain' ? 'Goal: Gain weight' : 'Goal: Maintain weight', 146, 690, 11, false, C.muted);
  p.text(`${report.loggedDays} of 7 days logged  |  ${report.meals} meals`, 146, 668, 11, true, C.green);
  const stats = [
    ['Weight', report.weight ? `${fmt(report.weight, 1)} kg` : 'Not recorded'],
    ['Height', report.height ? `${fmt(report.height)} cm` : 'Not recorded'],
    ['Age', profile.age ? `${profile.age}` : '-'],
    ['BMR', report.bmr ? `${fmt(report.bmr)} kcal` : '-'],
    ['BMI', report.bmi ? `${report.bmi}` : '-'],
    ['Maintenance', report.maintenance ? `${fmt(report.maintenance)} kcal` : '-'],
  ];
  stats.forEach(([label, value], i) => {
    const x = 330 + (i % 3) * 78, y = 714 - Math.floor(i / 3) * 38;
    p.text(label, x, y, 9, false, C.muted);
    p.text(value, x, y - 16, 11.5, true);
  });
  // journey
  card(p, 34, 548, 527, 76);
  p.text('Weight journey', 54, 598, 12.5, true);
  const start = report.startWeight, latest = report.latestWeight, goal = report.goalWeight;
  p.text(`First recorded: ${start ? fmt(start, 1) + ' kg' : '-'}`, 54, 578, 10.5, false, C.muted);
  p.text(`Latest: ${latest ? fmt(latest, 1) + ' kg' : '-'}`, 297, 578, 10.5, true, C.coral, 'center');
  p.text(`Goal: ${goal ? fmt(goal, 1) + ' kg' : '-'}`, 541, 578, 10.5, false, C.muted, 'right');
  let ratio = 0;
  if (start && latest && goal && Math.abs(start - goal) > 0) {
    ratio = Math.max(0, Math.min(1, Math.abs(start - latest) / Math.abs(start - goal)));
  }
  p.bar(54, 556, 487, 10, ratio, C.coral);
  p.text(`${Math.round(ratio * 100)}% of the way`, 541, 598, 10.5, true, C.coral, 'right');

  sectionTitle(p, 'SUMMARY', 512);
  const summary = report.loggedDays === 0
    ? 'No meals were synced this week, so this report cannot judge your nutrition honestly yet. One honest log restarts the garden.'
    : `You logged ${report.meals} meals on ${report.loggedDays} of 7 days. On logged days you averaged ${fmt(report.average.calories)} kcal and ${fmt(report.average.protein)} g protein against goals of ${fmt(report.goals.calories)} kcal and ${fmt(report.goals.protein)} g. ${report.loggedDays < 5 ? 'More logged days will make every number in this report sharper.' : 'That consistency makes these averages trustworthy.'}`;
  p.wrap(summary, 54, 486, 487, 12, false, C.ink, 18, 'center');
  if (report.deficitKcal !== null) {
    p.rrect(54, 388, 487, 52, 12, [0.92, 0.95, 0.88], C.border, 1.2);
    const verb = report.deficitKcal >= 0 ? 'deficit' : 'surplus';
    p.wrap(`On logged days only, you were in an estimated ${fmt(Math.abs(report.deficitKcal))} kcal ${verb} against maintenance, about ${fmt(Math.abs(report.estimatedKg), 2)} kg of weight change. Unlogged days are not counted.`,
      74, 424, 447, 11, true, C.woodDark, 15, 'center');
  }
  const cards = [
    ['Calories', `${fmt((report.goals.calories || 0) * 7)} kcal`, 'Weekly goal', `${fmt(report.totals.calories)} kcal`, 'Logged', C.coral],
    ['Protein', `${fmt((report.goals.protein || 0) * 7)} g`, 'Weekly goal', `${fmt(report.totals.protein)} g`, 'Logged', C.yellow],
    ['Fiber', `${fmt((report.goals.fiber || 30) * 7)} g`, 'Weekly goal', `${fmt(report.totals.fiber, 1)} g`, 'Estimated', C.green],
  ];
  cards.forEach(([title, goalV, goalL, loggedV, loggedL, color], i) => {
    const x = 34 + i * 179;
    card(p, x, 238, 169, 132);
    p.circle(x + 26, 340, 13, color);
    p.text(title, x + 48, 334, 13, true);
    p.text(goalL, x + 18, 306, 9.5, false, C.muted);
    p.text(goalV, x + 18, 284, 16, true);
    p.line(x + 18, 272, x + 151, 272, C.border, 1);
    p.text(loggedL, x + 18, 258, 9.5, false, C.muted);
    p.text(loggedV, x + 92, 258, 13, true, color);
  });
  card(p, 34, 128, 527, 88);
  p.text('Also this week', 54, 190, 12.5, true);
  const also = [
    ['Water logged', `${fmt(report.totals.waterMl / 1000, 1)} L`],
    ['Workouts', `${report.workouts.length}`],
    ['Sleep nights', `${report.sleepLogs.length}`],
    ['Days completed', `${report.completedDays}`],
  ];
  also.forEach(([label, value], i) => {
    const x = 54 + i * 128;
    p.text(value, x, 162, 17, true, C.woodDark);
    p.text(label, x, 144, 9.5, false, C.muted);
  });
  p.wrap('Please note: nutrition and micronutrient figures are estimates from your logged foods. This report only uses data synced to your Oakawol account.',
    54, 104, 487, 9.5, false, C.muted, 14, 'center');
  return p;
}

function nutritionPage(report, pageNo, total) {
  const p = pageShell(report, 'Nutrition', pageNo, total);
  sectionTitle(p, 'NUTRITION', 728);
  const waterGoalL = (report.profile.waterGoalMl || report.goals.waterMl || 2500) / 1000;
  const charts = [
    [34, 520, 'Calories', `Total: ${fmt(report.totals.calories)} kcal`, report.days.map(d => Math.round(d.calories)), report.goals.calories, C.coral, ''],
    [304, 520, 'Protein', `Total: ${fmt(report.totals.protein)} g`, report.days.map(d => Math.round(d.protein)), report.goals.protein, C.yellow, 'g'],
    [34, 330, 'Fiber (est.)', `Total: ${fmt(report.totals.fiber, 1)} g`, report.days.map(d => Math.round(d.fiber * 10) / 10), report.goals.fiber || 30, C.green, 'g'],
    [304, 330, 'Water logged', `Total: ${fmt(report.totals.waterMl / 1000, 1)} L`, report.days.map(d => Math.round(d.waterMl / 100) / 10), waterGoalL, C.blue, 'L'],
  ];
  for (const [x, y, title, totalText, values, goal, color, unit] of charts) {
    chartCard(p, x, y, 257, 176, title, totalText, values, goal, color, unit);
    dayLabels(p, report, x, y + 16, 257);
  }
  const good = [];
  const better = [];
  if (report.topFoods.length) good.push(`Your most logged foods were ${report.topFoods.slice(0, 3).map(f => f.name).join(', ')}. Repeat favourites make logging faster and steadier.`);
  if (report.average.protein >= (report.goals.protein || 0) && report.loggedDays) good.push(`Protein averaged ${fmt(report.average.protein)} g on logged days, at or above your ${fmt(report.goals.protein)} g goal. That protects muscle while weight moves.`);
  if (report.microMatched) good.push(`Micronutrients could be estimated from ${report.microMatched} matched foods, so the next page is grounded in your real meals.`);
  if (!good.length) good.push('Log your first meals and this section will name your real wins.');
  if (report.loggedDays < 7) better.push(`Only ${report.loggedDays} of 7 days have food logs. Averages cannot see unlogged days, so log even roughly on busy days.`);
  if (report.loggedDays && report.average.protein < (report.goals.protein || 0)) better.push(`Protein averaged ${fmt(report.average.protein)} g against a ${fmt(report.goals.protein)} g goal. Add about ${Math.max(10, report.goals.protein - report.average.protein)} g a day with paneer, soya, dal, curd or eggs.`);
  if (!report.totals.waterMl) better.push('No water was logged this week. Tap the water card in the app so hydration shows up here.');
  const sugar = report.micros.sugar_g || 0;
  if (sugar > 50 * Math.max(1, report.loggedDays)) better.push(`Estimated sugar reached ${fmt(sugar)} g across logged foods. Watch sweet drinks and desserts first.`);
  if (!better.length) better.push('Keep the rhythm. Small trims beat big bans.');
  p.text('Top things which were good:', 34, 292, 13, true, C.green);
  let y = 270;
  for (const item of good.slice(0, 3)) { p.circle(42, y + 4, 3, C.green); y = p.wrap(item, 56, y, 505, 11, false, C.ink, 16) - 8; }
  p.text('Top things that could be better:', 34, y - 6, 13, true, C.coral);
  y -= 28;
  for (const item of better.slice(0, 3)) { p.circle(42, y + 4, 3, C.coral); y = p.wrap(item, 56, y, 505, 11, false, C.ink, 16) - 8; }
  return p;
}

function microPage(report, pageNo, total) {
  const p = pageShell(report, 'Micronutrients', pageNo, total);
  sectionTitle(p, 'MICRONUTRIENTS', 728);
  p.wrap(report.microMatched
    ? `Estimated from ${report.microMatched} matched logged foods. Bars show the share of a full 7 day reference, so unlogged days lower every bar.`
    : 'No matched foods this week, so micronutrients cannot be estimated honestly yet.',
  54, 700, 487, 10.5, false, C.muted, 15, 'center');
  const cats = [
    ['Bone Health', report.categories.bone, C.blue],
    ['Blood Health', report.categories.blood, C.coral],
    ['Cognitive Health', report.categories.cognitive, C.green],
  ];
  cats.forEach(([title, cat, color], ci) => {
    const y = 560 - ci * 132;
    card(p, 34, y, 252, 120);
    p.text(title, 50, y + 92, 13.5, true, color);
    p.text(`${cat.pct}% avg`, 270, y + 92, 11, true, color, 'right');
    cat.rows.slice(0, 5).forEach((row, i) => {
      const ry = y + 66 - i * 15;
      p.text(row.label, 50, ry, 9.5, false);
      p.bar(140, ry - 1, 62, 6, row.pct / 100, row.pct >= 50 ? C.green : row.pct >= 20 ? C.yellow : C.coral);
      p.text(`${row.pct}%`, 270, ry, 9.5, true, C.muted, 'right');
    });
  });
  card(p, 300, 176, 261, 496);
  p.text('Vitamins and Minerals Raw Data', 316, 646, 12.5, true);
  let y = 622;
  for (const group of ['vitamins', 'minerals', 'other']) {
    p.text(group === 'other' ? 'Fiber, sugar and limits' : group[0].toUpperCase() + group.slice(1), 316, y, 11, true, C.blue);
    y -= 17;
    for (const row of report.microRows.filter(r => r.group === group)) {
      p.text(row.label, 316, y, 8.8, false);
      p.bar(392, y - 1, 62, 5.5, row.pct / 100, row.pct >= 50 ? C.green : row.pct >= 20 ? C.yellow : C.coral);
      p.text(`${fmt(row.value, row.value < 10 ? 1 : 0)} / ${fmt(row.weeklyTarget)} ${row.unit}`, 545, y, 7.8, false, C.muted, 'right');
      y -= 14.5;
    }
    y -= 8;
  }
  p.ring(92, 104, 34, report.categories.bone.pct / 100, C.blue, `${report.categories.bone.pct}%`, 'Bone');
  p.ring(172, 104, 34, report.categories.blood.pct / 100, C.coral, `${report.categories.blood.pct}%`, 'Blood');
  p.ring(252, 104, 34, report.categories.cognitive.pct / 100, C.green, `${report.categories.cognitive.pct}%`, 'Cognitive');
  const low = report.microRows.filter(r => r.group !== 'other').sort((a, b) => a.pct - b.pct).slice(0, 4);
  p.wrap(low.length && report.microMatched
    ? `Lowest this week: ${low.map(r => r.label).join(', ')}. Colourful plates with leafy greens, fruit, nuts, seeds and dairy or fortified alternatives close most gaps.`
    : 'Log matched whole foods and your lowest nutrients will appear here with food ideas.',
  316, 128, 229, 10.5, false, C.ink, 15);
  return p;
}

function activityPage(report, pageNo, total) {
  const p = pageShell(report, 'Activity and Sleep', pageNo, total);
  sectionTitle(p, 'ACTIVITY / CARDIO', 728);
  card(p, 34, 596, 257, 104);
  p.text('Workouts', 54, 670, 13, true);
  p.text(`${report.workouts.length} sessions`, 54, 638, 24, true, C.coral);
  p.text(`${report.strengthSessions} strength  |  ${report.cardioSessions} cardio`, 54, 614, 11, false, C.muted);
  card(p, 304, 596, 257, 104);
  p.text('Training load', 324, 670, 13, true);
  p.text(`${fmt(report.workoutMinutes)} min`, 324, 638, 24, true, C.green);
  p.text(`${fmt(report.workoutBurn)} kcal burned in logged workouts`, 324, 614, 11, false, C.muted);
  card(p, 34, 470, 527, 110);
  p.text('Sessions this week', 54, 550, 13, true);
  if (!report.workouts.length) {
    p.wrap('No workouts were logged this week. Strength training helps build and retain muscle, protect joints and keep metabolism healthy. Plan a session in the Workouts tab and it will appear here with minutes and burn.',
      54, 526, 487, 11.5, false, C.ink, 17);
  } else {
    report.workouts.slice(0, 4).forEach((w, i) => {
      const y = 524 - i * 18;
      p.text(String(w.title || 'Workout').slice(0, 42), 54, y, 11, true);
      p.text(`${prettyDate(w.date)}  |  ${fmt(w.minutes)} min  |  ${fmt(w.calories)} kcal`, 541, y, 10.5, false, C.muted, 'right');
    });
  }
  card(p, 34, 392, 527, 62);
  p.text('Steps', 54, 424, 13, true);
  p.wrap(`Daily steps goal: ${fmt(report.profile.dailyStepsGoal || 8000)}. Steps live in Apple Health on your phone and are not synced to this email report yet, so no step total is invented here.`,
    110, 424, 431, 11, false, C.muted, 16);
  sectionTitle(p, 'SLEEP', 348);
  chartCard(p, 34, 150, 320, 168, 'Sleep', `Total: ${fmt(report.sleepTotal, 1)} hrs`,
    report.days.map(d => d.sleepHours || 0), report.profile.sleepGoalHours || 8, C.blue, 'h');
  dayLabels(p, report, 34, 166, 320);
  card(p, 368, 150, 193, 168);
  p.text('Average sleep', 386, 288, 12, true);
  p.text(report.sleepAverage !== null ? `${fmt(report.sleepAverage, 1)} hrs` : 'Not recorded', 386, 256, 22, true, C.blue);
  p.wrap(report.sleepLogs.length
    ? `Across ${report.sleepLogs.length} logged nights against a ${report.profile.sleepGoalHours || 8} hour goal.`
    : 'No sleep was recorded this week. Add sleep from Home recovery, or connect a tracker, and this section will fill honestly.',
  386, 228, 157, 11, false, C.muted, 16);
  p.wrap('Sleep, protein and training work as one team. Short sleep makes hunger louder and recovery slower, so protect the night like a workout.',
    54, 116, 487, 11.5, false, C.ink, 17, 'center');
  return p;
}

function progressPage(report, pageNo, total) {
  const p = pageShell(report, 'Progress', pageNo, total);
  sectionTitle(p, 'PROGRESS', 728);
  card(p, 34, 500, 527, 200);
  p.text('Weight', 54, 668, 14, true);
  p.text(report.weightChangeKg !== null
    ? `Change this week: ${report.weightChangeKg > 0 ? '+' : ''}${fmt(report.weightChangeKg, 1)} kg`
    : 'Change this week: needs 2 weigh-ins', 541, 668, 11, true, C.coral, 'right');
  const weights = report.allWeights.slice(-14);
  if (weights.length >= 2) {
    const values = weights.map(w => w.weight);
    const min = Math.min(...values, report.goalWeight || Infinity) - 0.6;
    const max = Math.max(...values) + 0.6;
    const x0 = 70, x1 = 525, y0 = 540, y1 = 640;
    for (let i = 0; i <= 3; i++) {
      const gy = y0 + (y1 - y0) * i / 3;
      p.line(x0, gy, x1, gy, [0.9, 0.83, 0.7], 0.8);
      p.text(fmt(min + (max - min) * i / 3, 1), x0 - 6, gy - 3, 8, false, C.muted, 'right');
    }
    if (report.goalWeight) {
      const gy = y0 + (y1 - y0) * (report.goalWeight - min) / (max - min);
      p.line(x0, gy, x1, gy, C.green, 1.2, '5 4');
      p.text(`goal ${fmt(report.goalWeight, 1)} kg`, x1, gy + 5, 8.5, true, C.green, 'right');
    }
    let path = '';
    weights.forEach((w, i) => {
      const x = x0 + (x1 - x0) * (weights.length === 1 ? 0 : i / (weights.length - 1));
      const y = y0 + (y1 - y0) * (w.weight - min) / (max - min);
      path += `${x.toFixed(1)} ${y.toFixed(1)} ${i === 0 ? 'm' : 'l'} `;
      p.circle(x, y, 4, C.coral, C.white, 1.4);
    });
    p.color(C.coral, true);
    p.ops.push(`2.4 w ${path} S`);
    p.text(prettyDate(weights[0].date), x0, 520, 9, false, C.muted);
    p.text(prettyDate(weights.at(-1).date), x1, 520, 9, false, C.muted, 'right');
  } else {
    p.wrap('Only one weigh-in is synced so far. Weigh in a few mornings a week and your trend line will grow here.',
      54, 620, 487, 12, false, C.muted, 18, 'center');
  }
  card(p, 34, 318, 527, 162);
  p.text('Seven day rhythm', 54, 450, 13.5, true);
  const rows = [
    ['Calories', d => d.meals ? d.calories / (report.goals.calories || 1) : null],
    ['Protein', d => d.meals ? d.protein / (report.goals.protein || 1) : null],
    ['Water', d => d.waterMl ? d.waterMl / (report.profile.waterGoalMl || report.goals.waterMl || 2500) : null],
    ['Workout', d => d.workouts ? 1 : null],
    ['Sleep', d => d.sleepHours ? d.sleepHours / (report.profile.sleepGoalHours || 8) : null],
  ];
  report.days.forEach((day, i) => p.text(dayLabel(day.date).slice(0, 2), 150 + i * 56, 428, 9, true, C.muted, 'center'));
  rows.forEach(([label, ratio], ri) => {
    const y = 410 - ri * 17;
    p.text(label, 54, y, 10.5, false);
    report.days.forEach((day, i) => {
      const r = ratio(day);
      const color = r === null ? C.track : r >= 0.85 && r <= 1.15 ? C.green : r >= 0.55 && r <= 1.4 ? C.yellow : C.coral;
      p.rrect(128 + i * 56, y - 3, 44, 13, 6, color);
    });
  });
  p.text('Green on target, yellow near, coral off, pale not recorded.', 54, 330, 9.5, false, C.muted);
  card(p, 34, 176, 527, 132);
  p.text('Observations', 54, 278, 13.5, true);
  const obs = [];
  if (report.latestWeight && report.startWeight) {
    obs.push(`Weight moved from ${fmt(report.startWeight, 1)} kg first recorded to ${fmt(report.latestWeight, 1)} kg latest${report.goalWeight ? `, with ${fmt(Math.abs(report.latestWeight - report.goalWeight), 1)} kg to your ${fmt(report.goalWeight, 1)} kg goal` : ''}.`);
  }
  obs.push(report.loggedDays >= 5
    ? `Logging on ${report.loggedDays} of 7 days gives this report a solid base. Keep that streak alive.`
    : `Logging on ${report.loggedDays} of 7 days is the main limiter right now. More logged days beat perfect days.`);
  if (report.bodyLogs.length) obs.push(`${report.bodyLogs.length} body measurements were logged this week.`);
  if (report.biomarkers.length) obs.push(`${report.biomarkers.length} biomarker entries were logged this week.`);
  let y = 254;
  for (const item of obs) { p.circle(62, y + 4, 3, C.coral); y = p.wrap(item, 76, y, 465, 11.5, false, C.ink, 17) - 8; }
  p.wrap('Holding steady for a week is normal. Judge the trend over a month, not a single morning.',
    54, 140, 487, 11.5, true, C.woodDark, 17, 'center');
  return p;
}

function nextWeekPage(report, pageNo, total) {
  const p = pageShell(report, 'Next Week', pageNo, total);
  sectionTitle(p, 'THINGS TO LOOK FORWARD TO', 728);
  p.text('NEXT WEEK', 297.5, 700, 13, true, C.coral, 'center');
  const proteinGap = Math.max(0, (report.goals.protein || 0) - report.average.protein);
  const actions = [
    ['NUTRITION', C.green, report.loggedDays < 5
      ? `Log every meal on at least 5 days, even roughly. ${proteinGap ? `Add about ${Math.max(10, proteinGap)} g protein a day with paneer, soya, dal, curd or eggs, and keep fiber near ${report.goals.fiber || 30} g.` : 'Keep protein where it is and push fiber with fruit, salad and beans.'}`
      : `Keep the logging streak. ${proteinGap ? `Close the ${proteinGap} g protein gap with one protein-first meal a day.` : 'Protein is on goal, so focus on fiber, colour and water.'}`],
    ['ACTIVITY / CARDIO', C.blue, `Aim for ${fmt(report.profile.dailyStepsGoal || 8000)} steps a day. Short post-meal walks are the easiest win, and they help digestion too.`],
    ['WORKOUT', C.coral, report.workouts.length < 3
      ? 'Plan 3 short sessions before the week starts. Cover chest, back, legs and core across the week, even with bodyweight moves at home.'
      : 'Training rhythm is alive. Add one exercise for your least trained muscle and keep progressive overload gentle.'],
    ['SLEEP', C.wood, report.sleepLogs.length
      ? `Protect your ${report.profile.sleepGoalHours || 8} hour sleep goal. Average this week was ${fmt(report.sleepAverage, 1)} hours across logged nights.`
      : `Record sleep this week against your ${report.profile.sleepGoalHours || 8} hour goal so recovery stops being a guess.`],
  ];
  actions.forEach(([title, color, body], i) => {
    const y = 572 - i * 104;
    card(p, 34, y, 527, 96);
    p.circle(74, y + 48, 20, color);
    p.text(String(i + 1), 74, y + 41, 17, true, C.white, 'center');
    p.text(title, 112, y + 66, 13.5, true, color);
    p.wrap(body, 112, y + 44, 429, 11.5, false, C.ink, 17);
  });
  card(p, 34, 150, 527, 92);
  p.text('Your daily targets', 54, 212, 13, true);
  const targets = [
    ['Calories', `${fmt(report.goals.calories)} kcal`], ['Protein', `${fmt(report.goals.protein)} g`],
    ['Carbs', `${fmt(report.goals.carbs)} g`], ['Fat', `${fmt(report.goals.fat)} g`],
    ['Fiber', `${fmt(report.goals.fiber || 30)} g`],
    ['Water', `${fmt((report.profile.waterGoalMl || report.goals.waterMl || 2500) / 1000, 1)} L`],
  ];
  targets.forEach(([label, value], i) => {
    const x = 54 + (i % 3) * 168, y = 186 - Math.floor(i / 3) * 28;
    p.text(label, x, y, 10, false, C.muted);
    p.text(value, x + 62, y, 11.5, true);
  });
  const confidence = report.loggedDays >= 6 ? 'High' : report.loggedDays >= 4 ? 'Medium' : report.loggedDays >= 1 ? 'Low' : 'No data yet';
  p.wrap(`Report confidence: ${confidence}. Confidence rises with more logged days because averages stop guessing. Estimates can be inaccurate, so treat this as guidance, not medical advice.`,
    54, 126, 487, 10.5, false, C.muted, 16, 'center');
  p.apple(297, 80, 15);
  p.text('Oakawol Calorie Tracker', 297, 52, 12, true, C.woodDark, 'center');
  return p;
}

export function makeReportPdf(report) {
  const builders = [summaryPage, nutritionPage, microPage, activityPage, progressPage, nextWeekPage];
  const streams = builders.map((build, i) => build(report, i + 1, builders.length).stream());
  return assemblePdf(streams);
}

function assemblePdf(streams) {
  const objects = [];
  const add = body => { objects.push(body); return objects.length; };
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const boldId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const pageIds = [];
  for (const stream of streams) {
    const streamId = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
    // Parent must be an indirect reference ("5 0 R"), not a bare number.
    // Desktop readers forgive a bare "/Parent 5", but iOS PDFKit rejects
    // the whole file with "something went wrong".
    pageIds.push(add(`<< /Type /Page /Parent PAGES_ID /MediaBox [0 0 595 842] /Resources << /ProcSet [/PDF /Text] /Font << /F1 ${fontId} 0 R /F2 ${boldId} 0 R >> >> /Contents ${streamId} 0 R >>`));
  }
  const pagesId = add(`<< /Type /Pages /Kids [${pageIds.map(id => id + ' 0 R').join(' ')}] /Count ${pageIds.length} >>`);
  const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  const infoId = add('<< /Title (Oakawol weekly report) /Author (Oakawol Calorie Tracker) /Producer (Oakawol Calorie Tracker) >>');
  // The binary comment line after the header tells mail and file tools to
  // treat this as a binary PDF. Without it some phone viewers refuse to
  // open the attachment even though desktop readers accept it.
  let pdf = '%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n';
  const offsets = [0];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${index + 1} 0 obj\n${body.replace('PAGES_ID', `${pagesId} 0 R`)}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  const fileId = crypto.createHash('md5').update(pdf).digest('hex');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R /ID [<${fileId}><${fileId}>] >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

// Plain text fallback kept for callers that only have lines.
export function makePdf(lines) {
  const perPage = 42;
  const pages = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
  if (!pages.length) pages.push([]);
  const streams = pages.map(pageLines => {
    const p = new Canvas();
    p.rect(0, 0, 595, 842, C.parchment);
    pageLines.forEach((line, i) => p.text(line, 56, 780 - i * 17, i === 0 ? 19 : i === 1 ? 15 : 11.5, i < 2));
    return p.stream();
  });
  return assemblePdf(streams);
}

// Email attachment shape for the provider API. The content type must be
// stated explicitly: without it some mail apps treat the file as unknown
// binary data and will not preview or open the PDF on the phone.
export function weeklyReportAttachment(pdf) {
  return {
    filename: 'oakawol-weekly-report.pdf',
    content: pdf.toString('base64'),
    content_type: 'application/pdf',
  };
}
export function weeklyReportPdf(diary, range) {
  const report = buildWeeklyReport(diary, range);
  return { report, pdf: makeReportPdf(report) };
}
