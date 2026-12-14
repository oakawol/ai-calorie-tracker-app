import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, Text, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Path, Polygon, Rect } from 'react-native-svg';
import { Pause, Play } from 'lucide-react-native';
import { C, s } from '../ui';
import { FRONT_PATTERNS, patternDuration, poseAt, type Pose, type Pt } from './poses';
import { ZONE_LABELS, type ExerciseEntry, type MuscleZone } from './types';

/**
 * Detailed looping figure that performs the exact movement for an
 * exercise: articulated head, torso, arms and legs with tapered limbs,
 * clothing and shoes, the correct equipment drawn around it (bench and
 * rack, leg press platform, face pull rope, pull up bar, cable tower,
 * dumbbells, floor, wall, step), a motion ghost, and the working
 * muscles lit up on the body. One figure animates at a time (detail
 * view); catalog rows use a static mid-rep pose for performance.
 */

const SKIN = '#C98A5B';
const SKIN_FAR = '#A96F45';
const HAIR = '#2B211C';
const SHORTS = '#334155';
const METAL = '#64748B';
const METAL_DARK = '#334155';
const PLATE = '#1F2937';
const FLOOR_Y = 238;

const mid = (a: Pt, b: Pt, t = 0.5): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const add = (a: Pt, x: number, y: number): Pt => [a[0] + x, a[1] + y];

/** Tapered limb segment as a polygon between two joints. */
function segPoints(a: Pt, b: Pt, w1: number, w2: number): string {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const px = (-dy / len);
  const py = (dx / len);
  return [
    `${a[0] + px * w1},${a[1] + py * w1}`,
    `${b[0] + px * w2},${b[1] + py * w2}`,
    `${b[0] - px * w2},${b[1] - py * w2}`,
    `${a[0] - px * w1},${a[1] - py * w1}`,
  ].join(' ');
}

function Limb({ a, b, c, skin, sleeve, shorts }: {
  a: Pt; b: Pt; c: Pt; skin: string; sleeve?: string; shorts?: boolean;
}) {
  return (
    <G>
      <Polygon points={segPoints(a, b, shorts ? 10 : 8, 6.5)} fill={skin} />
      <Polygon points={segPoints(b, c, 6, 4.5)} fill={skin} />
      {sleeve && <Polygon points={segPoints(a, mid(a, b, 0.55), 9.5, 8)} fill={sleeve} />}
      {shorts && <Polygon points={segPoints(a, mid(a, b, 0.5), 11.5, 9.5)} fill={SHORTS} />}
      <Circle cx={b[0]} cy={b[1]} r={5.5} fill={skin} />
      <Circle cx={c[0]} cy={c[1]} r={5} fill={skin} />
    </G>
  );
}

function Shoe({ ankle, knee, front }: { ankle: Pt; knee: Pt; front: boolean }) {
  if (front) {
    return (
      <G>
        <Ellipse cx={ankle[0]} cy={ankle[1] + 12} rx={11} ry={5.5} fill="#F8FAFC" />
        <Ellipse cx={ankle[0]} cy={ankle[1] + 15.5} rx={11} ry={2.6} fill={C.coral} />
      </G>
    );
  }
  // Toe points away from the shin direction, roughly forward or down.
  const dx = ankle[0] - knee[0];
  const toeX = Math.abs(dx) > 26 ? Math.sign(dx) * 14 : 14;
  const toeY = ankle[1] > 205 ? 12 : 8;
  return (
    <G>
      <Polygon
        points={`${ankle[0] - 6},${ankle[1] + 2} ${ankle[0] + toeX},${ankle[1] + toeY - 2} ${ankle[0] + toeX + 3},${ankle[1] + toeY + 3} ${ankle[0] - 7},${ankle[1] + toeY + 3}`}
        fill="#F8FAFC"
      />
      <Line x1={ankle[0] - 7} y1={ankle[1] + toeY + 3} x2={ankle[0] + toeX + 3} y2={ankle[1] + toeY + 3} stroke={C.coral} strokeWidth={3} strokeLinecap="round" />
    </G>
  );
}

