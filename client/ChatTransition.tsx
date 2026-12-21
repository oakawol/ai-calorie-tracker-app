import React, { useLayoutEffect, useRef } from 'react';
import { View } from 'react-native';

// The chat itself is deliberately not animated. Only the app header and
// bottom navbar in the tab layout move, and only while entering chat.
// Leaving chat is instant. Back never waits for a reverse animation.
export default function ChatTransition({ leaving, onExited, children }: { leaving: boolean; onExited?: () => void; children: React.ReactNode }) {
  const exitedRef = useRef(false);
  useLayoutEffect(() => {
    if (!leaving || exitedRef.current) return;
    exitedRef.current = true;
    onExited?.();
  }, [leaving, onExited]);
  return <View style={{ flex: 1 }}>{children}</View>;
}
