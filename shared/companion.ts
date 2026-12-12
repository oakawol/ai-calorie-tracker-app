import { firstNameFrom } from './name';
import { pickCompanionLine } from './companionLines';

export type CompanionFocus = 'none' | 'target' | 'pace' | 'name' | 'age' | 'height' | 'weight' | 'bodyFat';

export function companionLine(step: number, focus: CompanionFocus, name: string, rate: number, goal: string, seen: readonly string[] = [], random: () => number = Math.random): string {
  const firstName = firstNameFrom(name);
  if (focus === 'name' && firstName.length >= 2) return `Cool name, ${firstName}! 🌻`;
  if (focus === 'name') return 'Type your name, I am listening.';
  if (focus === 'target') return 'Pick a target that feels kind.';
  if (focus === 'pace') return rate >= 0.75 ? 'Whoa, that pace is very hard.' : 'Steady steps beat giant leaps.';
  if (focus === 'age') return 'Just for your energy estimate.';
  if (focus === 'height') return 'Centimetres, nice and simple.';
  if (focus === 'weight') return 'No judgement here, only planning.';
  if (focus === 'bodyFat') return 'Optional. Skip it if unsure.';
  if (step === 2 && firstName.length >= 2) return `Nice to meet you, ${firstName}.`;
  return pickCompanionLine('onboarding', seen, random).line;
}