function highlightShapes(pose: Pose, exercise: ExerciseEntry, pulse: number, front: boolean) {
  const shapes: React.ReactNode[] = [];
  exercise.zones.forEach((zone, index) => {
    const color = index === 0 ? '#FF453A' : '#FF9F0A';
    const opacity = (index === 0 ? 0.88 : 0.55) * pulse;
    const key = `hl-${zone}`;
    const torsoAt = (t: number, side: number, rx: number, ry: number) => {
      const c = mid(pose.neck, pose.hip, t);
      const dx = pose.hip[0] - pose.neck[0];
      const dy = pose.hip[1] - pose.neck[1];
      const len = Math.hypot(dx, dy) || 1;
      const px = (-dy / len) * side;
      const py = (dx / len) * side;
      return <Ellipse key={key} cx={c[0] + px} cy={c[1] + py} rx={rx} ry={ry} fill={color} opacity={opacity} />;
    };
    const seg = (a: Pt, b: Pt, w: number) => (
      <Polygon key={key} points={segPoints(a, b, w, w * 0.8)} fill={color} opacity={opacity} />
    );
    switch (zone) {
      case 'chest': shapes.push(torsoAt(0.22, front ? 0 : 9, front ? 17 : 11, 13)); break;
      case 'back': shapes.push(torsoAt(0.38, front ? 0 : -10, front ? 16 : 11, 18)); break;
      case 'traps': shapes.push(torsoAt(0.06, front ? 0 : -6, 13, 9)); break;
      case 'abs': shapes.push(torsoAt(0.68, front ? 0 : 7, front ? 11 : 9, 15)); break;
      case 'obliques': shapes.push(torsoAt(0.66, front ? 13 : 4, 7, 14)); break;
      case 'shoulders':
        shapes.push(<Circle key={key} cx={pose.sN[0]} cy={pose.sN[1]} r={10.5} fill={color} opacity={opacity} />);
        shapes.push(<Circle key={`${key}-f`} cx={pose.sF[0]} cy={pose.sF[1]} r={9.5} fill={color} opacity={opacity * 0.8} />);
        break;
      case 'biceps': case 'triceps':
        shapes.push(seg(pose.sN, pose.eN, 7.5));
        shapes.push(<Polygon key={`${key}-f`} points={segPoints(pose.sF, pose.eF, 6.5, 5.5)} fill={color} opacity={opacity * 0.75} />);
        break;
      case 'forearms': shapes.push(seg(pose.eN, pose.wN, 5.5)); break;
      case 'glutes': {
        const c = add(pose.hip, front ? 0 : -8, 4);
        shapes.push(<Circle key={key} cx={c[0]} cy={c[1]} r={12} fill={color} opacity={opacity} />);
        break;
      }
      case 'quads': case 'hamstrings':
        shapes.push(seg(pose.hip, pose.kN, 9));
        shapes.push(<Polygon key={`${key}-f`} points={segPoints(pose.hip, pose.kF, 8, 6.5)} fill={color} opacity={opacity * 0.7} />);
        break;
      case 'calves':
        shapes.push(seg(mid(pose.kN, pose.aN, 0.12), mid(pose.kN, pose.aN, 0.72), 6));
        shapes.push(<Polygon key={`${key}-f`} points={segPoints(mid(pose.kF, pose.aF, 0.12), mid(pose.kF, pose.aF, 0.72), 5.5, 4.5)} fill={color} opacity={opacity * 0.7} />);
        break;
      default: break;
    }
  });
  return shapes;
}

function Figure({ pose, exercise, ghost = false }: { pose: Pose; exercise: ExerciseEntry; ghost?: boolean }) {
  const front = FRONT_PATTERNS.has(exercise.pattern);
  const opacity = ghost ? 0.16 : 1;
  const shirt = ghost ? METAL : C.coral;
  const torso = segPoints(pose.neck, pose.hip, 15, 12);
  const pelvis = segPoints(pose.hip, mid(pose.hip, mid(pose.kN, pose.kF), 0.34), 13.5, 12);
  return (
    <G opacity={opacity}>
      {/* far limbs behind torso */}
      <Limb a={pose.hip} b={pose.kF} c={pose.aF} skin={ghost ? METAL : SKIN_FAR} shorts />
      <Limb a={pose.sF} b={pose.eF} c={pose.wF} skin={ghost ? METAL : SKIN_FAR} sleeve={shirt} />
      {/* torso with shirt shading */}
      <Polygon points={torso} fill={shirt} />
      <Polygon points={segPoints(pose.neck, pose.hip, 15, 12)} fill="#000" opacity={ghost ? 0 : 0.14} />
      <Polygon points={segPoints(add(pose.neck, front ? -8 : 4, 2), add(pose.hip, front ? -6 : 3, 0), 5, 4)} fill="#FFF" opacity={ghost ? 0 : 0.2} />
      <Polygon points={pelvis} fill={SHORTS} />
      {/* near limbs */}
      <Limb a={pose.hip} b={pose.kN} c={pose.aN} skin={ghost ? METAL : SKIN} shorts />
      <Limb a={pose.sN} b={pose.eN} c={pose.wN} skin={ghost ? METAL : SKIN} sleeve={shirt} />
      {!ghost && highlightShapes(pose, exercise, 1, front)}
      <Shoe ankle={pose.aF} knee={pose.kF} front={front} />
      <Shoe ankle={pose.aN} knee={pose.kN} front={front} />
      {/* head: skin, hair cap, ear and eye */}
      <Circle cx={pose.head[0]} cy={pose.head[1]} r={13.5} fill={ghost ? METAL : SKIN} />
      <Path
        d={front
          ? `M${pose.head[0] - 13} ${pose.head[1] - 2} A13.5 13.5 0 0 1 ${pose.head[0] + 13} ${pose.head[1] - 2} L${pose.head[0] + 9} ${pose.head[1] - 8} Q${pose.head[0]} ${pose.head[1] - 13} ${pose.head[0] - 9} ${pose.head[1] - 8} Z`
          : `M${pose.head[0] - 13} ${pose.head[1] + 3} A13.5 13.5 0 0 1 ${pose.head[0] + 11} ${pose.head[1] - 7} Q${pose.head[0] + 2} ${pose.head[1] - 12} ${pose.head[0] - 6} ${pose.head[1] - 6} Q${pose.head[0] - 12} ${pose.head[1] - 1} ${pose.head[0] - 13} ${pose.head[1] + 3} Z`}
        fill={HAIR}
      />
      {front ? (
        <>
          <Circle cx={pose.head[0] - 4.5} cy={pose.head[1] + 2} r={1.7} fill={HAIR} />
          <Circle cx={pose.head[0] + 4.5} cy={pose.head[1] + 2} r={1.7} fill={HAIR} />
        </>
      ) : (
        <>
          <Circle cx={pose.head[0] + 6} cy={pose.head[1] + 1} r={1.8} fill={HAIR} />
          <Circle cx={pose.head[0] - 2} cy={pose.head[1] + 3} r={2.6} fill={ghost ? METAL : SKIN_FAR} />
        </>
      )}
    </G>
  );
}

