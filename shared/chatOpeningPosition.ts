export type OpeningPositionAction = 'wait' | 'reveal' | 'bottom' | 'unread' | 'loadUnread';
export type OpeningPositionSnapshot = {
  pending: boolean;
  listReady: boolean;
  loading: boolean;
  awaitingUnread: boolean;
  rows: number;
  anchorId: string | null;
  anchorIndex: number;
  targetVisible: boolean;
  latestVisible: boolean;
  viewport: number;
  content: number;
  offset: number;
  fallback: boolean;
};
export function openingPositionAction(s: OpeningPositionSnapshot): OpeningPositionAction {
  if (!s.pending || !s.listReady) return 'wait';
  if (!s.rows && !s.loading) return 'reveal';
  if (!s.rows || s.viewport <= 0 || s.content <= 0) return 'wait';
  if (s.awaitingUnread && !s.anchorId && !s.fallback) return 'wait';
  if (s.anchorId && s.anchorIndex >= 0 && s.targetVisible) return 'reveal';
  if (s.anchorId && !s.fallback) {
    if (s.anchorIndex < 0) return 'loadUnread';
    return 'unread';
  }
  // Short content needs no scroll event. Long/virtualized content must
  // report both the actual end offset and its latest row before it paints.
  if (s.content <= s.viewport + 1 && s.latestVisible) return 'reveal';
  if (s.latestVisible && s.content - s.viewport - s.offset <= 2) return 'reveal';
  return 'bottom';
}
