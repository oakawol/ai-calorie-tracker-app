import React, { forwardRef } from 'react';
import Svg, {
  Circle, Defs, Ellipse, G, Path, Polygon, RadialGradient, Rect, Stop,
} from 'react-native-svg';
import {
  faceAnchors, faceLensById, type FaceGeometry, type FacePoint,
} from '../shared/faceLenses';

export type FaceLensOverlayHandle = {
  /** Render the overlay alone to a base64 PNG for the server bake. */
  toDataURL: (callback: (base64: string) => void, options?: object) => void;
};

type Props = {
  lensId: string;
  faces: FaceGeometry[];
  width: number;
  height: number;
};

const n = (value: number) => Math.round(value * 10) / 10;
const pt = (p: FacePoint) => `${n(p.x)},${n(p.y)}`;

function starPath(center: FacePoint, outer: number, inner: number): string {
  const points: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    points.push(pt({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) }));
  }
  return `M${points.join(' L')} Z`;
}

function LensArt({ lensId, face }: { lensId: string; face: FaceGeometry }) {
  const { x, y, width: w, height: h } = face.bounds;
  const a = faceAnchors(face);
  const cx = a.center.x;
  const eyeY = (a.leftEye.y + a.rightEye.y) / 2;
  const eyeSpan = Math.max(8, Math.abs(a.rightEye.x - a.leftEye.x));

  switch (lensId) {
    case 'bald-takla': {
      // Shiny scalp dome over the top of the head with side hair tufts.
      const domeTop = y - h * 0.16;
      return (
        <G>
          <Path
            d={`M${n(x + w * 0.06)},${n(y + h * 0.34)} C${n(x + w * 0.08)},${n(domeTop)} ${n(x + w * 0.92)},${n(domeTop)} ${n(x + w * 0.94)},${n(y + h * 0.34)} C${n(x + w * 0.7)},${n(y + h * 0.16)} ${n(x + w * 0.3)},${n(y + h * 0.16)} ${n(x + w * 0.06)},${n(y + h * 0.34)} Z`}
            fill="#F2C49B"
          />
          <Ellipse cx={cx - w * 0.16} cy={y - h * 0.02} rx={w * 0.2} ry={h * 0.07} fill="#FFFFFF" opacity={0.45} />
          <Path d={`M${n(x)},${n(y + h * 0.3)} q${n(-w * 0.05)},${n(h * 0.22)} ${n(w * 0.03)},${n(h * 0.34)} l${n(w * 0.09)},0 q${n(-w * 0.06)},${n(-h * 0.2)} ${n(-w * 0.02)},${n(-h * 0.34)} Z`} fill="#4A3423" />
          <Path d={`M${n(x + w)},${n(y + h * 0.3)} q${n(w * 0.05)},${n(h * 0.22)} ${n(-w * 0.03)},${n(h * 0.34)} l${n(-w * 0.09)},0 q${n(w * 0.06)},${n(-h * 0.2)} ${n(w * 0.02)},${n(-h * 0.34)} Z`} fill="#4A3423" />
        </G>
      );
    }
    case 'black-hair':
    case 'blonde-wig': {
      const main = lensId === 'black-hair' ? '#1C1A24' : '#F2D06B';
      const shade = lensId === 'black-hair' ? '#35304A' : '#D9A83C';
      const long = lensId === 'blonde-wig';
      const bottom = y + h * (long ? 1.05 : 0.62);
      return (
        <G>
          <Path
            d={`M${n(x - w * 0.1)},${n(bottom)} C${n(x - w * 0.16)},${n(y - h * 0.28)} ${n(x + w * 0.2)},${n(y - h * 0.42)} ${n(cx)},${n(y - h * 0.42)} C${n(x + w * 0.8)},${n(y - h * 0.42)} ${n(x + w * 1.16)},${n(y - h * 0.28)} ${n(x + w * 1.1)},${n(bottom)} C${n(x + w * 0.98)},${n(y + h * 0.3)} ${n(x + w * 0.92)},${n(y + h * 0.05)} ${n(x + w * 0.8)},${n(y - h * 0.02)} C${n(x + w * 0.62)},${n(y - h * 0.14)} ${n(x + w * 0.38)},${n(y - h * 0.14)} ${n(x + w * 0.2)},${n(y - h * 0.02)} C${n(x + w * 0.08)},${n(y + h * 0.05)} ${n(x + w * 0.02)},${n(y + h * 0.3)} ${n(x - w * 0.1)},${n(bottom)} Z`}
            fill={main}
          />
          <Path
            d={`M${n(x + w * 0.18)},${n(y - h * 0.3)} C${n(x + w * 0.4)},${n(y - h * 0.4)} ${n(x + w * 0.66)},${n(y - h * 0.38)} ${n(x + w * 0.82)},${n(y - h * 0.24)} C${n(x + w * 0.6)},${n(y - h * 0.3)} ${n(x + w * 0.38)},${n(y - h * 0.3)} ${n(x + w * 0.18)},${n(y - h * 0.3)} Z`}
            fill={shade}
            opacity={0.8}
          />
        </G>
      );
    }
    case 'beard': {
      const chinY = a.chin.y + h * 0.1;
      return (
        <G>
          <Path
            d={`M${n(a.leftEar.x)},${n(eyeY + h * 0.08)} C${n(x + w * 0.02)},${n(y + h * 0.86)} ${n(cx - w * 0.3)},${n(chinY)} ${n(cx)},${n(chinY)} C${n(cx + w * 0.3)},${n(chinY)} ${n(x + w * 0.98)},${n(y + h * 0.86)} ${n(a.rightEar.x)},${n(eyeY + h * 0.08)} C${n(x + w * 0.86)},${n(y + h * 0.72)} ${n(a.mouthRight.x + w * 0.06)},${n(a.mouthRight.y + h * 0.02)} ${n(cx)},${n(a.mouthBottom.y + h * 0.07)} C${n(a.mouthLeft.x - w * 0.06)},${n(a.mouthLeft.y + h * 0.02)} ${n(x + w * 0.14)},${n(y + h * 0.72)} ${n(a.leftEar.x)},${n(eyeY + h * 0.08)} Z`}
            fill="#3A2A20"
          />
          <Path
            d={`M${n(cx - w * 0.24)},${n(chinY - h * 0.12)} q${n(w * 0.24)},${n(h * 0.1)} ${n(w * 0.48)},0 q${n(-w * 0.24)},${n(h * 0.06)} ${n(-w * 0.48)},0 Z`}
            fill="#57402E"
            opacity={0.85}
          />
        </G>
      );
    }
    case 'moustache': {
      const my = (a.nose.y + a.mouthLeft.y) / 2 + h * 0.015;
      const half = Math.max(w * 0.26, Math.abs(a.mouthRight.x - a.mouthLeft.x) * 0.75);
      return (
        <Path
          d={`M${n(cx)},${n(my - h * 0.03)} C${n(cx - half * 0.4)},${n(my - h * 0.09)} ${n(cx - half)},${n(my - h * 0.05)} ${n(cx - half * 1.08)},${n(my + h * 0.05)} C${n(cx - half * 0.7)},${n(my + h * 0.1)} ${n(cx - half * 0.3)},${n(my + h * 0.07)} ${n(cx)},${n(my + h * 0.035)} C${n(cx + half * 0.3)},${n(my + h * 0.07)} ${n(cx + half * 0.7)},${n(my + h * 0.1)} ${n(cx + half * 1.08)},${n(my + h * 0.05)} C${n(cx + half)},${n(my - h * 0.05)} ${n(cx + half * 0.4)},${n(my - h * 0.09)} ${n(cx)},${n(my - h * 0.03)} Z`}
          fill="#241A14"
        />
      );
    }
    case 'glasses':
    case 'sunglasses': {
      const dark = lensId === 'sunglasses';
      const lensW = eyeSpan * 0.72;
      const lensH = dark ? eyeSpan * 0.52 : eyeSpan * 0.58;
      const frame = dark ? '#101014' : '#2E4A6B';
      const glass = dark ? '#17171F' : '#BFE3F2';
      const oneLens = (eye: FacePoint) => (
        <G key={eye.x}>
          <Rect
            x={eye.x - lensW / 2} y={eyeY - lensH / 2} width={lensW} height={lensH}
            rx={dark ? lensH * 0.42 : lensH * 0.3}
            fill={glass} fillOpacity={dark ? 0.96 : 0.28}
            stroke={frame} strokeWidth={Math.max(2.5, w * 0.022)}
          />
          {dark ? (
            <Path
              d={`M${n(eye.x - lensW * 0.34)},${n(eyeY + lensH * 0.3)} L${n(eye.x - lensW * 0.05)},${n(eyeY - lensH * 0.32)} L${n(eye.x + lensW * 0.12)},${n(eyeY - lensH * 0.32)} L${n(eye.x - lensW * 0.17)},${n(eyeY + lensH * 0.3)} Z`}
              fill="#FFFFFF" opacity={0.22}
            />
          ) : null}
        </G>
      );
      return (
        <G>
          <Path
            d={`M${n(a.leftEye.x - lensW / 2)},${n(eyeY - lensH * 0.18)} L${n(a.leftEar.x)},${n(eyeY - lensH * 0.3)} M${n(a.rightEye.x + lensW / 2)},${n(eyeY - lensH * 0.18)} L${n(a.rightEar.x)},${n(eyeY - lensH * 0.3)} M${n(a.leftEye.x + lensW / 2)},${n(eyeY - lensH * 0.22)} Q${n(cx)},${n(eyeY - lensH * 0.42)} ${n(a.rightEye.x - lensW / 2)},${n(eyeY - lensH * 0.22)}`}
            stroke={frame} strokeWidth={Math.max(2.5, w * 0.022)} fill="none" strokeLinecap="round"
          />
          {oneLens(a.leftEye)}
          {oneLens(a.rightEye)}
        </G>
      );
    }
    case 'cat-ears':
    case 'dog-ears': {
      const cat = lensId === 'cat-ears';
      const outer = cat ? '#3B2E3A' : '#7A4A26';
      const inner = cat ? '#F2A7C3' : '#A9743F';
      const earW = w * (cat ? 0.3 : 0.26);
      const earH = h * (cat ? 0.34 : 0.46);
      const leftBase = { x: x + w * 0.16, y: y + h * 0.06 };
      const rightBase = { x: x + w * 0.84, y: y + h * 0.06 };
      if (cat) {
        const ear = (base: FacePoint, dir: number) => (
          <G key={base.x}>
            <Polygon
              points={`${pt({ x: base.x - earW / 2, y: base.y })} ${pt({ x: base.x + dir * earW * 0.18, y: base.y - earH })} ${pt({ x: base.x + earW / 2, y: base.y - earH * 0.08 })}`}
              fill={outer}
            />
            <Polygon
              points={`${pt({ x: base.x - earW * 0.26, y: base.y - earH * 0.1 })} ${pt({ x: base.x + dir * earW * 0.14, y: base.y - earH * 0.72 })} ${pt({ x: base.x + earW * 0.28, y: base.y - earH * 0.14 })}`}
              fill={inner}
            />
          </G>
        );
        return <G>{ear(leftBase, -1)}{ear(rightBase, 1)}</G>;
      }
      const floppy = (base: FacePoint, dir: number) => (
        <Path
          key={base.x}
          d={`M${n(base.x)},${n(base.y - earH * 0.24)} C${n(base.x + dir * earW * 0.9)},${n(base.y - earH * 0.1)} ${n(base.x + dir * earW)},${n(base.y + earH * 0.72)} ${n(base.x + dir * earW * 0.42)},${n(base.y + earH)} C${n(base.x - dir * earW * 0.1)},${n(base.y + earH * 0.6)} ${n(base.x - dir * earW * 0.16)},${n(base.y + earH * 0.1)} ${n(base.x)},${n(base.y - earH * 0.24)} Z`}
          fill={outer}
        />
      );
      return (
        <G>
          {floppy({ x: x + w * 0.08, y: y + h * 0.12 }, -1)}
          {floppy({ x: x + w * 0.92, y: y + h * 0.12 }, 1)}
          <Ellipse cx={cx} cy={a.nose.y + h * 0.02} rx={w * 0.09} ry={h * 0.055} fill="#2A1D16" />
        </G>
      );
    }
    case 'flower-crown': {
      const colors = ['#E86AA8', '#FFC93C', '#F28BA8', '#A78BDB', '#FF8A5C', '#7FD8BE', '#E86AA8'];
      const flowers = colors.map((color, i) => {
        const t = i / (colors.length - 1);
        const fx = x + w * (0.08 + t * 0.84);
        const fy = y - h * 0.04 - Math.sin(t * Math.PI) * h * 0.14;
        const r = w * 0.075;
        const petals = [0, 1, 2, 3, 4].map((p) => {
          const angle = (Math.PI * 2 * p) / 5;
          return (
            <Circle
              key={p}
              cx={fx + r * 0.72 * Math.cos(angle)} cy={fy + r * 0.72 * Math.sin(angle)}
              r={r * 0.62} fill={color}
            />
          );
        });
        return (
          <G key={color + i}>
            {petals}
            <Circle cx={fx} cy={fy} r={r * 0.45} fill="#FFF3C4" />
          </G>
        );
      });
      return (
        <G>
          <Path
            d={`M${n(x + w * 0.04)},${n(y + h * 0.02)} Q${n(cx)},${n(y - h * 0.3)} ${n(x + w * 0.96)},${n(y + h * 0.02)}`}
            stroke="#4E7A3A" strokeWidth={Math.max(3, w * 0.03)} fill="none" strokeLinecap="round"
          />
          {flowers}
        </G>
      );
    }
    case 'cap': {
      const brimY = y + h * 0.1;
      return (
        <G>
          <Path
            d={`M${n(x - w * 0.04)},${n(brimY)} C${n(x)},${n(y - h * 0.34)} ${n(x + w)},${n(y - h * 0.34)} ${n(x + w * 1.04)},${n(brimY)} Z`}
            fill="#D64541"
          />
          <Path
            d={`M${n(cx)},${n(y - h * 0.34)} C${n(cx - w * 0.2)},${n(y - h * 0.16)} ${n(cx - w * 0.26)},${n(brimY - h * 0.06)} ${n(cx - w * 0.28)},${n(brimY)} M${n(cx)},${n(y - h * 0.34)} C${n(cx + w * 0.2)},${n(y - h * 0.16)} ${n(cx + w * 0.26)},${n(brimY - h * 0.06)} ${n(cx + w * 0.28)},${n(brimY)}`}
            stroke="#B23330" strokeWidth={Math.max(2, w * 0.016)} fill="none"
          />
          <Circle cx={cx} cy={y - h * 0.33} r={Math.max(3, w * 0.035)} fill="#B23330" />
          <Ellipse cx={cx} cy={brimY + h * 0.025} rx={w * 0.62} ry={h * 0.075} fill="#B23330" />
          <Ellipse cx={cx} cy={brimY} rx={w * 0.62} ry={h * 0.07} fill="#E0524D" />
        </G>
      );
    }
    case 'clown-nose': {
      const r = Math.max(8, w * 0.13);
      const noseY = a.nose.y - h * 0.03;
      return (
        <G>
          <Circle cx={cx} cy={noseY} r={r} fill="#E5322D" />
          <Ellipse cx={cx - r * 0.34} cy={noseY - r * 0.38} rx={r * 0.34} ry={r * 0.22} fill="#FFFFFF" opacity={0.75} />
          <Circle cx={a.leftCheek.x} cy={a.leftCheek.y} r={w * 0.085} fill="#F28BA8" opacity={0.55} />
          <Circle cx={a.rightCheek.x} cy={a.rightCheek.y} r={w * 0.085} fill="#F28BA8" opacity={0.55} />
        </G>
      );
    }
    case 'star-eyes': {
      const outer = Math.max(10, eyeSpan * 0.34);
      return (
        <G>
          <Path d={starPath(a.leftEye, outer, outer * 0.46)} fill="#FFC93C" stroke="#E39A00" strokeWidth={2} />
          <Path d={starPath(a.rightEye, outer, outer * 0.46)} fill="#FFC93C" stroke="#E39A00" strokeWidth={2} />
        </G>
      );
    }
    default:
      return null;
  }
}

