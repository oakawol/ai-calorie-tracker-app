const cleanWheelValue = (value: number) => Math.round(value * 1000000) / 1000000;

export function wheelValues(min: number, max: number, step = 1, preservedValue?: number): number[] {
  const values: number[] = [];
  for (let value = min; value <= max; value += step) values.push(Math.round(value * 100) / 100);
  if (preservedValue !== undefined && Number.isFinite(preservedValue)
    && preservedValue >= min && preservedValue <= max) {
    const preserved = cleanWheelValue(preservedValue);
    if (!values.some(value => Math.abs(value - preserved) < 0.000001)) {
      const insertAt = values.findIndex(value => value > preserved);
      values.splice(insertAt === -1 ? values.length : insertAt, 0, preserved);
    }
  }
  return values;
}

export function wheelValueIndex(values: readonly number[], value: number): number {
  if (!values.length) return 0;
  let bestIndex = 0;
  let bestDistance = Math.abs(values[0]! - value);
  for (let index = 1; index < values.length; index += 1) {
    const distance = Math.abs(values[index]! - value);
    if (distance < bestDistance) {
      bestIndex = index;
      bestDistance = distance;
    }
  }
  return bestIndex;
}

export function isOffWheelStep(value: number, min: number, max: number, step = 1): boolean {
  if (!Number.isFinite(value) || value < min || value > max || !(step > 0)) return false;
  const snapped = cleanWheelValue(min + Math.round((value - min) / step) * step);
  return Math.abs(value - snapped) >= 0.000001;
}
