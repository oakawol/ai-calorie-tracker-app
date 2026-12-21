export const WALLPAPER_CONTRAST = {
  scrimColors: ['rgba(0,0,0,0.58)', 'rgba(0,0,0,0.28)', 'rgba(0,0,0,0)'] as const,
  scrimLocations: [0, 0.55, 1] as const,
  scrimHeight: 190,
  pillBackground: 'rgba(0,0,0,0.62)',
  pillText: '#FFFFFF',
  headerText: '#FFFFFF',
  headerCircle: 'rgba(0,0,0,0.45)',
  textShadowColor: 'rgba(0,0,0,0.65)',
  textShadowOffset: { width: 0, height: 2 },
  textShadowRadius: 10,
} as const;

export const REPLY_CARD_HEIGHT = 84;

export interface ReplyCardMessage {
  kind: string;
  text: string;
  senderName: string;
  fileName?: string;
  bytes?: number;
  durationMs?: number;
  deleted?: boolean;
  linkPreview?: { host: string; title?: string } | null;
  steps?: { steps: number; goal: number; distanceKm: number | null } | null;
}

export interface ReplyCardSummary {
  label: string;
  sender: string;
  text: string;
  emojiOnly: boolean;
  showThumbnail: boolean;
}

function durationLabel(ms: number | undefined): string {
  const total = Math.max(0, Math.round((ms ?? 0) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function sizeLabel(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function isEmojiOnly(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 24) return false;
  return /^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D\s]+$/u.test(trimmed);
}

export function replyCardSummary(message: ReplyCardMessage, editing = false): ReplyCardSummary {
  const base = {
    label: editing ? 'Edit message' : 'Replying to',
    sender: message.senderName,
    emojiOnly: false,
    showThumbnail: false,
  };
  if (message.deleted) return { ...base, text: 'Message deleted' };
  switch (message.kind) {
    case 'image':
      return { ...base, text: message.text.trim() || 'Photo', showThumbnail: true };
    case 'video': {
      const parts = [message.text.trim() || 'Video', durationLabel(message.durationMs)].filter(Boolean);
      return { ...base, text: parts.join(' · '), showThumbnail: true };
    }
    case 'voice':
      return { ...base, text: `Voice note · ${durationLabel(message.durationMs)}` };
    case 'document': {
      const parts = [message.fileName || 'Document', sizeLabel(message.bytes)].filter(Boolean);
      return { ...base, text: parts.join(' · ') };
    }
    case 'steps': {
      if (message.steps) {
        const { steps, goal, distanceKm } = message.steps;
        const left = Math.max(0, goal - steps);
        const distance = distanceKm !== null && Number.isFinite(distanceKm) ? ` · estimated ${distanceKm.toFixed(2)} km` : ' · estimated distance unknown';
        return {
          ...base,
          text: `${steps.toLocaleString('en-IN')} of ${goal.toLocaleString('en-IN')} steps · ${left.toLocaleString('en-IN')} left${distance}`,
        };
      }
      return { ...base, text: message.text.trim() || 'Steps today' };
    }
    default: {
      if (message.linkPreview?.host) {
        const title = message.linkPreview.title?.trim();
        return { ...base, text: title ? `${message.linkPreview.host} · ${title}` : message.linkPreview.host };
      }
      return { ...base, text: message.text, emojiOnly: isEmojiOnly(message.text) };
    }
  }
}