function BarbellPlates({ at, r = 25 }: { at: Pt; r?: number }) {
  return (
    <G>
      <Circle cx={at[0]} cy={at[1]} r={r} fill={PLATE} />
      <Circle cx={at[0]} cy={at[1]} r={r * 0.72} fill="none" stroke={C.coral} strokeWidth={3} />
      <Circle cx={at[0]} cy={at[1]} r={r * 0.42} fill={METAL_DARK} />
      <Circle cx={at[0]} cy={at[1]} r={4.5} fill={METAL} />
    </G>
  );
}

function Dumbbell({ at, angle = 0 }: { at: Pt; angle?: number }) {
  return (
    <G transform={`rotate(${angle} ${at[0]} ${at[1]})`}>
      <Rect x={at[0] - 15} y={at[1] - 2.5} width={30} height={5} rx={2.5} fill={METAL} />
      <Rect x={at[0] - 19} y={at[1] - 10} width={7} height={20} rx={2} fill={PLATE} />
      <Rect x={at[0] + 12} y={at[1] - 10} width={7} height={20} rx={2} fill={PLATE} />
      <Rect x={at[0] - 19} y={at[1] - 10} width={7} height={4} rx={2} fill={C.coral} />
      <Rect x={at[0] + 12} y={at[1] - 10} width={7} height={4} rx={2} fill={C.coral} />
    </G>
  );
}

function CableTower({ x, pulleyY }: { x: number; pulleyY: number }) {
  return (
    <G>
      <Rect x={x - 7} y={26} width={14} height={FLOOR_Y - 26} rx={4} fill={METAL_DARK} />
      <Rect x={x - 20} y={FLOOR_Y - 8} width={40} height={8} rx={3} fill={METAL_DARK} />
      {[0, 1, 2, 3, 4].map((i) => (
        <Rect key={i} x={x - 13} y={FLOOR_Y - 58 + i * 10} width={26} height={8} rx={2} fill={PLATE} stroke={METAL} strokeWidth={0.6} />
      ))}
      <Circle cx={x} cy={pulleyY} r={8} fill={METAL} />
      <Circle cx={x} cy={pulleyY} r={3} fill={METAL_DARK} />
    </G>
  );
}

