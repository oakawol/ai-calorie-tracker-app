import React, { useId } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

export default React.memo(function AmbientGlowBackdrop({
  topLeftColor,
  midRightColor,
  bottomLeftColor,
  isOled = true,
}: {
  topLeftColor: string;
  midRightColor: string;
  bottomLeftColor: string;
  isOled?: boolean;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const peak = Platform.OS === 'android' ? (isOled ? 0.13 : 0.07) : (isOled ? 0.24 : 0.13);
  const mid = Platform.OS === 'android' ? (isOled ? 0.04 : 0.02) : (isOled ? 0.08 : 0.04);

  return (
    <View pointerEvents="none" renderToHardwareTextureAndroid style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id={`${uid}-tl`} cx="12%" cy="10%" r="48%" fx="12%" fy="10%">
            <Stop offset="0%" stopColor={topLeftColor} stopOpacity={peak} />
            <Stop offset="52%" stopColor={topLeftColor} stopOpacity={mid} />
            <Stop offset="100%" stopColor={topLeftColor} stopOpacity={0} />
          </RadialGradient>
          {Platform.OS !== 'android' && <RadialGradient id={`${uid}-mr`} cx="92%" cy="44%" r="46%" fx="92%" fy="44%">
            <Stop offset="0%" stopColor={midRightColor} stopOpacity={peak * 0.85} />
            <Stop offset="52%" stopColor={midRightColor} stopOpacity={mid * 0.85} />
            <Stop offset="100%" stopColor={midRightColor} stopOpacity={0} />
          </RadialGradient>}
          {Platform.OS !== 'android' && <RadialGradient id={`${uid}-bl`} cx="14%" cy="84%" r="44%" fx="14%" fy="84%">
            <Stop offset="0%" stopColor={bottomLeftColor} stopOpacity={peak * 0.78} />
            <Stop offset="52%" stopColor={bottomLeftColor} stopOpacity={mid * 0.78} />
            <Stop offset="100%" stopColor={bottomLeftColor} stopOpacity={0} />
          </RadialGradient>}
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${uid}-tl)`} />
        {Platform.OS !== 'android' && <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${uid}-mr)`} />}
        {Platform.OS !== 'android' && <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${uid}-bl)`} />}
      </Svg>
    </View>
  );
});
