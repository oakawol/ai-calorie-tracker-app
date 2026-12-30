export type WeightEntry = { date: string; weight: number };

export const WEIGHT_CHART = {
  width: 360,
  height: 188,
  left: 46,
  right: 348,
  top: 24,
  bottom: 154,
} as const;

// Validate and convert the date once, not during sort comparisons and
// again while plotting every point. Numeric calendar days preserve the
// ordering of valid YYYY-MM-DD strings, including stable equal-day rows.
function validDayNumber(date: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const time = Date.UTC(year, month - 1, day);
  const parsed = new Date(time);
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day
    ? time / 86400000 : null;
}

export function buildWeightChart(entries: WeightEntry[], targetWeight: number) {
  const ordered: { item: WeightEntry; day: number; weight: number }[] = [];
  let rawMin = Infinity;
  let rawMax = -Infinity;
  for (const item of entries) {
    const weight = item.weight;
    if (!Number.isFinite(weight) || weight <= 0) continue;
    const day = validDayNumber(item.date);
    if (day === null) continue;
    ordered.push({ item, day, weight });
    rawMin = Math.min(rawMin, weight);
    rawMax = Math.max(rawMax, weight);
  }
  ordered.sort((a, b) => a.day - b.day);
  const data = ordered.map(entry => entry.item);
  const safeTarget = Number.isFinite(targetWeight) && targetWeight > 0 ? targetWeight : (ordered.at(-1)?.weight ?? 0);
  if (safeTarget > 0) {
    rawMin = Math.min(rawMin, safeTarget);
    rawMax = Math.max(rawMax, safeTarget);
  }
  // Avoid spreading an unbounded restored history into Math.min/max.
  if (rawMin === Infinity) rawMin = 0;
  if (rawMax === -Infinity) rawMax = 1;
  const span = rawMax - rawMin;
  const padding = Math.max(0.5, span * 0.16);
  const min = Math.floor((rawMin - padding) * 2) / 2;
  const max = Math.ceil((rawMax + padding) * 2) / 2;
  const yFor = (value: number) => WEIGHT_CHART.bottom - ((value - min) / Math.max(0.5, max - min)) * (WEIGHT_CHART.bottom - WEIGHT_CHART.top);
  const firstDay = ordered[0]?.day ?? 0;
  const lastDay = ordered.at(-1)?.day ?? 0;
  const points = ordered.map(({ item, day, weight }, index) => {
    const ratio = data.length === 1
      ? 0.5
      : lastDay > firstDay
        ? (day - firstDay) / (lastDay - firstDay)
        : index / (data.length - 1);
    return {
      ...item,
      x: WEIGHT_CHART.left + ratio * (WEIGHT_CHART.right - WEIGHT_CHART.left),
      y: yFor(weight),
    };
  });
  const line = points.map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
  const area = points.length > 1
    ? `${line} L${points.at(-1)!.x.toFixed(1)},${WEIGHT_CHART.bottom} L${points[0]!.x.toFixed(1)},${WEIGHT_CHART.bottom} Z`
    : '';
  const ticks = [max, (min + max) / 2, min].map((value) => ({ value, y: yFor(value) }));
  const latest = ordered.at(-1)?.weight;
  const first = ordered[0]?.weight;

  return {
    data,
    min,
    max,
    ticks,
    points,
    line,
    area,
    targetY: yFor(safeTarget),
    change: latest !== undefined && first !== undefined && data.length > 1 ? latest - first : null,
    remaining: latest === undefined || safeTarget <= 0 ? null : Math.abs(latest - safeTarget),
  };
}
