import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  Pressable,
  Text,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import { usePathname } from 'expo-router';
import PixelAvatar from '../../client/PixelAvatar';
import { useUserPixelSprite } from '../../client/PixelAvatarPicker';
import { useNutrition } from '../store';
import { useAppTheme } from '../theme/ThemeContext';
import { firstNameFrom } from '../../shared/name';
import { hapticCompanionAlert } from '../utils/haptics';
import {
  companionIntroDurationMs,
  formatCompanionReturnLine,
  isCompanionIntroScene,
  isCompanionReturnLine,
  pickCompanionIntroScene,
  pickCompanionReturnLine,
  shouldReplayCompanionIntro,
  type CompanionIntroScene,
} from '../../shared/companionIntro';

const LAST_SCENE_KEY = 'reshape.companion.intro.lastScene.v1';
const LAST_LINE_KEY = 'reshape.companion.intro.lastLine.v1';
const CAPTIONS: Record<CompanionIntroScene, string> = {
  sleepWake: 'Time to wake up',
  sleepStay: 'Still sleepy',
  laptop: 'Checking your day',
  gaming: 'Quick game break',
  eating: 'Snack time',
  stretching: 'Big stretch',
  waving: 'Hello again',
  reading: 'One more page',
  watering: 'Watering the plant',
  fishing: 'Gone fishing',
  cooking: 'Cooking something cozy',
};

type CompanionIntroGate = {
  splashDone: boolean;
  markSplashDone: () => void;
};

const CompanionIntroGateContext = createContext<CompanionIntroGate>({
  splashDone: false,
  markSplashDone: () => undefined,
});

export function CompanionIntroProvider({ children }: { children: React.ReactNode }) {
  const [splashDone, setSplashDone] = useState(false);
  const markSplashDone = useCallback(() => setSplashDone(true), []);
  const value = useMemo(() => ({ splashDone, markSplashDone }), [markSplashDone, splashDone]);
  return (
    <CompanionIntroGateContext.Provider value={value}>
      {children}
    </CompanionIntroGateContext.Provider>
  );
}

export function useCompanionIntroGate() {
  return useContext(CompanionIntroGateContext);
}

type Anim = Animated.Value;
type Spin = Animated.AnimatedInterpolation<string>;

// Small original props drawn with plain views. Props move around the chosen
// sprite. The sprite itself never shakes. Arms turn from a fixed shoulder.
function Sparkle({ osc, style }: { osc: Anim; style: ViewStyle }) {
  return (
    <Animated.View
      pointerEvents="none"
      style={[{
        position: 'absolute',
        width: 9,
        height: 9,
        borderRadius: 2,
        backgroundColor: '#F5B841',
        opacity: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.25, 1, 0.25] }),
        transform: [
          { rotate: osc.interpolate({ inputRange: [0, 1], outputRange: ['12deg', '58deg'] }) },
          { scale: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.7, 1.15, 0.7] }) },
        ],
      }, style]}
    />
  );
}

function Steam({ osc, left, bottom, shift = 0 }: { osc: Anim; left: number; bottom: number; shift?: number }) {
  const start = Math.min(0.6, shift);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left,
        bottom,
        width: 7,
        height: 18,
        borderRadius: 999,
        backgroundColor: 'rgba(138,90,43,0.35)',
        opacity: osc.interpolate({ inputRange: [start, start + 0.2, 1], outputRange: [0, 0.85, 0] }),
        transform: [{
          translateY: osc.interpolate({ inputRange: [start, 1], outputRange: [4, -16] }),
        }],
      }}
    />
  );
}

function Arm({ rotate, left }: { rotate: Spin; left: number }) {
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left,
        bottom: 76,
        width: 13,
        height: 50,
        borderRadius: 7,
        backgroundColor: '#8A5A2B',
        transformOrigin: '50% 100%',
        transform: [{ rotate }],
      }}
    >
      <View style={{
        position: 'absolute', top: -7, left: 0, width: 13, height: 13,
        borderRadius: 999, backgroundColor: '#E8B98A',
        borderWidth: 1.5, borderColor: '#8A5A2B',
      }} />
    </Animated.View>
  );
}

