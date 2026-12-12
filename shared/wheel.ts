export function wheelValues(min: number, max: number, step = 1): number[] {
  const values: number[] = [];
  for (let value = min; value <= max; value += step) values.push(Math.round(value * 100) / 100);
  return values;
}
