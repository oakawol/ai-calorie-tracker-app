export type WeightEntry = { date: string; weight: number };

export const WEIGHT_CHART = {
  width: 360,
  height: 188,
  left: 46,
  right: 348,
  top: 24,
  bottom: 154,
} as const;

const dayNumber = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year!, month! - 1, day!) / 86400000;
};

export function buildWeightChart(entries: WeightEntry[], targetWeight: number) {
  const data = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  const values = [...data.map((item) => item.weight), targetWeight].filter(Number.isFinite);
  const rawMin = values.length ? Math.min(...values) : targetWeight - 1;
  const rawMax = values.length ? Math.max(...values) : targetWeight + 1;
  const span = rawMax - rawMin;
  const padding = Math.max(0.5, span * 0.16);
  const min = Math.floor((rawMin - padding) * 2) / 2;
  const max = Math.ceil((rawMax + padding) * 2) / 2;
  const yFor = (value: number) => WEIGHT_CHART.bottom - ((value - min) / Math.max(0.5, max - min)) * (WEIGHT_CHART.bottom - WEIGHT_CHART.top);
  const firstDay = data.length ? dayNumber(data[0]!.date) : 0;
  const lastDay = data.length ? dayNumber(data.at(-1)!.date) : 0;
  const points = data.map((item, index) => {
    const ratio = data.length === 1
      ? 0.5
      : lastDay > firstDay
        ? (dayNumber(item.date) - firstDay) / (lastDay - firstDay)
        : index / (data.length - 1);
    return {
      ...item,
      x: WEIGHT_CHART.left + ratio * (WEIGHT_CHART.right - WEIGHT_CHART.left),
      y: yFor(item.weight),
    };
  });
  const line = points.map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
  const area = points.length > 1
    ? `${line} L${points.at(-1)!.x.toFixed(1)},${WEIGHT_CHART.bottom} L${points[0]!.x.toFixed(1)},${WEIGHT_CHART.bottom} Z`
    : '';
  const ticks = [max, (min + max) / 2, min].map((value) => ({ value, y: yFor(value) }));
  const latest = data.at(-1)?.weight;
  const first = data[0]?.weight;

  return {
    data,
    min,
    max,
    ticks,
    points,
    line,
    area,
    targetY: yFor(targetWeight),
    change: latest !== undefined && first !== undefined && data.length > 1 ? latest - first : null,
    remaining: latest === undefined ? null : Math.abs(latest - targetWeight),
  };
}
