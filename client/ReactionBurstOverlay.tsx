import { useStableAnimatedValue } from './useStableAnimatedValue';
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useReducedMotion } from './Motion';

export interface ReactionBurstEvent {
  id: string;
  emoji: string;
}

const PARTICLE_COUNT = 20;
const SPARKLES = ['✨', '🎊', '💫'];

interface ParticleSpec {
  id: number;
  dx: number;
  peakY: number;
  endY: number;
  rotDeg: number;
  size: number;
  delay: number;
  duration: number;
  glyph: string;
}

function buildParticles(emoji: string, width: number, height: number): ParticleSpec[] {
  const spread = Math.min(width * 0.88, 360);
  return Array.from({ length: PARTICLE_COUNT }, (_, i) => {
    const t = i / (PARTICLE_COUNT - 1);
    const lane = (t - 0.5) * spread + ((i % 3) - 1) * 18;
    const isSparkle = i % 5 === 2;
    return {
      id: i,
      dx: lane,
      peakY: -(height * (0.14 + (i % 4) * 0.055)),
      endY: height * (0.42 + (i % 3) * 0.08),
      rotDeg: ((i % 2 === 0 ? 1 : -1) * (160 + (i % 5) * 65)),
      size: isSparkle ? 20 : 24 + (i % 4) * 6,
      delay: (i % 4) * 28,
      duration: 1050 + (i % 5) * 90,
      glyph: isSparkle ? SPARKLES[i % SPARKLES.length]! : emoji,
    };
  });
}

