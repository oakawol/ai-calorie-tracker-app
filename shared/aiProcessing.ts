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
  createdAt: number;
}

export function aiJobKey(kind: string, identity = ''): string {
  const clean = identity.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 180);
  return clean ? `${kind}:${clean}` : kind;
}

export function aiStatusAt(statuses: string[], elapsedMs: number): string {
  if (!statuses.length) return 'Hang tight. Loading the macros.';
  const index = Math.floor(Math.max(0, elapsedMs) / 2600) % statuses.length;
  return statuses[index] ?? statuses[0]!;
}

export function findDuplicateAiJob(jobs: AiJobSnapshot[], key: string): AiJobSnapshot | undefined {
  return jobs.find(job => job.key === key);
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
