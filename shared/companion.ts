import { firstNameFrom } from './name';

export type CompanionFocus = 'none' | 'target' | 'pace' | 'name' | 'age' | 'height' | 'weight' | 'bodyFat';

export function companionLine(step: number, focus: CompanionFocus, name: string, rate: number, goal: string): string {
  const firstName = firstNameFrom(name);
  if (focus === 'name' && firstName.length >= 2) return `Cool name, ${firstName}! 🌻`;
  if (focus === 'name') return 'Type your name, I am listening.';
  if (focus === 'target') return 'Pick a target that feels kind.';
  if (focus === 'pace') return rate >= 0.75 ? 'Whoa, that pace is very hard.' : 'Steady steps beat giant leaps.';
  if (focus === 'age') return 'Just for your energy estimate.';
  if (focus === 'height') return 'Centimetres, nice and simple.';
  if (focus === 'weight') return 'No judgement here, only planning.';
  if (focus === 'bodyFat') return 'Optional. Skip it if unsure.';
  return [
    'Pick your cozy quest. No rush!',
    goal === 'maintain' ? 'Stay in your rhythm.' : 'Choose a pace you can enjoy.',
    firstName.length >= 2 ? `Nice to meet you, ${firstName}.` : 'Tell me a little about you.',
    'How much shall we wander daily?',
    'Optional. Skip anytime.',
    'Ta da! Your cozy plan is ready!',
  ][step] ?? 'I am right here with you.';
}