function EquipmentBack({ pose, exercise }: { pose: Pose; exercise: ExerciseEntry }) {
  const kind = exercise.equipmentKind;
  const pattern = exercise.pattern;
  const parts: React.ReactNode[] = [
    <Line key="floor" x1={14} y1={FLOOR_Y} x2={326} y2={FLOOR_Y} stroke={C.line} strokeWidth={3} strokeLinecap="round" />,
    <Ellipse key="shadow" cx={170} cy={FLOOR_Y + 7} rx={104} ry={6} fill="#000" opacity={0.18} />,
  ];
  if (kind === 'floor' || kind === 'ab-wheel') {
    parts.push(<Rect key="mat" x={44} y={FLOOR_Y - 5} width={262} height={7} rx={3.5} fill={C.green} opacity={0.4} />);
  }
  const benchPattern = pattern === 'bench-press' || pattern === 'incline-press' || pattern === 'decline-press'
    || pattern === 'skull-crusher' || pattern === 'chest-supported-row' || pattern === 'incline-curl';
  if (benchPattern || kind === 'bench' || kind === 'incline-bench' || kind === 'decline-bench') {
    if (pattern === 'incline-press' || pattern === 'chest-supported-row' || pattern === 'incline-curl' || kind === 'incline-bench') {
      // Head end high on the left, seat low on the right, matching the torso.
      parts.push(<G key="incline"><Polygon points="56,124 196,168 192,180 52,136" fill={METAL_DARK} /><Rect x={176} y={166} width={58} height={11} rx={5} fill={METAL_DARK} /><Rect x={82} y={150} width={9} height={85} fill={METAL} /><Rect x={204} y={177} width={9} height={58} fill={METAL} /></G>);
    } else if (pattern === 'decline-press' || kind === 'decline-bench') {
      parts.push(<G key="decline"><Polygon points="56,180 200,142 204,154 60,192" fill={METAL_DARK} /><Rect x={78} y={188} width={9} height={47} fill={METAL} /><Rect x={182} y={152} width={9} height={83} fill={METAL} /><Rect x={222} y={104} width={34} height={10} rx={5} fill={METAL} transform="rotate(-18 239 109)" /></G>);
    } else if (pattern === 'hip-thrust' || pattern === 'split-squat' || pattern === 'one-arm-row' || pattern === 'preacher-curl') {
      parts.push(<G key="bench-side"><Rect x={52} y={158} width={92} height={11} rx={5} fill={METAL_DARK} /><Rect x={64} y={169} width={9} height={66} fill={METAL} /><Rect x={122} y={169} width={9} height={66} fill={METAL} /></G>);
    } else {
      parts.push(<G key="bench"><Rect x={58} y={160} width={158} height={11} rx={5} fill={METAL_DARK} /><Rect x={72} y={171} width={9} height={64} fill={METAL} /><Rect x={192} y={171} width={9} height={64} fill={METAL} /></G>);
    }
  }
  if (kind === 'barbell-rack' || kind === 'smith') {
    if (benchPattern) {
      // One pair of uprights behind the head end only. A second post at the
      // feet end reads as a goalpost and is not how a bench rack looks.
      parts.push(
        <G key="rack">
          <Rect x={60} y={54} width={9} height={FLOOR_Y - 54} fill={METAL_DARK} />
          <Rect x={48} y={FLOOR_Y - 7} width={44} height={7} rx={3} fill={METAL_DARK} />
          <Rect x={60} y={96} width={26} height={7} rx={3} fill={METAL} />
          {[0, 1, 2, 3].map((i) => <Circle key={i} cx={64.5} cy={72 + i * 26} r={2.4} fill={METAL} />)}
          {kind === 'smith' && <Line x1={118} y1={44} x2={118} y2={150} stroke={METAL} strokeWidth={4} strokeLinecap="round" />}
        </G>,
      );
    } else {
      const rackX = pattern === 'squat' || pattern === 'hack-squat' ? 128 : 96;
      parts.push(
        <G key="rack">
          <Rect x={rackX} y={48} width={9} height={FLOOR_Y - 48} fill={METAL_DARK} />
          <Rect x={rackX - 14} y={FLOOR_Y - 7} width={52} height={7} rx={3} fill={METAL_DARK} />
          <Rect x={rackX} y={76} width={28} height={7} rx={3} fill={METAL} />
          {[0, 1, 2, 3].map((i) => <Circle key={i} cx={rackX + 4.5} cy={64 + i * 26} r={2.4} fill={METAL} />)}
          {kind === 'smith' && <Line x1={rackX + 34} y1={44} x2={rackX + 34} y2={190} stroke={METAL} strokeWidth={4} strokeLinecap="round" />}
        </G>,
      );
    }
  }
  if (kind === 'pullup-bar') {
    parts.push(
      <G key="pullup">
        <Rect x={104} y={34} width={8} height={FLOOR_Y - 34} fill={METAL_DARK} />
        <Rect x={228} y={34} width={8} height={FLOOR_Y - 34} fill={METAL_DARK} />
        <Line x1={96} y1={42} x2={244} y2={42} stroke={METAL} strokeWidth={7} strokeLinecap="round" />
        <Line x1={96} y1={42} x2={244} y2={42} stroke={METAL_DARK} strokeWidth={2} strokeLinecap="round" />
      </G>,
    );
  }
  if (kind === 'dip-bars') {
    parts.push(
      <G key="dip">
        <Line x1={118} y1={150} x2={222} y2={150} stroke={METAL} strokeWidth={7} strokeLinecap="round" />
        <Rect x={128} y={150} width={8} height={FLOOR_Y - 150} fill={METAL_DARK} />
        <Rect x={204} y={150} width={8} height={FLOOR_Y - 150} fill={METAL_DARK} />
      </G>,
    );
  }
  if (kind === 'cable-high' || kind === 'cable-rope') parts.push(<CableTower key="tower" x={306} pulleyY={pattern === 'face-pull' ? 62 : 52} />);
  if (kind === 'cable-low') parts.push(<CableTower key="tower" x={exercise.id === 'pallof-press' ? 34 : 306} pulleyY={208} />);
  if (kind === 'cable-cross') {
    parts.push(<CableTower key="tower-l" x={30} pulleyY={76} />);
    parts.push(<CableTower key="tower-r" x={310} pulleyY={76} />);
  }
  if (kind === 'lat-machine') {
    parts.push(
      <G key="lat">
        <Rect x={136} y={18} width={68} height={12} rx={5} fill={METAL_DARK} />
        <Rect x={162} y={30} width={16} height={120} fill={METAL_DARK} />
        <Rect x={112} y={160} width={104} height={11} rx={5} fill={METAL_DARK} />
        <Rect x={196} y={150} width={34} height={9} rx={4} fill={METAL} />
        {[0, 1, 2, 3].map((i) => <Rect key={i} x={150} y={196 + i * 10} width={40} height={8} rx={2} fill={PLATE} />)}
      </G>,
    );
  }
  if (kind === 'row-machine') {
    parts.push(
      <G key="rowm">
        <Rect x={84} y={166} width={150} height={11} rx={5} fill={METAL_DARK} />
        <Polygon points="238,168 262,196 254,206 232,180" fill={METAL} />
        <Rect x={292} y={120} width={16} height={118} rx={4} fill={METAL_DARK} />
        {[0, 1, 2, 3].map((i) => <Rect key={i} x={284} y={196 + i * 10} width={32} height={8} rx={2} fill={PLATE} />)}
      </G>,
    );
  }
  if (kind === 'machine' || kind === 'pec-deck' || kind === 'leg-machine' || kind === 'calf-machine') {
    parts.push(
      <G key="machine">
        <Rect x={292} y={44} width={18} height={FLOOR_Y - 44} rx={5} fill={METAL_DARK} />
        {[0, 1, 2, 3, 4].map((i) => <Rect key={i} x={284} y={FLOOR_Y - 62 + i * 11} width={34} height={9} rx={2} fill={PLATE} stroke={METAL} strokeWidth={0.6} />)}
        <Rect x={96} y={162} width={104} height={11} rx={5} fill={METAL_DARK} />
        <Rect x={104} y={92} width={12} height={76} rx={5} fill={METAL_DARK} transform="rotate(8 110 130)" />
        <Rect x={122} y={173} width={9} height={62} fill={METAL} />
        <Rect x={176} y={173} width={9} height={62} fill={METAL} />
      </G>,
    );
  }
  if (exercise.id === 'captains-chair-raise') {
    parts.push(<G key="captain"><Rect x={118} y={104} width={104} height={12} rx={6} fill={METAL_DARK} /><Rect x={150} y={70} width={40} height={44} rx={8} fill={METAL_DARK} opacity={0.85} /><Rect x={126} y={116} width={9} height={119} fill={METAL} /><Rect x={206} y={116} width={9} height={119} fill={METAL} /></G>);
  }
  if (exercise.id === 'dragon-flag') {
    parts.push(<G key="dragonbench"><Rect x={52} y={224} width={220} height={11} rx={5} fill={METAL_DARK} /><Rect x={66} y={235} width={9} height={3} fill={METAL} /></G>);
  }
  if (kind === 'leg-press') {
    parts.push(
      <G key="legpress">
        <Polygon points="66,118 118,150 150,196 104,208 58,150" fill={METAL_DARK} />
        <Rect x={96} y={196} width={150} height={10} rx={5} fill={METAL_DARK} />
        <Line x1={150} y1={196} x2={286} y2={112} stroke={METAL} strokeWidth={6} strokeLinecap="round" />
        <Line x1={150} y1={212} x2={286} y2={128} stroke={METAL} strokeWidth={6} strokeLinecap="round" />
        <Rect x={300} y={92} width={12} height={146} fill={METAL_DARK} />
      </G>,
    );
  }
  if (kind === 'wall') {
    const wallX = pattern === 'wall-sit' ? 104 : pattern === 'handstand-push-up' || pattern === 'inchworm' ? 214 : pattern === 'pike-push-up' ? 296 : 84;
    parts.push(
      <G key="wall">
        <Rect x={wallX} y={18} width={14} height={FLOOR_Y - 18} fill={METAL_DARK} opacity={0.75} />
        {[0, 1, 2, 3, 4, 5].map((i) => <Line key={i} x1={wallX} y1={52 + i * 32} x2={wallX + 14} y2={52 + i * 32} stroke={METAL} strokeWidth={2} />)}
      </G>,
    );
  }
  if (kind === 'step') {
    parts.push(<G key="step"><Rect x={196} y={184} width={86} height={16} rx={4} fill={METAL_DARK} /><Rect x={206} y={200} width={10} height={35} fill={METAL} /><Rect x={262} y={200} width={10} height={35} fill={METAL} /><Rect x={196} y={184} width={86} height={5} rx={2.5} fill={C.coral} /></G>);
  }
  if (kind === 'box') {
    const underHands = pattern === 'push-up-incline';
    parts.push(underHands
      ? <G key="box"><Rect x={84} y={172} width={76} height={14} rx={4} fill={METAL_DARK} /><Rect x={94} y={186} width={10} height={49} fill={METAL} /><Rect x={140} y={186} width={10} height={49} fill={METAL} /></G>
      : <G key="box"><Rect x={76} y={168} width={84} height={14} rx={4} fill={METAL_DARK} /><Rect x={86} y={182} width={10} height={53} fill={METAL} /><Rect x={140} y={182} width={10} height={53} fill={METAL} /></G>);
  }
  if (kind === 'chair') {
    if (pattern === 'push-up-decline') {
      parts.push(<G key="chair"><Rect x={252} y={172} width={62} height={11} rx={4} fill={METAL_DARK} /><Rect x={262} y={183} width={9} height={52} fill={METAL} /><Rect x={298} y={183} width={9} height={52} fill={METAL} /><Rect x={302} y={104} width={10} height={72} rx={4} fill={METAL_DARK} /></G>);
    } else if (pattern === 'bench-dip' || pattern === 'hip-thrust') {
      parts.push(<G key="chair"><Rect x={70} y={150} width={92} height={11} rx={4} fill={METAL_DARK} /><Rect x={80} y={161} width={9} height={74} fill={METAL} /><Rect x={142} y={161} width={9} height={74} fill={METAL} /><Rect x={70} y={84} width={10} height={70} rx={4} fill={METAL_DARK} /></G>);
    } else {
      parts.push(<G key="chair"><Rect x={214} y={150} width={58} height={11} rx={4} fill={METAL_DARK} /><Rect x={224} y={161} width={9} height={74} fill={METAL} /><Rect x={256} y={161} width={9} height={74} fill={METAL} /></G>);
    }
  }
  if (kind === 'landmine') {
    parts.push(<G key="landmine"><Polygon points="286,238 318,238 306,214 294,214" fill={METAL_DARK} /><Circle cx={300} cy={216} r={9} fill={METAL} /></G>);
  }
  if (exercise.variant === 'assisted') {
    parts.push(<Path key="assist-band" d={`M170 42 Q${pose.kN[0] + 16} ${pose.kN[1] - 40} ${pose.kN[0]} ${pose.kN[1]}`} fill="none" stroke={C.green} strokeWidth={6} strokeLinecap="round" opacity={0.85} />);
  }
  return <G>{parts}</G>;
}