function SleepProps({ scene, phase, osc }: { scene: CompanionIntroScene; phase: Anim; osc: Anim }) {
  const waking = scene === 'sleepWake';
  return (
    <>
      <View style={{
        position: 'absolute', left: 2, bottom: 34, width: 84, height: 32,
        borderRadius: 16, backgroundColor: '#FFFDF4',
        borderWidth: 2, borderColor: '#E3C98F',
      }} />
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute', right: 22, top: 14, width: 34, height: 34,
          borderRadius: 999,
          backgroundColor: waking ? '#F5B841' : '#E8DCC0',
          borderWidth: 2, borderColor: '#8A5A2B',
          opacity: waking
            ? phase.interpolate({ inputRange: [0, 0.55, 0.85, 1], outputRange: [0.35, 0.35, 1, 1] })
            : 0.9,
          transform: [{
            translateY: waking
              ? phase.interpolate({ inputRange: [0, 0.55, 0.9, 1], outputRange: [16, 16, 0, 0] })
              : 6,
          }],
        }}
      />
      <Animated.Text
        pointerEvents="none"
        style={{
          position: 'absolute', left: 118, top: 22,
          color: '#8A5A2B', fontSize: 22, fontWeight: '900',
          opacity: waking
            ? phase.interpolate({ inputRange: [0, 0.5, 0.68, 1], outputRange: [1, 1, 0, 0] })
            : osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.45, 1, 0.45] }),
          transform: [{
            translateY: osc.interpolate({ inputRange: [0, 1], outputRange: [5, -7] }),
          }],
        }}
      >
        Z z
      </Animated.Text>
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute', left: 6, bottom: 18, width: 132, height: 54,
          borderRadius: 22, backgroundColor: '#3E7C6B',
          borderWidth: 2, borderColor: '#2C5A4E', overflow: 'hidden',
          opacity: waking
            ? phase.interpolate({ inputRange: [0, 0.58, 0.82, 1], outputRange: [1, 1, 0, 0] })
            : 1,
          transform: [{
            translateY: waking
              ? phase.interpolate({ inputRange: [0, 0.58, 0.85, 1], outputRange: [0, 0, 42, 42] })
              : osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -2.5, 0] }),
          }],
        }}
      >
        <View style={{ height: 9, backgroundColor: '#F5B841', marginTop: 10 }} />
        <View style={{ height: 7, backgroundColor: '#FFF1CF', marginTop: 8 }} />
      </Animated.View>
    </>
  );
}

function AlertReaction({ alert }: { alert: Anim }) {
  const earLift = alert.interpolate({ inputRange: [0, 0.45, 1], outputRange: [8, -7, -3] });
  const eyeScale = alert.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0.35, 1.22, 1] });
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: 150, height: 150, opacity: alert }}>
      <Animated.View style={{
        position: 'absolute', left: 34, top: 18, width: 0, height: 0,
        borderLeftWidth: 13, borderRightWidth: 13, borderBottomWidth: 30,
        borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: '#8A5A2B',
        transform: [{ translateY: earLift }, { rotate: '-18deg' }],
      }} />
      <Animated.View style={{
        position: 'absolute', left: 88, top: 18, width: 0, height: 0,
        borderLeftWidth: 13, borderRightWidth: 13, borderBottomWidth: 30,
        borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: '#8A5A2B',
        transform: [{ translateY: earLift }, { rotate: '18deg' }],
      }} />
      {[43, 79].map(left => (
        <Animated.View key={left} style={{
          position: 'absolute', left, top: 67, width: 22, height: 27,
          borderRadius: 999, backgroundColor: '#FFFDF4',
          borderWidth: 2.5, borderColor: '#3B2412',
          alignItems: 'center', justifyContent: 'center',
          transform: [{ scale: eyeScale }],
        }}>
          <View style={{ width: 8, height: 11, borderRadius: 999, backgroundColor: '#3B2412' }} />
        </Animated.View>
      ))}
      <Animated.Text style={{
        position: 'absolute', left: 112, top: 8,
        color: '#E4572E', fontSize: 34, fontWeight: '900',
        transform: [
          { translateY: alert.interpolate({ inputRange: [0, 0.45, 1], outputRange: [12, -8, -2] }) },
          { rotate: alert.interpolate({ inputRange: [0, 0.45, 1], outputRange: ['-10deg', '8deg', '0deg'] }) },
          { scale: alert.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0.55, 1.25, 1] }) },
        ],
      }}>
        !!!
      </Animated.Text>
    </Animated.View>
  );
}