/**
 * Full preview overlay. Face art is anchored to each detected face and
 * rotated by head roll. Look lenses wash the whole frame. The same
 * component renders the PNG that the server bakes into a photo, so preview
 * and result cannot drift apart.
 */
export const FaceLensOverlay = forwardRef<FaceLensOverlayHandle, Props>(
  function FaceLensOverlay({ lensId, faces, width, height }, ref) {
    const lens = faceLensById(lensId);
    if (lens.id === 'none' || width <= 0 || height <= 0) return null;
    return (
      <Svg
        ref={ref as never}
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{ position: 'absolute', left: 0, top: 0 }}
        pointerEvents="none"
      >
        {lens.id === 'dark-cinematic' ? (
          <G>
            <Defs>
              <RadialGradient id="cinema-vignette" cx="50%" cy="46%" r="72%">
                <Stop offset="0%" stopColor="#000000" stopOpacity={0} />
                <Stop offset="62%" stopColor="#05070F" stopOpacity={0.18} />
                <Stop offset="100%" stopColor="#05070F" stopOpacity={0.78} />
              </RadialGradient>
            </Defs>
            <Rect x={0} y={0} width={width} height={height} fill="#10182B" opacity={0.22} />
            <Rect x={0} y={0} width={width} height={height} fill="url(#cinema-vignette)" />
            <Rect x={0} y={0} width={width} height={height * 0.07} fill="#000000" opacity={0.88} />
            <Rect x={0} y={height * 0.93} width={width} height={height * 0.07} fill="#000000" opacity={0.88} />
          </G>
        ) : null}
        {lens.id === 'golden-glow' ? (
          <G>
            <Defs>
              <RadialGradient id="golden-glow" cx="50%" cy="38%" r="75%">
                <Stop offset="0%" stopColor="#FFD98A" stopOpacity={0.42} />
                <Stop offset="55%" stopColor="#FFB03A" stopOpacity={0.2} />
                <Stop offset="100%" stopColor="#B25E09" stopOpacity={0.34} />
              </RadialGradient>
            </Defs>
            <Rect x={0} y={0} width={width} height={height} fill="url(#golden-glow)" />
            {faces.map((face, index) => (
              <Ellipse
                key={index}
                cx={face.bounds.x + face.bounds.width / 2}
                cy={face.bounds.y + face.bounds.height / 2}
                rx={face.bounds.width * 0.78}
                ry={face.bounds.height * 0.72}
                fill="#FFCE7A"
                opacity={0.16}
              />
            ))}
          </G>
        ) : null}
        {lens.kind === 'face'
          ? faces.map((face, index) => {
              const cx = face.bounds.x + face.bounds.width / 2;
              const cy = face.bounds.y + face.bounds.height / 2;
              return (
                <G key={index} transform={`rotate(${n(face.rollAngle)} ${n(cx)} ${n(cy)})`}>
                  <LensArt lensId={lens.id} face={face} />
                </G>
              );
            })
          : null}
      </Svg>
    );
  },
);
