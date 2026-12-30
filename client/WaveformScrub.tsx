import React, { useMemo, useRef } from 'react';
import { PanResponder, useColorScheme, View } from 'react-native';
import { dmChatTheme } from '../shared/chatContrast';

export default React.memo(function WaveformScrub({ bars, progress, own, onSeek }: {
  bars: number[];
  progress: number;
  own: boolean;
  onSeek: (fraction: number) => void;
}) {
  const dm = dmChatTheme(useColorScheme());
  const onSeekRef = useRef(onSeek);
  onSeekRef.current = onSeek;
  const widthRef = useRef(1);
  const clamped = Math.min(1, Math.max(0, progress));
  const playedCount = Math.min(bars.length, Math.max(0, Math.round(clamped * bars.length)));
  // Static real waveform geometry, independent of playback position.
  // Only the played color changes while listening. No animation nodes,
  // loops, AppState listeners or per-bar transforms, even at rest.
  const geometry = useMemo(() => bars.map(rawLevel => {
    const level = Math.min(1, Math.max(0, Number.isFinite(rawLevel) ? rawLevel : 0));
    return 4 + Math.round(level * 21);
  }), [bars]);

  const pan = useMemo(() => {
    const seekFromX = (x: number) => onSeekRef.current(Math.min(1, Math.max(0, x / Math.max(1, widthRef.current))));
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: event => seekFromX(event.nativeEvent.locationX),
      onPanResponderMove: event => seekFromX(event.nativeEvent.locationX),
    });
  }, []);

  return (
    <View
      accessibilityLabel="Seek voice note"
      accessibilityRole="adjustable"
      accessibilityActions={[{ name: 'increment', label: 'Seek forward' }, { name: 'decrement', label: 'Seek back' }]}
      onAccessibilityAction={event => {
        const step = event.nativeEvent.actionName === 'increment' ? 0.1 : -0.1;
        onSeekRef.current(Math.min(1, Math.max(0, clamped + step)));
      }}
      onLayout={event => { widthRef.current = event.nativeEvent.layout.width; }}
      {...pan.panHandlers}
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 2, flex: 1, minWidth: 0, height: 30, overflow: 'hidden' }}
    >
      {geometry.map((height, i) => {
        const played = i < playedCount;
        return (
          <View
            key={i}
            pointerEvents="none"
            style={{
              // Bars share the real row width. A fixed bar width clipped
              // the tail in narrow bubbles and left wide previews short,
              // so the seek fraction never matched the bars on screen.
              flexGrow: 1,
              flexShrink: 1,
              flexBasis: 0,
              minWidth: 1,
              maxWidth: 3,
              height,
              borderRadius: 2,
              backgroundColor: played ? (own ? '#FFFFFF' : dm.accent) : own ? 'rgba(255,255,255,0.55)' : dm.muted,
            }}
          />
        );
      })}
    </View>
  );
});