function SceneProps({ scene, phase, osc }: { scene: CompanionIntroScene; phase: Anim; osc: Anim }) {
  if (scene === 'sleepWake' || scene === 'sleepStay') {
    return <SleepProps scene={scene} phase={phase} osc={osc} />;
  }
  if (scene === 'laptop') {
    return (
      <>
        <Animated.Text
          pointerEvents="none"
          style={{
            position: 'absolute', left: 138, top: 30,
            color: '#3E7C6B', fontSize: 19, fontWeight: '900',
            opacity: osc.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 0] }),
            transform: [{ translateY: osc.interpolate({ inputRange: [0, 1], outputRange: [10, -14] }) }],
          }}
        >
          {'</>'}
        </Animated.Text>
        <Sparkle osc={osc} style={{ right: 26, top: 66 }} />
        <View style={{
          position: 'absolute', right: 16, bottom: 24, width: 30, height: 26,
          borderRadius: 7, backgroundColor: '#FFFDF4',
          borderWidth: 2, borderColor: '#8A5A2B',
        }}>
          <View style={{ height: 7, borderTopLeftRadius: 5, borderTopRightRadius: 5, backgroundColor: '#B5651D' }} />
        </View>
        <Steam osc={osc} left={174} bottom={54} />
        <Steam osc={osc} left={186} bottom={54} shift={0.3} />
      </>
    );
  }
  if (scene === 'gaming') {
    return (
      <>
        <Sparkle osc={osc} style={{ left: 128, top: 34 }} />
        <Sparkle osc={osc} style={{ right: 20, top: 58 }} />
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute', left: 34, bottom: 34, width: 82, height: 46,
            borderRadius: 23, backgroundColor: '#374151',
            borderWidth: 2, borderColor: '#1F2937',
            transformOrigin: '50% 50%',
            transform: [{ rotate: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-6deg', '6deg', '-6deg'] }) }],
          }}
        >
          <View style={{ position: 'absolute', left: 14, top: 19, width: 20, height: 7, borderRadius: 3, backgroundColor: '#F5B841' }} />
          <View style={{ position: 'absolute', left: 20, top: 12, width: 7, height: 20, borderRadius: 3, backgroundColor: '#F5B841' }} />
          <View style={{ position: 'absolute', right: 12, top: 10, width: 10, height: 10, borderRadius: 999, backgroundColor: '#E4572E' }} />
          <View style={{ position: 'absolute', right: 26, top: 22, width: 10, height: 10, borderRadius: 999, backgroundColor: '#3E7C6B' }} />
          <View style={{ position: 'absolute', right: 10, top: 27, width: 10, height: 10, borderRadius: 999, backgroundColor: '#7DD3FC' }} />
        </Animated.View>
      </>
    );
  }
  if (scene === 'eating') {
    return (
      <>
        <Steam osc={osc} left={58} bottom={78} />
        <Steam osc={osc} left={76} bottom={78} shift={0.35} />
        <View style={{
          position: 'absolute', left: 132, bottom: 22, width: 30, height: 30,
          borderRadius: 999, backgroundColor: '#C93B2E',
          borderWidth: 2, borderColor: '#8E241B',
        }}>
          <View style={{ position: 'absolute', left: 13, top: -8, width: 4, height: 10, borderRadius: 2, backgroundColor: '#5B3A1E' }} />
          <View style={{
            position: 'absolute', left: 17, top: -8, width: 14, height: 8,
            borderRadius: 999, backgroundColor: '#3E7C6B',
            transform: [{ rotate: '-24deg' }],
          }} />
        </View>
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute', left: 96, bottom: 52, width: 7, height: 44,
            borderRadius: 4, backgroundColor: '#9CA3AF',
            transformOrigin: '50% 100%',
            transform: [{ rotate: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['24deg', '-16deg', '24deg'] }) }],
          }}
        >
          <View style={{
            position: 'absolute', top: -12, left: -5, width: 17, height: 15,
            borderRadius: 999, backgroundColor: '#D1D5DB',
            borderWidth: 1.5, borderColor: '#6B7280',
          }} />
        </Animated.View>
        <View style={{
          position: 'absolute', left: 34, bottom: 38, width: 78, height: 36,
          borderBottomLeftRadius: 39, borderBottomRightRadius: 39,
          borderTopLeftRadius: 10, borderTopRightRadius: 10,
          backgroundColor: '#3E7C6B', borderWidth: 2, borderColor: '#2C5A4E',
          overflow: 'hidden',
        }}>
          <View style={{ height: 11, backgroundColor: '#F2C14E' }} />
          <View style={{ height: 5, backgroundColor: '#FFF1CF', marginTop: 7 }} />
        </View>
      </>
    );
  }
  if (scene === 'stretching') {
    return (
      <>
        <Arm left={44} rotate={phase.interpolate({ inputRange: [0, 0.45, 0.8, 1], outputRange: ['14deg', '-42deg', '-36deg', '-30deg'] })} />
        <Arm left={88} rotate={phase.interpolate({ inputRange: [0, 0.45, 0.8, 1], outputRange: ['-14deg', '42deg', '36deg', '30deg'] })} />
        <Sparkle osc={osc} style={{ left: 126, top: 30 }} />
        <Sparkle osc={osc} style={{ right: 24, top: 70 }} />
        <View style={{
          position: 'absolute', right: 18, top: 16, width: 30, height: 30,
          borderRadius: 999, backgroundColor: '#F5B841',
          borderWidth: 2, borderColor: '#8A5A2B',
        }} />
      </>
    );
  }
  if (scene === 'waving') {
    return (
      <>
        <Arm left={88} rotate={osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['18deg', '52deg', '18deg'] })} />
        <Sparkle osc={osc} style={{ left: 132, top: 28 }} />
        <Sparkle osc={osc} style={{ right: 22, top: 62 }} />
        <Sparkle osc={osc} style={{ left: 150, top: 88 }} />
      </>
    );
  }
  if (scene === 'reading') {
    return (
      <>
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute', right: 14, top: 18, width: 44, height: 44,
            borderRadius: 999, backgroundColor: 'rgba(245,184,65,0.4)',
            opacity: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.55, 1, 0.55] }),
            transform: [{ scale: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.92, 1.08, 0.92] }) }],
          }}
        />
        <View style={{
          position: 'absolute', right: 30, top: 30, width: 14, height: 14,
          borderRadius: 999, backgroundColor: '#F5B841',
          borderWidth: 2, borderColor: '#8A5A2B',
        }} />
        <View style={{
          position: 'absolute', left: 28, bottom: 30, width: 92, height: 56,
          borderRadius: 9, backgroundColor: '#8E4A2F',
          borderWidth: 2, borderColor: '#5B3A1E', flexDirection: 'row', padding: 5,
        }}>
          <View style={{ flex: 1, backgroundColor: '#FFF8E7', borderTopLeftRadius: 6, borderBottomLeftRadius: 6, padding: 7, gap: 6 }}>
            <View style={{ height: 4, borderRadius: 2, backgroundColor: '#C9A86A' }} />
            <View style={{ height: 4, borderRadius: 2, backgroundColor: '#C9A86A', width: '78%' }} />
            <View style={{ height: 4, borderRadius: 2, backgroundColor: '#C9A86A', width: '88%' }} />
          </View>
          <View style={{ flex: 1, backgroundColor: '#FFF1CF', borderTopRightRadius: 6, borderBottomRightRadius: 6, padding: 7, gap: 6 }}>
            <View style={{ height: 4, borderRadius: 2, backgroundColor: '#C9A86A', width: '84%' }} />
            <View style={{ height: 4, borderRadius: 2, backgroundColor: '#C9A86A' }} />
            <View style={{ height: 4, borderRadius: 2, backgroundColor: '#C9A86A', width: '72%' }} />
          </View>
        </View>
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute', left: 74, bottom: 35, width: 40, height: 46,
            borderTopRightRadius: 6, borderBottomRightRadius: 6,
            backgroundColor: 'rgba(255,248,231,0.92)',
            borderWidth: 1, borderColor: '#E3C98F',
            transformOrigin: '0% 100%',
            transform: [{ rotate: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['0deg', '-13deg', '0deg'] }) }],
          }}
        />
      </>
    );
  }
  if (scene === 'watering') {
    return (
      <>
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute', right: 18, bottom: 66, width: 52, height: 52,
            transformOrigin: '50% 100%',
            transform: [{ rotate: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-4deg', '4deg', '-4deg'] }) }],
          }}
        >
          <View style={{ position: 'absolute', left: 24, bottom: 0, width: 5, height: 34, borderRadius: 3, backgroundColor: '#2C5A4E' }} />
          <View style={{
            position: 'absolute', left: 2, top: 8, width: 28, height: 15,
            borderRadius: 999, backgroundColor: '#3E7C6B',
            transform: [{ rotate: '-28deg' }],
          }} />
          <View style={{
            position: 'absolute', right: 0, top: 4, width: 30, height: 16,
            borderRadius: 999, backgroundColor: '#4C9A82',
            transform: [{ rotate: '24deg' }],
          }} />
          <View style={{
            position: 'absolute', left: 15, top: 0, width: 22, height: 24,
            borderRadius: 999, backgroundColor: '#57B08D',
          }} />
        </Animated.View>
        <View style={{
          position: 'absolute', right: 20, bottom: 20, width: 50, height: 44,
          borderTopLeftRadius: 8, borderTopRightRadius: 8,
          borderBottomLeftRadius: 14, borderBottomRightRadius: 14,
          backgroundColor: '#B5651D', borderWidth: 2, borderColor: '#7C4A21',
          overflow: 'hidden',
        }}>
          <View style={{ height: 10, backgroundColor: '#8E4A2F' }} />
        </View>
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute', left: 104, bottom: 78, width: 46, height: 34,
            borderRadius: 10, backgroundColor: '#7DD3FC',
            borderWidth: 2, borderColor: '#3E7C9B',
            transformOrigin: '88% 18%',
            transform: [{ rotate: phase.interpolate({ inputRange: [0, 0.3, 0.75, 1], outputRange: ['0deg', '-24deg', '-24deg', '-6deg'] }) }],
          }}
        >
          <View style={{
            position: 'absolute', right: -20, top: 8, width: 24, height: 8,
            borderRadius: 4, backgroundColor: '#3E7C9B',
            transform: [{ rotate: '28deg' }],
          }} />
          <View style={{
            position: 'absolute', left: 8, top: -11, width: 26, height: 14,
            borderTopLeftRadius: 13, borderTopRightRadius: 13,
            borderWidth: 4, borderBottomWidth: 0, borderColor: '#3E7C9B',
          }} />
        </Animated.View>
        {[0, 0.3, 0.55].map(shift => (
          <Animated.View
            key={shift}
            pointerEvents="none"
            style={{
              position: 'absolute', left: 158 + shift * 22, bottom: 104,
              width: 6, height: 10, borderRadius: 999, backgroundColor: '#38BDF8',
              opacity: osc.interpolate({
                inputRange: [shift, Math.min(0.92, shift + 0.18), 1],
                outputRange: [0, 1, 0],
              }),
              transform: [{
                translateY: osc.interpolate({ inputRange: [shift, 1], outputRange: [0, 36] }),
              }],
            }}
          />
        ))}
      </>
    );
  }
  if (scene === 'fishing') {
    return (
      <>
        <View style={{
          position: 'absolute', right: 4, bottom: 16, width: 104, height: 28,
          borderRadius: 999, backgroundColor: '#7DD3FC',
          borderWidth: 2, borderColor: '#3E7C9B',
        }} />
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute', right: 2, bottom: 20, width: 44, height: 13,
            borderRadius: 999, borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)',
            opacity: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.9, 0.25, 0.9] }),
            transform: [{ scale: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.75, 1.2, 0.75] }) }],
          }}
        />
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute', left: 86, bottom: 88, width: 118, height: 6,
            borderRadius: 3, backgroundColor: '#8A5A2B',
            transformOrigin: '0% 50%',
            transform: [{ rotate: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-31deg', '-24deg', '-31deg'] }) }],
          }}
        />
        <View style={{
          position: 'absolute', right: 21, bottom: 42, width: 2, height: 104,
          backgroundColor: 'rgba(90,70,50,0.55)',
        }} />
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute', right: 15, bottom: 36, width: 14, height: 14,
            borderRadius: 999, backgroundColor: '#E4572E',
            borderWidth: 2, borderColor: '#FFF8E7',
            transform: [{ translateY: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -6, 0] }) }],
          }}
        />
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute', right: 66, bottom: 34, width: 34, height: 17,
            borderRadius: 999, backgroundColor: '#F2C14E',
            borderWidth: 2, borderColor: '#B5651D',
            opacity: phase.interpolate({ inputRange: [0, 0.35, 0.5, 0.8, 1], outputRange: [0, 0, 1, 1, 0] }),
            transform: [
              { translateY: phase.interpolate({ inputRange: [0, 0.45, 0.68, 0.9, 1], outputRange: [8, 8, -26, 4, 8] }) },
              { rotate: phase.interpolate({ inputRange: [0, 0.5, 0.75, 1], outputRange: ['-24deg', '-24deg', '18deg', '24deg'] }) },
            ],
          }}
        >
          <View style={{
            position: 'absolute', left: -9, top: 1, width: 13, height: 13,
            backgroundColor: '#E4572E', transform: [{ rotate: '45deg' }],
          }} />
          <View style={{
            position: 'absolute', right: 6, top: 4, width: 5, height: 5,
            borderRadius: 999, backgroundColor: '#3B2412',
          }} />
        </Animated.View>
      </>
    );
  }
  return (
    <>
      <Steam osc={osc} left={128} bottom={92} />
      <Steam osc={osc} left={150} bottom={92} shift={0.35} />
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute', left: 128, bottom: 18, width: 18, height: 18,
          backgroundColor: '#E4572E',
          transformOrigin: '50% 100%',
          transform: [
            { rotate: '45deg' },
            { scale: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.8, 1.18, 0.8] }) },
          ],
        }}
      />
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute', left: 158, bottom: 18, width: 15, height: 15,
          backgroundColor: '#F5B841',
          transformOrigin: '50% 100%',
          transform: [
            { rotate: '45deg' },
            { scale: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1.15, 0.78, 1.15] }) },
          ],
        }}
      />
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute', left: 140, bottom: 56, width: 7, height: 50,
          borderRadius: 4, backgroundColor: '#B5651D',
          transformOrigin: '50% 100%',
          transform: [{ rotate: osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-22deg', '22deg', '-22deg'] }) }],
        }}
      >
        <View style={{
          position: 'absolute', top: -13, left: -6, width: 19, height: 17,
          borderRadius: 999, backgroundColor: '#D99A4E',
          borderWidth: 1.5, borderColor: '#8A5A2B',
        }} />
      </Animated.View>
      <View style={{
        position: 'absolute', left: 102, bottom: 30, width: 88, height: 52,
        borderTopLeftRadius: 12, borderTopRightRadius: 12,
        borderBottomLeftRadius: 22, borderBottomRightRadius: 22,
        backgroundColor: '#4B5563', borderWidth: 2, borderColor: '#1F2937',
        overflow: 'hidden',
      }}>
        <View style={{ height: 13, backgroundColor: '#F2C14E' }} />
        <View style={{ flexDirection: 'row', gap: 7, paddingHorizontal: 12, paddingTop: 8 }}>
          <View style={{ width: 11, height: 11, borderRadius: 999, backgroundColor: '#E4572E' }} />
          <View style={{ width: 11, height: 11, borderRadius: 999, backgroundColor: '#57B08D' }} />
          <View style={{ width: 11, height: 11, borderRadius: 999, backgroundColor: '#FFF1CF' }} />
        </View>
      </View>
    </>
  );
}

