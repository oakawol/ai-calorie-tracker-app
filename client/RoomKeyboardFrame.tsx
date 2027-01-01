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
  const topRef = useRef<number | null>(null);
  const measureTicket = useRef(0);
  const [paddingBottom, setPaddingBottom] = useState(0);
  const measureBottom = useCallback(() => {
    const top = topRef.current;
    if (top === null) return;
    const ticket = measureTicket.current + 1;
    measureTicket.current = ticket;
    viewRef.current?.measureInWindow((_x, y, _w, h) => {
      if (ticket !== measureTicket.current || !Number.isFinite(y) || !Number.isFinite(h)) return;
      setPaddingBottom(Math.max(0, y + h - top));
    });
  }, []);
  useLayoutEffect(() => {
    const updateIme = (top: number | null) => {
      topRef.current = top;
      if (top !== null) measureBottom();
      else {
        ++measureTicket.current;
        setPaddingBottom(0);
      }
    };
    const show = Keyboard.addListener('keyboardDidShow', e => updateIme(visibleImeTop(e.endCoordinates)));
    const hide = Keyboard.addListener('keyboardDidHide', () => updateIme(null));
    updateIme(visibleImeTop(Keyboard.metrics()));
    return () => {
      topRef.current = null;
      ++measureTicket.current;
      show.remove();
      hide.remove();
    };
  }, [measureBottom]);
  return <View ref={viewRef} style={[style, { paddingBottom }]} onLayout={measureBottom}>{children}</View>;
}

export default function RoomKeyboardFrame({ behavior, ...props }: Props) {
  return Platform.OS === 'android' && behavior === 'padding'
    ? <AndroidImePadding {...props} />
    : <KeyboardAvoidingView behavior={behavior} {...props} />;
}
