import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, View, type KeyboardEvent, type ViewProps } from 'react-native';

type Props = Pick<ViewProps, 'children' | 'style'> & {
  behavior?: 'padding' | 'height' | 'position';
};

function visibleImeTop(metrics?: KeyboardEvent['endCoordinates']): number | null {
  return metrics && Number.isFinite(metrics.height) && metrics.height > 0 && Number.isFinite(metrics.screenY)
    ? metrics.screenY : null;
}

// Compare the outer frame's window-space bottom (never the padded inner body
// or parent-relative layout y) to the visible IME's top so headers, banners,
// or split-screen offsets never under-pad Android IME. Unlike RN 0.83 on
// Android, *hide* is authoritative: its screenY is the visible-frame height,
// not a keyboard covering the room.
function AndroidImePadding({ style, children }: Pick<Props, 'style' | 'children'>) {
  const viewRef = useRef<View>(null);
  const [bottom, setBottom] = useState(0);
  const [imeTop, setImeTop] = useState(() => visibleImeTop(Keyboard.metrics()));
  const measureBottom = useCallback(() => {
    viewRef.current?.measureInWindow((_x, y, _w, h) => {
      if (Number.isFinite(y) && Number.isFinite(h)) setBottom(y + h);
    });
  }, []);
  useLayoutEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', e => {
      setImeTop(visibleImeTop(e.endCoordinates));
      measureBottom();
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setImeTop(null));
    setImeTop(visibleImeTop(Keyboard.metrics()));
    measureBottom();
    return () => { show.remove(); hide.remove(); };
  }, [measureBottom]);
  const paddingBottom = imeTop === null ? 0 : Math.max(0, bottom - imeTop);
  return <View ref={viewRef} style={[style, { paddingBottom }]} onLayout={measureBottom}>{children}</View>;
}

export default function RoomKeyboardFrame({ behavior, ...props }: Props) {
  return Platform.OS === 'android' && behavior === 'padding'
    ? <AndroidImePadding {...props} />
    : <KeyboardAvoidingView behavior={behavior} {...props} />;
}