// Home scene below the greeting. It plays once for five seconds and then
// leaves fully. A long foreground return may play a fresh scene. Plain
// navigation never starts it. Only the strip itself takes touches.
export function CompanionIntro() {
  const { splashDone } = useCompanionIntroGate();
  const pathname = usePathname();
  const n = useNutrition();
  const { colors } = useAppTheme();
  const { width: windowWidth } = useWindowDimensions();
  const { spriteId } = useUserPixelSprite(n.user?.id ?? n.profile.displayName, n.profile.avatarId);
  const firstName = firstNameFrom(n.profile.displayName);
  const eligible = pathname === '/';

  const [scene, setScene] = useState<CompanionIntroScene | null>(null);
  const [returnLine, setReturnLine] = useState('Oh you are back!!!!');
  const [reducedMotion, setReducedMotion] = useState(false);
  const phase = useRef(new Animated.Value(0)).current;
  const osc = useRef(new Animated.Value(0)).current;
  const shell = useRef(new Animated.Value(0)).current;
  const alert = useRef(new Animated.Value(0)).current;
  const showingRef = useRef(false);
  const initialPendingRef = useRef(true);
  const backgroundedAtRef = useRef<number | null>(null);
  const lastSceneRef = useRef<CompanionIntroScene | null>(null);
  const lastLineRef = useRef<string | null>(null);
  const lastSceneLoadedRef = useRef<Promise<void> | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (mounted) {
        reducedMotionRef.current = value;
        setReducedMotion(value);
      }
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      reducedMotionRef.current = value;
      setReducedMotion(value);
    });
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  const hide = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = null;
    if (!showingRef.current) return;
    showingRef.current = false;
    Animated.timing(shell, {
      toValue: 0,
      duration: reducedMotionRef.current ? 180 : 450,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: false,
    }).start(() => {
      phase.stopAnimation();
      osc.stopAnimation();
      setScene(null);
    });
  }, [osc, phase, shell]);

  const show = useCallback(() => {
    if (showingRef.current) return;
    showingRef.current = true;
    if (!lastSceneLoadedRef.current) {
      lastSceneLoadedRef.current = AsyncStorage.multiGet([LAST_SCENE_KEY, LAST_LINE_KEY]).then(entries => {
        const savedScene = entries[0]?.[1];
        const savedLine = entries[1]?.[1];
        if (isCompanionIntroScene(savedScene)) lastSceneRef.current = savedScene;
        if (isCompanionReturnLine(savedLine)) lastLineRef.current = savedLine;
      }).catch(() => undefined);
    }
    void lastSceneLoadedRef.current.then(() => {
      if (!showingRef.current) return;
      const next = pickCompanionIntroScene(lastSceneRef.current);
      const nextLine = pickCompanionReturnLine(lastLineRef.current, new Date().getHours());
      lastSceneRef.current = next;
      lastLineRef.current = nextLine;
      void AsyncStorage.multiSet([[LAST_SCENE_KEY, next], [LAST_LINE_KEY, nextLine]]).catch(() => undefined);
      setReturnLine(formatCompanionReturnLine(nextLine, firstName));
      setScene(next);
    });
  }, [firstName]);

  useEffect(() => {
    if (!splashDone || !n.ready || !eligible || !initialPendingRef.current) return;
    const timer = setTimeout(() => {
      initialPendingRef.current = false;
      show();
    }, 280);
    return () => clearTimeout(timer);
  }, [eligible, n.ready, show, splashDone]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background' || state === 'inactive') {
        if (backgroundedAtRef.current === null) backgroundedAtRef.current = Date.now();
        return;
      }
      if (state !== 'active') return;
      const awaySince = backgroundedAtRef.current;
      backgroundedAtRef.current = null;
      if (!splashDone || !n.ready || !eligible) return;
      if (shouldReplayCompanionIntro(awaySince, Date.now())) show();
    });
    return () => subscription.remove();
  }, [eligible, n.ready, show, splashDone]);

  useEffect(() => {
    if (!scene) return;
    shell.setValue(0);
    Animated.timing(shell, {
      toValue: 1,
      duration: reducedMotion ? 180 : 450,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
    alert.setValue(0);
    void hapticCompanionAlert();
    Animated.sequence([
      Animated.timing(alert, {
        toValue: 1,
        duration: reducedMotion ? 160 : 300,
        easing: Easing.out(Easing.back(2.2)),
        useNativeDriver: true,
      }),
      Animated.delay(reducedMotion ? 520 : 620),
      Animated.timing(alert, {
        toValue: 0,
        duration: reducedMotion ? 220 : 360,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
    const visibleMs = companionIntroDurationMs(reducedMotion);
    const exitMs = reducedMotion ? 180 : 450;
    hideTimer.current = setTimeout(hide, Math.max(0, visibleMs - exitMs));
    if (reducedMotion) {
      phase.setValue(0.55);
      osc.setValue(0.5);
      return () => {
        if (hideTimer.current) clearTimeout(hideTimer.current);
      };
    }
    phase.setValue(0);
    osc.setValue(0);
    Animated.timing(phase, {
      toValue: 1,
      duration: visibleMs,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start();
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(osc, { toValue: 1, duration: 430, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(osc, { toValue: 0, duration: 430, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => {
      loop.stop();
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [alert, hide, osc, phase, reducedMotion, scene, shell]);

  useEffect(() => () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
  }, []);

  if (!scene || !eligible || !n.ready) return null;

  const caption = returnLine;
  const activityCaption = CAPTIONS[scene];
  const sleeping = scene === 'sleepWake' || scene === 'sleepStay';
  const spriteTilt = scene === 'sleepWake'
    ? phase.interpolate({ inputRange: [0, 0.58, 0.85, 1], outputRange: ['-7deg', '-7deg', '0deg', '0deg'] })
    : scene === 'sleepStay'
      ? osc.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-7deg', '-5.5deg', '-7deg'] })
      : '0deg';
  const stripHeight = shell.interpolate({ inputRange: [0, 1], outputRange: [0, 188] });
  const stripMargin = shell.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] });
  const cardShift = shell.interpolate({ inputRange: [0, 1], outputRange: [-10, 0] });

  return (
    <Animated.View
      pointerEvents="box-none"
      style={{
        height: stripHeight,
        marginTop: stripMargin,
        marginBottom: stripMargin,
        opacity: shell,
        overflow: 'hidden',
        transform: [{ translateY: cardShift }],
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${caption}. Tap to skip`}
        onPress={hide}
        style={{
          height: 188,
          width: '100%',
          borderRadius: 24,
          backgroundColor: colors.card,
          borderWidth: 2,
          borderColor: '#8A5A2B',
          padding: 8,
          flexDirection: 'row',
          alignItems: 'stretch',
          gap: 8,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 6 },
          shadowOpacity: 0.22,
          shadowRadius: 10,
          elevation: 7,
        }}
      >
        <View style={{
          flex: 1,
          minWidth: 0,
          borderRadius: 17,
          backgroundColor: '#FFF3D6',
          overflow: 'hidden',
        }}>
          <View style={{
            position: 'absolute',
            left: 0,
            bottom: 0,
            width: 220,
            height: 172,
            transformOrigin: '0% 100%',
            transform: [{ scale: Math.max(0.78, Math.min(1, (windowWidth - 142) / 220)) }],
          }}>
          <View style={{
            position: 'absolute', left: 18, top: 16, width: 104, height: 104,
            borderRadius: 999, backgroundColor: 'rgba(245,184,65,0.22)',
          }} />
          <View style={{
            position: 'absolute', left: 10, right: 10, bottom: 12, height: 22,
            borderRadius: 999, backgroundColor: 'rgba(138,90,43,0.18)',
          }} />
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute', left: 12, bottom: 24, width: 120, height: 120,
              transformOrigin: '50% 100%',
              transform: [
                { rotate: spriteTilt },
                { translateY: alert.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, -19, -5] }) },
                { scale: alert.interpolate({ inputRange: [0, 0.45, 1], outputRange: [1, 1.09, 1.03] }) },
              ],
            }}
          >
            <PixelAvatar
              spriteId={spriteId}
              seed={firstName || 'reshape buddy'}
              size={120}
              pose={scene === 'laptop' ? 'sitting' : 'standing'}
              breathing={false}
              bare
              interactive={false}
            />
            <AlertReaction alert={alert} />
          </Animated.View>
          <SceneProps scene={scene} phase={phase} osc={osc} />
          {sleeping ? null : <Sparkle osc={osc} style={{ left: 16, top: 18 }} />}
          </View>
        </View>
        <View style={{
          width: windowWidth < 360 ? 82 : 104,
          borderRadius: 17,
          backgroundColor: 'rgba(255,243,214,0.14)',
          borderWidth: 1,
          borderColor: 'rgba(138,90,43,0.35)',
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 8,
          gap: 8,
        }}>
          <Text style={{
            color: colors.text,
            fontSize: 15,
            lineHeight: 19,
            fontWeight: '900',
            textAlign: 'center',
          }}>
            {caption}
          </Text>
          <Text style={{
            color: colors.muted,
            fontSize: 11,
            lineHeight: 14,
            fontWeight: '800',
            textAlign: 'center',
          }}>
            {activityCaption}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}
