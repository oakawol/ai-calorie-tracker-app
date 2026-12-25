
export type CompanionTimeState = 'waking' | 'awake' | 'sleepy';

export interface CompanionContext {
  remainingCalories: number;
  remainingProtein: number;
  streak: number;
  mealsCount: number;
}

export function getCompanionTimeState(hour = new Date().getHours()): {
  state: CompanionTimeState;
  greeting: string;
} {
  if (hour >= 5 && hour < 11) {
    return { state: 'waking', greeting: 'Good morning! Stretching and waking up with you 🌱' };
  }
  if (hour >= 21 || hour < 5) {
    return { state: 'sleepy', greeting: 'Getting sleepy 💤 Don’t forget to wrap up your diary!' };
  }
  return { state: 'awake', greeting: 'Wide awake and cheering you on today ✨' };
}

function buildOfflineReply(question: string, ctx: CompanionContext): string {
  const q = question.toLowerCase();

  if (q.includes('over') || q.includes('ate too much') || q.includes('guilt')) {
    return `Hey, take a deep breath 💛 One higher-calorie day never ruins your ${ctx.streak}-day journey. Tomorrow is a fresh page. Hydrate well and enjoy a protein-rich breakfast!`;
  }

  if (q.includes('protein')) {
    const need = Math.max(0, Math.round(ctx.remainingProtein));
    return `You have ${need}g protein left today! Cozy Indian picks: Paneer Bhurji (~18g), 1 bowl Sprouted Moong Chaat (~14g), Roasted Chana + Curd (~16g), or 2 boiled eggs (~12g).`;
  }

  if (q.includes('cheer') || q.includes('motivat') || q.includes('tired')) {
    return `You’ve logged ${ctx.mealsCount} meal${ctx.mealsCount === 1 ? '' : 's'} today and built a ${ctx.streak}-day streak! Every small mindful bite adds up. I’m proud of you 🌱✨`;
  }

  const calLeft = Math.round(ctx.remainingCalories);
  if (calLeft > 0) {
    return `You have ${calLeft} kcal and ${Math.max(0, Math.round(ctx.remainingProtein))}g protein remaining today. Want a light snack like Roasted Makhana or Masala Chaas?`;
  }

  return `You’ve hit your calorie target for today! Sip some water, rest easy, and keep that ${ctx.streak}-day streak glowing 🌙`;
}

export async function askCompanion(question: string, ctx: CompanionContext): Promise<string> {
  const trimmed = question.trim();
  if (!trimmed) return buildOfflineReply('', ctx);

  try {
    const { getScannerCredentials } = await import('../lib/scannerSettings');
    const { mode, apiKey } = await getScannerCredentials();
    if (mode === 'byok' && apiKey) {
      const prompt = [
        'You are a cozy, cute Stardew Valley-style nutrition companion inside the Oakawol Calorie Tracker app.',
        `Context: remainingCalories=${Math.round(ctx.remainingCalories)}, remainingProtein=${Math.round(ctx.remainingProtein)}g, streak=${ctx.streak}d, mealsLogged=${ctx.mealsCount}.`,
        'Reply in 2-3 warm, encouraging sentences with practical Indian or whole-food tips if asked.',
        `User: ${trimmed}`,
      ].join('\n');

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const res = await fetch(
          'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
          {
            method: 'POST',
            signal: controller.signal,
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { maxOutputTokens: 256 },
            }),
          }
        );
        if (res.ok) {
          const data = (await res.json()) as {
            candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
          };
          const parts = data.candidates?.[0]?.content?.parts;
          const text = Array.isArray(parts)
            ? parts
                .filter(part => part && part.thought !== true && typeof part.text === 'string')
                .map(part => part.text as string)
                .join('')
                .trim()
            : '';
          if (text) return text;
        }
      } finally {
        clearTimeout(timer);
      }
    }
  } catch {
    // Fall back cleanly to offline smart companion
  }

  return buildOfflineReply(trimmed, ctx);
}
