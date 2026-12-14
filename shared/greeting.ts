const NIGHT_LINES = [
  'Raat ke dost, paani piyo aur so jao 🌙',
  'Chand bhi thak gaya hai, ab so jao 🐣',
  'Kal ki energy aaj ki neend se aayegi ✨',
  'Phone side me rakho, sapne protein se bharo 💪',
  'Itni raat ko sirf taare jaagte hain ⭐',
];

export function homeGreeting(hour: number, firstName: string, daySeed = 0): string {
  const name = firstName.trim();
  if (hour >= 0 && hour < 5) return name ? `Abhi tak soye nahi, ${name}?` : 'Abhi tak soye nahi?';
  const base = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : hour < 22 ? 'Good evening' : 'Good night';
  return name ? `${base}, ${name}` : base;
}

export function nightLine(hour: number, daySeed = 0): string | null {
  if (hour < 0 || hour >= 5) return null;
  const index = Math.abs(daySeed + hour) % NIGHT_LINES.length;
  return NIGHT_LINES[index] ?? NIGHT_LINES[0]!;
}