function EquipmentFront({ pose, exercise }: { pose: Pose; exercise: ExerciseEntry }) {
  const kind = exercise.equipmentKind;
  const pattern = exercise.pattern;
  const wristMid = mid(pose.wN, pose.wF);
  const parts: React.ReactNode[] = [];

  if (kind === 'barbell' || kind === 'barbell-rack' || kind === 'smith') {
    const at = pattern === 'squat' || pattern === 'hack-squat' || (pattern === 'hinge' && kind === 'barbell-rack') ? add(pose.neck, -4, 0) : wristMid;
    if (exercise.variant === 'ez-bar') {
      parts.push(<Path key="ez" d={`M${pose.wF[0] - 26} ${pose.wF[1]} L${pose.wF[0]} ${pose.wF[1] - 7} L${wristMid[0]} ${wristMid[1] + 5} L${pose.wN[0]} ${pose.wN[1] - 7} L${pose.wN[0] + 26} ${pose.wN[1]}`} fill="none" stroke={METAL} strokeWidth={5} strokeLinecap="round" />);
    }
    parts.push(<BarbellPlates key="plates" at={at} r={pattern === 'deadlift' ? 28 : pattern.includes('press') ? 20 : 24} />);
  }
  if (kind === 'dumbbells') {
    parts.push(<Dumbbell key="db-f" at={pose.wF} angle={-8} />);
    parts.push(<Dumbbell key="db-n" at={pose.wN} angle={8} />);
  }
  if (kind === 'dumbbell') {
    const bothHands = pattern === 'goblet-squat' || pattern === 'overhead-extension';
    parts.push(<Dumbbell key="db" at={bothHands ? wristMid : pose.wN} angle={bothHands ? 90 : 10} />);
  }
  if (kind === 'kettlebell') {
    parts.push(
      <G key="kb">
        <Path d={`M${wristMid[0] - 11} ${wristMid[1] + 8} A12 12 0 0 1 ${wristMid[0] + 11} ${wristMid[1] + 8}`} fill="none" stroke={METAL_DARK} strokeWidth={5} />
        <Circle cx={wristMid[0]} cy={wristMid[1] + 20} r={14} fill={PLATE} />
        <Circle cx={wristMid[0]} cy={wristMid[1] + 20} r={6} fill={C.coral} opacity={0.8} />
      </G>,
    );
  }
  if (kind === 'cable-high' || kind === 'cable-low' || kind === 'cable-rope' || kind === 'cable-cross' || kind === 'lat-machine' || kind === 'row-machine') {
    const pulley: Pt = kind === 'cable-cross' ? [310, 76]
      : kind === 'lat-machine' ? [170, 24]
        : kind === 'row-machine' ? [300, 150]
          : kind === 'cable-low' ? [exercise.id === 'pallof-press' ? 34 : 306, 208]
            : [306, pattern === 'face-pull' ? 62 : 52];
    if (kind === 'cable-cross') {
      parts.push(<Line key="cable-l" x1={30} y1={76} x2={pose.wF[0]} y2={pose.wF[1]} stroke={METAL} strokeWidth={2.6} />);
      parts.push(<Line key="cable-r" x1={310} y1={76} x2={pose.wN[0]} y2={pose.wN[1]} stroke={METAL} strokeWidth={2.6} />);
      parts.push(<Circle key="grip-l" cx={pose.wF[0]} cy={pose.wF[1]} r={5} fill={METAL_DARK} />);
      parts.push(<Circle key="grip-r" cx={pose.wN[0]} cy={pose.wN[1]} r={5} fill={METAL_DARK} />);
    } else if (kind === 'cable-rope' || exercise.variant === 'rope') {
      parts.push(<Line key="cable" x1={pulley[0]} y1={pulley[1]} x2={wristMid[0]} y2={wristMid[1]} stroke={METAL} strokeWidth={2.6} />);
      parts.push(<Line key="rope-n" x1={wristMid[0]} y1={wristMid[1]} x2={pose.wN[0]} y2={pose.wN[1]} stroke={HAIR} strokeWidth={5} strokeLinecap="round" />);
      parts.push(<Line key="rope-f" x1={wristMid[0]} y1={wristMid[1]} x2={pose.wF[0]} y2={pose.wF[1]} stroke={HAIR} strokeWidth={5} strokeLinecap="round" />);
      parts.push(<Circle key="knot-n" cx={pose.wN[0]} cy={pose.wN[1]} r={6} fill={HAIR} />);
      parts.push(<Circle key="knot-f" cx={pose.wF[0]} cy={pose.wF[1]} r={6} fill={HAIR} />);
    } else {
      parts.push(<Line key="cable" x1={pulley[0]} y1={pulley[1]} x2={wristMid[0]} y2={wristMid[1]} stroke={METAL} strokeWidth={2.6} />);
      if (kind === 'lat-machine') {
        parts.push(<Line key="latbar" x1={pose.wF[0] - 12} y1={pose.wF[1]} x2={pose.wN[0] + 12} y2={pose.wN[1]} stroke={METAL_DARK} strokeWidth={6} strokeLinecap="round" />);
      } else {
        parts.push(<Line key="handle" x1={pose.wF[0]} y1={pose.wF[1]} x2={pose.wN[0]} y2={pose.wN[1]} stroke={METAL_DARK} strokeWidth={6} strokeLinecap="round" />);
      }
    }
  }
  if (exercise.id === 'cable-lateral-raise') {
    parts.push(<Line key="cable-lat" x1={306} y1={208} x2={pose.wN[0]} y2={pose.wN[1]} stroke={METAL} strokeWidth={2.6} />);
    parts.push(<Circle key="grip-lat" cx={pose.wN[0]} cy={pose.wN[1]} r={5} fill={METAL_DARK} />);
  }
  if (kind === 'band') {
    const anchor: Pt = pattern === 'face-pull' ? [306, 62] : pattern === 'triceps-pushdown' ? [306, 52] : exercise.id === 'towel-row' ? [300, 112] : [170, FLOOR_Y - 2];
    parts.push(<Line key="band-n" x1={anchor[0]} y1={anchor[1]} x2={pose.wN[0]} y2={pose.wN[1]} stroke={C.green} strokeWidth={6} strokeLinecap="round" opacity={0.85} />);
    parts.push(<Line key="band-f" x1={anchor[0]} y1={anchor[1]} x2={pose.wF[0]} y2={pose.wF[1]} stroke={C.green} strokeWidth={6} strokeLinecap="round" opacity={0.6} />);
  }
  if (kind === 'leg-press') {
    const footMid = mid(pose.aN, pose.aF);
    parts.push(
      <G key="platform">
        <Polygon points={`${footMid[0] + 6},${footMid[1] - 52} ${footMid[0] + 22},${footMid[1] - 46} ${footMid[0] + 14},${footMid[1] + 44} ${footMid[0] - 2},${footMid[1] + 38}`} fill={METAL_DARK} />
        <Circle cx={footMid[0] + 26} cy={footMid[1] - 34} r={17} fill={PLATE} />
        <Circle cx={footMid[0] + 26} cy={footMid[1] - 34} r={7} fill={C.coral} opacity={0.8} />
      </G>,
    );
  }
  if (kind === 'leg-machine') {
    const padAt = pattern === 'leg-extension' || pattern === 'seated-leg-curl' ? add(mid(pose.aN, pose.aF), 10, 2) : add(mid(pose.aN, pose.aF), 8, -6);
    parts.push(<G key="legpad"><Line x1={301} y1={120} x2={padAt[0]} y2={padAt[1]} stroke={METAL} strokeWidth={6} strokeLinecap="round" /><Ellipse cx={padAt[0]} cy={padAt[1]} rx={13} ry={9} fill={METAL_DARK} /></G>);
  }
  if (kind === 'pec-deck') {
    parts.push(<G key="deckpads"><Ellipse cx={pose.eN[0]} cy={pose.eN[1]} rx={10} ry={15} fill={METAL_DARK} /><Ellipse cx={pose.eF[0]} cy={pose.eF[1]} rx={10} ry={15} fill={METAL_DARK} /></G>);
  }
  if (kind === 'machine') {
    parts.push(<G key="handles"><Circle cx={pose.wN[0]} cy={pose.wN[1]} r={6} fill={METAL_DARK} /><Circle cx={pose.wF[0]} cy={pose.wF[1]} r={6} fill={METAL_DARK} /><Line x1={301} y1={86} x2={pose.wN[0]} y2={pose.wN[1]} stroke={METAL} strokeWidth={5} strokeLinecap="round" opacity={0.7} /></G>);
  }
  if (kind === 'calf-machine') {
    parts.push(<G key="calfpads"><Rect x={pose.sF[0] - 16} y={pose.sF[1] - 18} width={52} height={13} rx={6} fill={METAL_DARK} /></G>);
  }
  if (kind === 'ab-wheel') {
    parts.push(<G key="wheel"><Circle cx={wristMid[0]} cy={wristMid[1] + 8} r={13} fill={PLATE} /><Circle cx={wristMid[0]} cy={wristMid[1] + 8} r={5} fill={C.coral} /><Line x1={wristMid[0] - 20} y1={wristMid[1]} x2={wristMid[0] + 20} y2={wristMid[1]} stroke={METAL} strokeWidth={5} strokeLinecap="round" /></G>);
  }
  if (kind === 'landmine') {
    parts.push(<G key="lmbar"><Line x1={300} y1={216} x2={pose.wN[0]} y2={pose.wN[1]} stroke={METAL} strokeWidth={7} strokeLinecap="round" /><Circle cx={pose.wN[0]} cy={pose.wN[1]} r={15} fill={PLATE} /><Circle cx={pose.wN[0]} cy={pose.wN[1]} r={6} fill={C.coral} opacity={0.8} /></G>);
  }
  if (exercise.variant === 'weighted') {
    parts.push(
      <G key="belt">
        <Line x1={pose.hip[0]} y1={pose.hip[1] + 8} x2={pose.hip[0]} y2={pose.hip[1] + 34} stroke={HAIR} strokeWidth={4} />
        <Circle cx={pose.hip[0]} cy={pose.hip[1] + 48} r={15} fill={PLATE} />
        <Circle cx={pose.hip[0]} cy={pose.hip[1] + 48} r={6} fill={C.coral} opacity={0.8} />
      </G>,
    );
  }
  return <G>{parts}</G>;
}

