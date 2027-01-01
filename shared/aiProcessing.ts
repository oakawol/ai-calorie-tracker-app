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
  // Inputs are already limited by the caller (e.g. a 2,000-character
  // transcript). A distinguishing correction near the end still matters.
  const clean = identity.trim().toLowerCase().replace(/\s+/g, ' ');
  const base = clean ? `${kind}:${clean.replace(/[%|]/g, char => char === '%' ? '%25' : '%7C')}` : kind;
  const parts = context.map(part => part?.trim().replace(/\s+/g, ' ') || null);
  // Trailing empty fields are optional, but an omitted middle field is
  // not the same as moving the next hint/snapshot into its place.
  while (parts.length && parts[parts.length - 1] === null) parts.pop();
  return parts.length ? `${base}|${JSON.stringify(parts)}` : base;
}

// Native JPEG headers/tails and lengths are not identities. A captured
// selection stays stable for duplicate taps; a deliberate retake gets
// a different key without hashing or retaining megabytes of image data.
const scanPhotoIds = new WeakMap<object, number>();
let nextScanPhotoId = 0;
export function scanPhotoJobId(selection: object): number {
  const existing = scanPhotoIds.get(selection);
  if (existing !== undefined) return existing;
  const id = ++nextScanPhotoId;
  scanPhotoIds.set(selection, id);
  return id;
}

export const AI_STATUS_INTERVAL_MS = 2600;

export function aiStatusAt(statuses: string[], elapsedMs: number): string {
  if (!statuses.length) return 'Hang tight. Loading the macros.';
  const index = Math.floor(Math.max(0, elapsedMs) / AI_STATUS_INTERVAL_MS) % statuses.length;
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
