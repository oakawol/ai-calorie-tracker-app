import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, View } from 'react-native';

// The chat itself is deliberately not animated. Only the app header and
// bottom navbar in the tab layout move. This wrapper only waits for that
// chrome animation to reverse before the chat screen is removed.
export default function ChatTransition({ leaving, onExited, children }: { leaving: boolean; onExited?: () => void; children: React.ReactNode }) {
  const exitedRef = useRef(false);
  useEffect(() => {
    if (!leaving || exitedRef.current) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (!alive || exitedRef.current) return;
      exitedRef.current = true;
      onExited?.();
    };
    AccessibilityInfo.isReduceMotionEnabled()
      .then(reduced => { if (alive) timer = setTimeout(finish, reduced ? 140 : 1000); })
      .catch(() => { if (alive) timer = setTimeout(finish, 1000); });
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [leaving, onExited]);
  return <View style={{ flex: 1 }}>{children}</View>;
}