export default function ExerciseAnimation({
  exercise,
  height = 250,
  staticPhase,
  showControls = true,
}: {
  exercise: ExerciseEntry;
  height?: number;
  /** When set, renders one still mid-rep pose with no animation loop. */
  staticPhase?: number;
  showControls?: boolean;
}) {
  const [phase, setPhase] = useState(staticPhase ?? 0.18);
  const [playing, setPlaying] = useState(staticPhase === undefined);
  const rafRef = useRef<number | null>(null);
  const lastRef = useRef<number | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  useEffect(() => {
    if (staticPhase !== undefined) return;
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!cancelled && reduce) { setPlaying(false); setPhase(0.3); }
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [staticPhase, exercise.id]);

  useEffect(() => {
    if (!playing || staticPhase !== undefined) return;
    const duration = patternDuration(exercise.pattern, exercise.variant);
    const tick = (now: number) => {
      if (lastRef.current === null) lastRef.current = now;
      const delta = now - lastRef.current;
      lastRef.current = now;
      // Cap frame cost: update at most every other frame worth of phase.
      setPhase((current) => (current + delta / duration) % 1);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      lastRef.current = null;
    };
  }, [playing, staticPhase, exercise.pattern, exercise.variant]);

  const pose = poseAt(exercise.pattern, phase, exercise.variant);
  const ghostPose = poseAt(exercise.pattern, phase - 0.055, exercise.variant);
  const repT = phase < 0.5 ? phase * 2 : 2 - phase * 2;
  const phaseLabel = repT < 0.18 ? 'Start position' : repT > 0.82 ? 'Peak squeeze' : phase < 0.5 ? 'Working phase' : 'Lowering slowly';

  return (
    <View style={{ gap: 6 }}>
      <View style={{ backgroundColor: C.cardInner, borderRadius: 18, overflow: 'hidden' }}>
        <Svg
          viewBox="0 0 340 260"
          width="100%"
          height={height}
          accessibilityLabel={`${exercise.name} animation. ${exercise.zones.map((zone) => ZONE_LABELS[zone]).join(' and ')} working. ${exercise.cue}`}
        >
          <EquipmentBack pose={pose} exercise={exercise} />
          {staticPhase === undefined && <Figure pose={ghostPose} exercise={exercise} ghost />}
          <Figure pose={pose} exercise={exercise} />
          <EquipmentFront pose={pose} exercise={exercise} />
        </Svg>
      </View>
      {showControls && staticPhase === undefined && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Pressable
            accessibilityLabel={playing ? `Pause ${exercise.name} animation` : `Play ${exercise.name} animation`}
            onPress={() => setPlaying(!playing)}
            style={{ backgroundColor: C.coral, borderRadius: 999, padding: 9 }}
          >
            {playing ? <Pause color={C.onAccent} size={17} /> : <Play color={C.onAccent} size={17} />}
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.text, fontWeight: '800', fontSize: 13 }}>{phaseLabel}</Text>
            <Text style={s.sub}>
              <Text style={{ color: '#FF453A', fontWeight: '800' }}>{ZONE_LABELS[exercise.zones[0]!]}</Text>
              {exercise.zones.length > 1 ? ` working · ${exercise.zones.slice(1).map((zone: MuscleZone) => ZONE_LABELS[zone]).join(' and ')} assisting` : ' working'}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}
