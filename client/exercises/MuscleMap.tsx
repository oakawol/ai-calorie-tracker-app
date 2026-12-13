import React from 'react';
import Svg, { Circle, Ellipse, Path, Rect, Text as SvgText } from 'react-native-svg';
import type { MuscleGroup } from '../../shared/workouts';
import { C } from '../ui';
import { ZONE_GROUP, type MuscleZone } from './types';

/**
 * Detailed front and back muscle map. Each anatomical region is its own
 * shape (pecs, lats, delts, biceps, triceps, abs, obliques, glutes,
 * quads, hamstrings, calves) so an exercise can light up exactly the
 * muscles it trains. Also drives the analytics coverage map.
 */
export default function DetailedMuscleMap({
  zones = [],
  secondaryZones = [],
  coverage,
  height = 210,
}: {
  zones?: MuscleZone[];
  secondaryZones?: MuscleZone[];
  coverage?: Record<MuscleGroup, number>;
  height?: number;
}) {
  const fillFor = (zone: MuscleZone): { fill: string; opacity: number } => {
    if (zones.includes(zone)) return { fill: '#FF453A', opacity: 0.95 };
    if (secondaryZones.includes(zone)) return { fill: '#FF9F0A', opacity: 0.75 };
    if (coverage) {
      const value = coverage[ZONE_GROUP[zone]];
      if (value >= 70) return { fill: C.green, opacity: 0.35 + (value / 100) * 0.6 };
      if (value >= 40) return { fill: C.yellow, opacity: 0.3 + (value / 100) * 0.55 };
      if (value > 0) return { fill: C.coral, opacity: 0.3 + (value / 100) * 0.5 };
      return { fill: C.muted, opacity: 0.13 };
    }
    return { fill: C.muted, opacity: 0.16 };
  };

  const region = (zone: MuscleZone, d: string, key: string) => {
    const { fill, opacity } = fillFor(zone);
    return <Path key={key} d={d} fill={fill} opacity={opacity} stroke={C.line} strokeWidth={0.7} />;
  };
  const blob = (zone: MuscleZone, cx: number, cy: number, rx: number, ry: number, key: string, rotate = 0) => {
    const { fill, opacity } = fillFor(zone);
    return (
      <Ellipse key={key} cx={cx} cy={cy} rx={rx} ry={ry} fill={fill} opacity={opacity}
        stroke={C.line} strokeWidth={0.7} transform={`rotate(${rotate} ${cx} ${cy})`} />
    );
  };

  const figure = (side: 'front' | 'back', ox: number) => (
    <React.Fragment key={side}>
      {/* base silhouette: head, torso, arms, legs */}
      <Circle cx={ox + 50} cy={18} r={11} fill={C.cardInner} stroke={C.line} strokeWidth={1.4} />
      <Path
        d={`M${ox + 44} 28 L${ox + 56} 28 L${ox + 74} 40 Q${ox + 80} 46 ${ox + 76} 58 L${ox + 68} 104 Q${ox + 66} 116 ${ox + 60} 118 L${ox + 62} 158 L${ox + 60} 204 Q${ox + 59} 212 ${ox + 53} 211 Q${ox + 48} 210 ${ox + 48} 202 L${ox + 50} 160 L${ox + 52} 202 Q${ox + 52} 210 ${ox + 47} 211 Q${ox + 41} 212 ${ox + 40} 204 L${ox + 38} 158 L${ox + 40} 118 Q${ox + 34} 116 ${ox + 32} 104 L${ox + 24} 58 Q${ox + 20} 46 ${ox + 26} 40 Z`}
        fill={C.cardInner} stroke={C.line} strokeWidth={1.4}
      />
      {/* arms hanging at sides */}
      <Path d={`M${ox + 27} 42 Q${ox + 16} 52 ${ox + 17} 78 L${ox + 20} 112 Q${ox + 21} 119 ${ox + 26} 118 Q${ox + 30} 117 ${ox + 30} 110 L${ox + 31} 66 Z`} fill={C.cardInner} stroke={C.line} strokeWidth={1.2} />
      <Path d={`M${ox + 73} 42 Q${ox + 84} 52 ${ox + 83} 78 L${ox + 80} 112 Q${ox + 79} 119 ${ox + 74} 118 Q${ox + 70} 117 ${ox + 70} 110 L${ox + 69} 66 Z`} fill={C.cardInner} stroke={C.line} strokeWidth={1.2} />
      {/* shorts */}
      <Path d={`M${ox + 36} 112 L${ox + 64} 112 L${ox + 63} 134 L${ox + 52} 134 L${ox + 50} 124 L${ox + 48} 134 L${ox + 37} 134 Z`} fill={C.line} opacity={0.55} />

      {blob('shoulders', ox + 28, 50, 8, 10, `${side}-delt-l`, 18)}
      {blob('shoulders', ox + 72, 50, 8, 10, `${side}-delt-r`, -18)}
      {blob('forearms', ox + 23, 100, 5, 13, `${side}-fore-l`, 6)}
      {blob('forearms', ox + 77, 100, 5, 13, `${side}-fore-r`, -6)}
      {blob('calves', ox + 44, 186, 6.5, side === 'back' ? 17 : 13, `${side}-calf-l`)}
      {blob('calves', ox + 56, 186, 6.5, side === 'back' ? 17 : 13, `${side}-calf-r`)}

      {side === 'front' ? (
        <>
          {region('traps', `M${ox + 40} 32 L${ox + 50} 40 L${ox + 60} 32 L${ox + 56} 30 L${ox + 50} 35 L${ox + 44} 30 Z`, 'traps-f')}
          {region('chest', `M${ox + 49} 46 Q${ox + 36} 44 ${ox + 33} 54 Q${ox + 34} 66 ${ox + 49} 67 Z`, 'pec-l')}
          {region('chest', `M${ox + 51} 46 Q${ox + 64} 44 ${ox + 67} 54 Q${ox + 66} 66 ${ox + 51} 67 Z`, 'pec-r')}
          {blob('biceps', ox + 24, 74, 6, 12, 'bi-l', 8)}
          {blob('biceps', ox + 76, 74, 6, 12, 'bi-r', -8)}
          {region('obliques', `M${ox + 34} 72 L${ox + 40} 72 L${ox + 41} 108 L${ox + 36} 110 Z`, 'obl-l')}
          {region('obliques', `M${ox + 66} 72 L${ox + 60} 72 L${ox + 59} 108 L${ox + 64} 110 Z`, 'obl-r')}
          {[0, 1, 2].map((row) => (
            <React.Fragment key={`abs-${row}`}>
              {(() => { const f = fillFor('abs'); return <Rect x={ox + 42} y={72 + row * 13} width={7} height={10} rx={3} fill={f.fill} opacity={f.opacity} stroke={C.line} strokeWidth={0.6} />; })()}
              {(() => { const f = fillFor('abs'); return <Rect x={ox + 51} y={72 + row * 13} width={7} height={10} rx={3} fill={f.fill} opacity={f.opacity} stroke={C.line} strokeWidth={0.6} />; })()}
            </React.Fragment>
          ))}
          {blob('quads', ox + 44, 148, 8, 20, 'quad-l', 4)}
          {blob('quads', ox + 56, 148, 8, 20, 'quad-r', -4)}
        </>
      ) : (
        <>
          {region('traps', `M${ox + 50} 30 L${ox + 66} 44 L${ox + 58} 66 L${ox + 50} 58 L${ox + 42} 66 L${ox + 34} 44 Z`, 'traps-b')}
          {region('back', `M${ox + 49} 62 Q${ox + 34} 66 ${ox + 36} 92 Q${ox + 38} 108 ${ox + 49} 110 Z`, 'lat-l')}
          {region('back', `M${ox + 51} 62 Q${ox + 66} 66 ${ox + 64} 92 Q${ox + 62} 108 ${ox + 51} 110 Z`, 'lat-r')}
          {blob('triceps', ox + 24, 74, 6, 12, 'tri-l', 8)}
          {blob('triceps', ox + 76, 74, 6, 12, 'tri-r', -8)}
          {blob('glutes', ox + 43, 122, 8, 10, 'glute-l')}
          {blob('glutes', ox + 57, 122, 8, 10, 'glute-r')}
          {blob('hamstrings', ox + 44, 150, 8, 19, 'ham-l', 4)}
          {blob('hamstrings', ox + 56, 150, 8, 19, 'ham-r', -4)}
        </>
      )}
      <SvgText x={ox + 50} y={228} fill={C.muted} fontSize={10} fontWeight="700" textAnchor="middle">
        {side === 'front' ? 'Front' : 'Back'}
      </SvgText>
    </React.Fragment>
  );

  const label = zones.length
    ? `Muscle map highlighting ${zones.join(' and ')}`
    : 'Muscle coverage front and back map';
  return (
    <Svg viewBox="0 0 220 236" width="100%" height={height} accessibilityLabel={label}>
      {figure('front', 4)}
      {figure('back', 116)}
    </Svg>
  );
}
