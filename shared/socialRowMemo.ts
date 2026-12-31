import { presenceSliceVisibleEqual, type TyperPresence } from './typingPresence';
import type { VoiceRecorderPresence } from './voiceRecordingPresence';

// Memo compare for Social room rows.
//
// The row index only sets the first mount stagger delay. Comparing it
// rerendered every visible glass row whenever the list reordered, for
// example when a new message moved one room to the top. The row
// captures its first index for the stagger and the compare ignores
// later index changes. Every other field still compares, so typing,
// recording, actions, busy state and theme changes rerender the row.

export interface SocialRowMemoProps {
  room: unknown;
  index: number;
  actionsOpen: boolean;
  typers: Readonly<Record<string, TyperPresence>> | undefined;
  recorders: Readonly<Record<string, VoiceRecorderPresence>> | undefined;
  me: string;
  colors: object;
  dm: object;
  busy: boolean;
  notificationBusy: boolean;
  renderRowRef: unknown;
  calendarKey?: string;
}

export function socialRowPropsEqual(
  prev: SocialRowMemoProps,
  next: SocialRowMemoProps,
): boolean {
  return prev.room === next.room
    && prev.actionsOpen === next.actionsOpen
    && presenceSliceVisibleEqual(prev.typers, next.typers)
    && presenceSliceVisibleEqual(prev.recorders, next.recorders)
    && prev.me === next.me
    && prev.colors === next.colors
    && prev.dm === next.dm
    && prev.busy === next.busy
    && prev.notificationBusy === next.notificationBusy
    && prev.renderRowRef === next.renderRowRef
    && prev.calendarKey === next.calendarKey;
}
