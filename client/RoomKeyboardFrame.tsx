import React, { useCallback, useLayoutEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, View, type KeyboardEvent, type LayoutChangeEvent, type ViewProps } from 'react-native';

type Props = Pick<ViewProps, 'children' | 'style'> & {
  behavior?: 'padding' | 'height' | 'position';
};

function visibleImeTop(metrics?: KeyboardEvent['endCoordinates']): number | null {
  return metrics && Number.isFinite(metrics.height) && metrics.height > 0 && Number.isFinite(metrics.screenY)
    ? metrics.screenY : null;
}

// The edge-to-edge room starts at the window origin. Compare its outer layout
// bottom (never the padded inner body) to the visible IME's top, just as RN's
// padding behavior does. Unlike RN 0.83 on Android, *hide* is authoritative:
// its screenY is the visible-frame height, not a keyboard covering the room.
function AndroidImePadding({ style, children }: Pick<Props, 'style' | 'children'>) {
  const [bottom, setBottom] = useState(0);
  const [imeTop, setImeTop] = useState(() => visibleImeTop(Keyboard.metrics()));
  useLayoutEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', e => setImeTop(visibleImeTop(e.endCoordinates)));
    const hide = Keyboard.addListener('keyboardDidHide', () => setImeTop(null));
    setImeTop(visibleImeTop(Keyboard.metrics()));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    if (Number.isFinite(y) && Number.isFinite(height)) setBottom(y + height);
  }, []);
  const paddingBottom = imeTop === null ? 0 : Math.max(0, bottom - imeTop);
  return <View style={[style, { paddingBottom }]} onLayout={onLayout}>{children}</View>;
}

export default function RoomKeyboardFrame({ behavior, ...props }: Props) {
  return Platform.OS === 'android' && behavior === 'padding'
    ? <AndroidImePadding {...props} />
    : <KeyboardAvoidingView behavior={behavior} {...props} />;
}