export default function ReactionBurstOverlay({
  chargingEmoji = null,
  burstEvent = null,
  onBurstDone,
}: {
  chargingEmoji?: string | null;
  burstEvent?: ReactionBurstEvent | null;
  onBurstDone?: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();

  // Charging animation
  const chargeAnim = useStableAnimatedValue(0);
  const ringPulse = useStableAnimatedValue(0);

  useEffect(() => {
    if (!chargingEmoji) {
      chargeAnim.setValue(0);
      ringPulse.setValue(0);
      return;
    }
    if (reducedMotion) {
      chargeAnim.setValue(1);
      return;
    }
    chargeAnim.setValue(0);
    const charge = Animated.timing(chargeAnim, {
      toValue: 1,
      duration: 380,
      easing: Easing.out(Easing.back(1.25)),
      useNativeDriver: true,
    });
    charge.start();

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(ringPulse, { toValue: 1, duration: 240, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(ringPulse, { toValue: 0, duration: 240, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => { charge.stop(); loop.stop(); };
  }, [chargeAnim, chargingEmoji, reducedMotion, ringPulse]);

  // Fountain burst animation
  const heroAnim = useStableAnimatedValue(0);
  const burstId = burstEvent?.id ?? null;
  const burstEmoji = burstEvent?.emoji ?? null;
  const currentBurstId = useRef(burstId);
  currentBurstId.current = burstId;
  // The quick-action overlay is charge-only, and most chat visits never
  // burst. Allocate the particle nodes on demand, then reuse them.
  const particleAnimsRef = useRef<Animated.Value[] | null>(null);
  if (burstId && burstEmoji && !reducedMotion && !particleAnimsRef.current) {
    particleAnimsRef.current = Array.from({ length: PARTICLE_COUNT }, () => new Animated.Value(0));
  }
  const particleAnims = particleAnimsRef.current;
  const particles = useMemo(
    () => (burstEmoji && !reducedMotion ? buildParticles(burstEmoji, width, height) : []),
    [burstEmoji, height, reducedMotion, width],
  );
  const specsRef = useRef(particles);
  specsRef.current = particles;
  const onBurstDoneRef = useRef(onBurstDone);
  onBurstDoneRef.current = onBurstDone;

  useEffect(() => {
    if (!burstId || !burstEmoji) return;
    heroAnim.setValue(0);
    if (!reducedMotion) particleAnims?.forEach(a => a.setValue(0));
    // Reuse the render's particle specs. Resizing does not restart a burst.
    const specs = specsRef.current;
    let alive = true;
    const animation = reducedMotion || !particleAnims
      ? Animated.sequence([
          Animated.timing(heroAnim, { toValue: 0.5, duration: 160, useNativeDriver: true }),
          Animated.timing(heroAnim, { toValue: 1, duration: 260, useNativeDriver: true }),
        ])
      : Animated.parallel([
          Animated.timing(heroAnim, {
            toValue: 1,
            duration: 480,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          ...specs.map((spec, index) =>
            Animated.timing(particleAnims[index]!, {
              toValue: 1,
              duration: spec.duration,
              delay: spec.delay,
              easing: Easing.linear,
              useNativeDriver: true,
            }),
          ),
        ]);
    animation.start(({ finished }) => {
      // A stopped burst was replaced by a newer one. Its callback must not
      // clear the newer burst halfway through.
      if (alive && finished && currentBurstId.current === burstId) onBurstDoneRef.current?.();
    });
    return () => { alive = false; animation.stop(); };
  }, [burstId, burstEmoji, heroAnim, particleAnims, reducedMotion]);

  if (!chargingEmoji && !burstEvent) return null;

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.container]}>
      {!!chargingEmoji && (
        <View style={styles.centerStage}>
          <Animated.View
            style={[
              styles.glowRing,
              {
                opacity: ringPulse.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0.85] }),
                transform: [{ scale: ringPulse.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.18] }) }],
              },
            ]}
          />
          <Animated.Text
            style={[
              styles.chargeEmoji,
              {
                opacity: chargeAnim.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.3, 1, 1] }),
                transform: [
                  { translateY: chargeAnim.interpolate({ inputRange: [0, 1], outputRange: [44, -18] }) },
                  { scale: chargeAnim.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1.9] }) },
                ],
              },
            ]}
          >
            {chargingEmoji}
          </Animated.Text>
        </View>
      )}

      {!!burstEvent && (
        <View style={styles.centerStage}>
          <Animated.Text
            style={[
              styles.heroBurstEmoji,
              {
                opacity: heroAnim.interpolate({ inputRange: [0, 0.35, 1], outputRange: [1, 0.95, 0] }),
                transform: [
                  { scale: heroAnim.interpolate({ inputRange: [0, 0.4, 1], outputRange: [1.5, 2.55, 2.9] }) },
                ],
              },
            ]}
          >
            {burstEvent.emoji}
          </Animated.Text>

          {!reducedMotion && particleAnims &&
            particles.map((spec, index) => {
              const anim = particleAnims[index]!;
              return (
                <Animated.Text
                  key={`${burstEvent.id}-${spec.id}`}
                  style={[
                    styles.particle,
                    {
                      fontSize: spec.size,
                      opacity: anim.interpolate({ inputRange: [0, 0.15, 0.78, 1], outputRange: [0, 1, 1, 0] }),
                      transform: [
                        { translateX: anim.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, spec.dx * 0.58, spec.dx] }) },
                        { translateY: anim.interpolate({ inputRange: [0, 0.34, 1], outputRange: [0, spec.peakY, spec.endY] }) },
                        { scale: anim.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.45, 1.25, 0.82] }) },
                        { rotate: anim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${spec.rotDeg}deg`] }) },
                      ],
                    },
                  ]}
                >
                  {spec.glyph}
                </Animated.Text>
              );
            })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    zIndex: 999,
    elevation: 99,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  centerStage: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '42%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  glowRing: {
    position: 'absolute',
    width: 124,
    height: 124,
    borderRadius: 62,
    backgroundColor: 'rgba(168, 85, 247, 0.24)',
    borderWidth: 2,
    borderColor: 'rgba(236, 72, 153, 0.72)',
  },
  chargeEmoji: {
    fontSize: 56,
    textAlign: 'center',
  },
  heroBurstEmoji: {
    position: 'absolute',
    fontSize: 64,
    textAlign: 'center',
  },
  particle: {
    position: 'absolute',
    textAlign: 'center',
  },
});
