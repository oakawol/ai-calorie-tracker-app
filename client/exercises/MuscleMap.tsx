import React from 'react';
import Svg, { Circle, Path, Text as SvgText } from 'react-native-svg';
import type { MuscleGroup } from '../../shared/workouts';
import { C } from '../ui';
import { ZONE_GROUP, type MuscleZone } from './types';

/**
 * Anatomical front and back muscle heat map. Every region is drawn as
 * the actual muscle shape with fibre striations: clavicular and sternal
 * pec heads, serratus fingers, eight rectus blocks, three deltoid
 * heads, two biceps heads, three triceps heads, lat fans, trap
 * diamond, glute medius and maximus, four quad heads with sartorius,
 * split hamstrings and two headed calves. Primary zone is red,
 * assisting zones light pink on a pale grey pink body. Also drives the analytics coverage map.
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
    if (zones.includes(zone)) return { fill: '#C8102E', opacity: 1 };
    if (secondaryZones.includes(zone)) return { fill: '#F3A6B5', opacity: 1 };
    if (coverage) {
      const value = coverage[ZONE_GROUP[zone]];
      if (value >= 70) return { fill: '#C8102E', opacity: 1 };
      if (value >= 40) return { fill: '#E85D75', opacity: 1 };
      if (value > 0) return { fill: '#F3A6B5', opacity: 1 };
      return { fill: '#E3D2D2', opacity: 1 };
    }
    return { fill: '#E3D2D2', opacity: 1 };
  };

  const muscle = (zone: MuscleZone, d: string, fibres: string[], key: string) => {
    const { fill, opacity } = fillFor(zone);
    const lit = zones.includes(zone) || secondaryZones.includes(zone);
    return (
      <React.Fragment key={key}>
        <Path d={d} fill={fill} opacity={opacity} stroke={lit ? '#8F0B22' : '#C4B2B2'} strokeWidth={lit ? 0.9 : 0.6} strokeLinejoin="round" />
        {fibres.map((f, i) => (
          <Path key={i} d={f} fill="none" stroke={lit ? '#6E0718' : '#9B8585'} opacity={lit ? 0.32 : 0.34} strokeWidth={0.7} strokeLinecap="round" />
        ))}
      </React.Fragment>
    );
  };
  const mirror = (d: string, ox: number) => d.replace(/(-?\d+(?:\.\d+)?)/g, (m, _g, offset: number, whole: string) => {
    const before = whole.slice(0, offset);
    const nums = before.match(/-?\d+(?:\.\d+)?/g)?.length ?? 0;
    const value = Number(m);
    return String(nums % 2 === 0 ? 2 * (ox + 50) - value : value);
  });
  const pair = (zone: MuscleZone, d: string, fibres: string[], key: string, ox: number) => (
    <React.Fragment key={key}>
      {muscle(zone, d, fibres, `${key}-l`)}
      {muscle(zone, mirror(d, ox), fibres.map((f) => mirror(f, ox)), `${key}-r`)}
    </React.Fragment>
  );

  const figure = (side: 'front' | 'back', ox: number) => {
    const x = (n: number) => ox + n;
    return (
      <React.Fragment key={side}>
        <Path d={`M${x(45)} 23 L${x(55)} 23 L${x(57)} 34 L${x(43)} 34 Z`} fill="#D8CCCC" stroke="#B9A8A8" strokeWidth={1} />
        <Circle cx={x(50)} cy={14} r={10.5} fill="#B8B2B2" stroke="#9B9494" strokeWidth={1.2} />
        <Path
          d={`M${x(43)} 24 L${x(57)} 24 L${x(70)} 34 Q${x(78)} 40 ${x(75)} 54 L${x(69)} 86 Q${x(67)} 104 ${x(63)} 112 L${x(64)} 150 Q${x(64)} 160 ${x(61)} 168 L${x(60)} 202 Q${x(60)} 210 ${x(66)} 211 L${x(68)} 214 L${x(52)} 214 L${x(51)} 206 L${x(50)} 158 L${x(49)} 206 L${x(48)} 214 L${x(32)} 214 L${x(34)} 211 Q${x(40)} 210 ${x(40)} 202 L${x(39)} 168 Q${x(36)} 160 ${x(36)} 150 L${x(37)} 112 Q${x(33)} 104 ${x(31)} 86 L${x(25)} 54 Q${x(22)} 40 ${x(30)} 34 Z`}
          fill="#E9DDDD" stroke="#B9A8A8" strokeWidth={1.3} strokeLinejoin="round"
        />
        <Path d={`M${x(29)} 38 Q${x(17)} 46 ${x(17)} 68 L${x(19)} 104 Q${x(20)} 116 ${x(24)} 120 Q${x(29)} 118 ${x(29)} 108 L${x(30)} 62 Z`} fill="#E9DDDD" stroke="#B9A8A8" strokeWidth={1.1} />
        <Path d={`M${x(71)} 38 Q${x(83)} 46 ${x(83)} 68 L${x(81)} 104 Q${x(80)} 116 ${x(76)} 120 Q${x(71)} 118 ${x(71)} 108 L${x(70)} 62 Z`} fill="#E9DDDD" stroke="#B9A8A8" strokeWidth={1.1} />
        <Path d={`M${x(19)} 116 Q${x(14)} 124 ${x(18)} 132 Q${x(24)} 134 ${x(27)} 126 L${x(27)} 116 Z M${x(81)} 116 Q${x(86)} 124 ${x(82)} 132 Q${x(76)} 134 ${x(73)} 126 L${x(73)} 116 Z`} fill="#D8CCCC" stroke="#B9A8A8" strokeWidth={1} />
        <Path d={`M${x(35)} 110 L${x(65)} 110 L${x(64)} 132 L${x(52)} 132 L${x(50)} 122 L${x(48)} 132 L${x(36)} 132 Z`} fill="#D8CCCC" opacity={0.72} />

        {pair('shoulders',
          `M${x(35)} 36 Q${x(24)} 38 ${x(22)} 50 Q${x(23)} 61 ${x(31)} 63 Q${x(37)} 58 ${x(37)} 46 Z`,
          [`M${x(30)} 40 Q${x(27)} 50 ${x(29)} 60`, `M${x(35)} 40 Q${x(33)} 50 ${x(34)} 59`],
          `${side}-delt`, ox)}
        {pair('forearms',
          `M${x(20)} 88 Q${x(18)} 104 ${x(21)} 114 Q${x(26)} 116 ${x(28)} 108 L${x(28)} 90 Q${x(24)} 85 ${x(20)} 88 Z`,
          [`M${x(23)} 90 L${x(24)} 112`, `M${x(26)} 90 L${x(26)} 108`],
          `${side}-fore`, ox)}
        {pair('calves',
          `M${x(40)} 168 Q${x(38)} 186 ${x(43)} 198 L${x(45)} 208 L${x(48)} 208 L${x(48)} 196 Q${x(50)} 182 ${x(47)} 168 Q${x(43)} 164 ${x(40)} 168 Z`,
          [`M${x(44)} 168 L${x(45)} 196`, `M${x(41)} 176 Q${x(44)} 188 ${x(45)} 204`],
          `${side}-calf`, ox)}

        {side === 'front' ? (
          <>
            {pair('traps',
              `M${x(50)} 27 L${x(38)} 34 L${x(42)} 40 L${x(50)} 35 Z`,
              [`M${x(48)} 30 L${x(41)} 36`], 'traps-f', ox)}
            {pair('chest',
              `M${x(49)} 42 Q${x(38)} 40 ${x(33)} 48 Q${x(32)} 60 ${x(40)} 65 Q${x(46)} 67 ${x(49)} 64 Z`,
              [`M${x(48)} 45 Q${x(40)} 45 ${x(35)} 50`, `M${x(48)} 52 Q${x(41)} 54 ${x(35)} 58`, `M${x(48)} 59 Q${x(43)} 62 ${x(38)} 63`],
              'pec', ox)}
            {pair('obliques',
              `M${x(34)} 64 L${x(39)} 66 L${x(38)} 72 L${x(34)} 70 Z M${x(34)} 72 L${x(39)} 74 L${x(38)} 80 L${x(34)} 78 Z M${x(35)} 80 L${x(39)} 82 L${x(38)} 88 L${x(35)} 86 Z`,
              [], 'serratus', ox)}
            {pair('biceps',
              `M${x(24)} 60 Q${x(19)} 70 ${x(21)} 84 Q${x(25)} 89 ${x(29)} 84 L${x(30)} 62 Q${x(27)} 57 ${x(24)} 60 Z`,
              [`M${x(25)} 62 L${x(25)} 84`], 'bi', ox)}
            {pair('obliques',
              `M${x(36)} 82 L${x(41)} 84 L${x(42)} 108 Q${x(38)} 112 ${x(36)} 106 Z`,
              [`M${x(38)} 86 L${x(40)} 106`, `M${x(36)} 92 L${x(39)} 108`], 'obl', ox)}
            {[0, 1, 2, 3].map((row) => (
              <React.Fragment key={`abs-${row}`}>
                {pair('abs',
                  `M${x(42)} ${70 + row * 10} L${x(49)} ${70 + row * 10} L${x(49)} ${78 + row * 10} Q${x(45)} ${80 + row * 10} ${x(42)} ${78 + row * 10} Z`,
                  [], `abs-${row}`, ox)}
              </React.Fragment>
            ))}
            {pair('quads',
              `M${x(37)} 130 Q${x(36)} 150 ${x(40)} 164 Q${x(44)} 168 ${x(47)} 162 Q${x(49)} 146 ${x(47)} 130 Q${x(42)} 126 ${x(37)} 130 Z`,
              [`M${x(40)} 132 Q${x(39)} 148 ${x(42)} 162`, `M${x(45)} 131 Q${x(46)} 146 ${x(45)} 160`, `M${x(38)} 134 Q${x(44)} 148 ${x(48)} 158`],
              'quad', ox)}
            {pair('quads',
              `M${x(47)} 152 Q${x(51)} 156 ${x(50)} 164 Q${x(46)} 166 ${x(45)} 160 Z`,
              [], 'vmo', ox)}
          </>
        ) : (
          <>
            {muscle('traps',
              `M${x(50)} 26 L${x(64)} 40 L${x(58)} 62 L${x(50)} 76 L${x(42)} 62 L${x(36)} 40 Z`,
              [`M${x(50)} 30 L${x(50)} 72`, `M${x(44)} 38 L${x(47)} 58`, `M${x(56)} 38 L${x(53)} 58`], 'traps-b')}
            {pair('back',
              `M${x(49)} 52 L${x(38)} 58 L${x(40)} 68 L${x(49)} 64 Z`,
              [`M${x(47)} 56 L${x(41)} 61`], 'rhomboid', ox)}
            {pair('back',
              `M${x(36)} 60 Q${x(32)} 84 ${x(38)} 104 Q${x(44)} 112 ${x(49)} 108 L${x(49)} 70 Q${x(42)} 62 ${x(36)} 60 Z`,
              [`M${x(38)} 66 Q${x(38)} 88 ${x(44)} 104`, `M${x(43)} 68 Q${x(43)} 90 ${x(47)} 104`], 'lat', ox)}
            {pair('back',
              `M${x(46)} 84 L${x(49)} 84 L${x(49)} 110 L${x(46)} 110 Z`,
              [`M${x(47)} 88 L${x(47)} 106`], 'erector', ox)}
            {pair('triceps',
              `M${x(24)} 60 Q${x(19)} 72 ${x(21)} 86 Q${x(26)} 90 ${x(29)} 84 L${x(30)} 62 Q${x(27)} 57 ${x(24)} 60 Z`,
              [`M${x(24)} 62 L${x(24)} 84`, `M${x(28)} 62 Q${x(27)} 74 ${x(27)} 84`], 'tri', ox)}
            {pair('glutes',
              `M${x(37)} 108 Q${x(48)} 104 ${x(49)} 114 Q${x(48)} 126 ${x(41)} 128 Q${x(35)} 122 ${x(37)} 108 Z`,
              [`M${x(39)} 112 Q${x(44)} 118 ${x(47)} 124`, `M${x(38)} 118 Q${x(43)} 122 ${x(46)} 126`], 'glute', ox)}
            {pair('hamstrings',
              `M${x(37)} 130 Q${x(36)} 150 ${x(40)} 164 Q${x(45)} 167 ${x(48)} 160 Q${x(49)} 144 ${x(47)} 130 Q${x(42)} 126 ${x(37)} 130 Z`,
              [`M${x(41)} 132 Q${x(40)} 148 ${x(42)} 162`, `M${x(46)} 132 Q${x(46)} 148 ${x(45)} 160`], 'ham', ox)}
          </>
        )}
        <SvgText x={x(50)} y={228} fill={C.muted} fontSize={10} fontWeight="700" textAnchor="middle">
          {side === 'front' ? 'Front' : 'Back'}
        </SvgText>
      </React.Fragment>
    );
  };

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
