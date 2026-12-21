export type AiJobStatus = 'processing' | 'ready' | 'error';

export interface AiJobIdentity { foodName: string; description: string }
export interface AiJobMacroPreview {
  foodName: string;
  description?: string;
  serving?: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
  sugar?: number;
}

export interface AiJobSnapshot {
  id: string;
  key: string;
  title: string;
  detail?: string;
  statuses: string[];
  readyLabel: string;
  status: AiJobStatus;
  foreground: boolean;
  error?: string;
  identity?: AiJobIdentity;
  macroPreview?: AiJobMacroPreview;
  stayOnScreen?: boolean;
  ownerKey?: string;
  createdAt: number;
}

export function aiJobKey(
  kind: string,
  identity = '',
  context: readonly (string | null | undefined)[] = [],
): string {
  const clean = identity.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 180);
  const base = clean ? `${kind}:${clean}` : kind;
  // The same food text or photo can be aimed at a different diary
  // target, or read with a different hint. Those are different jobs:
  // reusing the first one would deliver its result to the old target
  // or ignore the new hint. Context rides after the sliced identity
  // so a long identity can never push it out of the key.
  const parts = context
    .map(part => part?.trim().replace(/\s+/g, ' '))
    .filter((part): part is string => Boolean(part));
  return parts.length ? `${base}|${parts.map(part => encodeURIComponent(part)).join('|')}` : base;
}

export function aiStatusAt(statuses: string[], elapsedMs: number): string {
  if (!statuses.length) return 'Hang tight. Loading the macros.';
  const index = Math.floor(Math.max(0, elapsedMs) / 2600) % statuses.length;
  return statuses[index] ?? statuses[0]!;
}

export function findDuplicateAiJob(
  jobs: AiJobSnapshot[],
  key: string,
  ownerKey?: string,
): AiJobSnapshot | undefined {
  // Dedupe is per owner. The same key under another account is a
  // different job and must never be reused or cancelled by this one.
  return jobs.find(job => job.key === key && job.ownerKey === ownerKey);
}

export function foregroundAiJob(
  jobs: AiJobSnapshot[],
  aiCoachChatOpen = false,
): AiJobSnapshot | undefined {
  if (aiCoachChatOpen) return undefined;
  return jobs.find(job => job.foreground);
}

export function backgroundAiJobs(
  jobs: AiJobSnapshot[],
  aiCoachChatOpen = false,
): AiJobSnapshot[] {
  if (aiCoachChatOpen) return [];
  return jobs.filter(job => !job.foreground);
}
