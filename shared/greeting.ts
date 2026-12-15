const NIGHT_LINES = [
  'Drink some water and head to bed 🌙',
  'Even the moon is tired. Time to sleep 🐣',
  "Tomorrow's energy starts with tonight's sleep ✨",
  'Put your phone aside and dream of protein 💪',
  'Only the stars should be awake at this hour ⭐',
];

export function homeGreeting(hour: number, firstName: string, daySeed = 0): string {
  const name = firstName.trim();
  if (hour >= 0 && hour < 5) return name ? `Still awake, ${name}?` : 'Still awake?';
  const base = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : hour < 22 ? 'Good evening' : 'Good night';
  return name ? `${base}, ${name}` : base;
}

export function nightLine(hour: number, daySeed = 0): string | null {
  if (hour < 0 || hour >= 5) return null;
  const index = Math.abs(daySeed + hour) % NIGHT_LINES.length;
  return NIGHT_LINES[index] ?? NIGHT_LINES[0]!;
}
