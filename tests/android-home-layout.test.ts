import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Android home layout guards', () => {
  it('does not clip Android page content while scrolling', () => {
    const ui = readFileSync('client/ui.tsx', 'utf8');
    expect(ui).toContain('removeClippedSubviews={false}');
    expect(ui).toContain('elevation: 0');
  });

  it('does not force every pressable child to full height', () => {
    const motion = readFileSync('client/Motion.tsx', 'utf8');
    expect(motion).toContain('<AnimatedPressable');
    expect(motion).not.toContain("width: '100%', height: '100%', opacity");
  });

  it('keeps routine input and button in one row', () => {
    const today = readFileSync('client/screens/TodayScreen.tsx', 'utf8');
    expect(today).toContain("flexDirection: 'row', gap: 10, alignItems: 'center'");
    expect(today).toContain("width: compact ? 112 : 128");
    expect(today).toContain("rgba(255,255,255,0.20)");
  });
});

describe('Android framing guards', () => {
  it('uses translucent tint instead of native blur on Android', () => {
    const blur = readFileSync('client/GuardedBlurView.tsx', 'utf8');
    expect(blur).toContain("Platform.OS === 'android'");
    expect(blur).toContain("tier === 'card' ? 0.28");
  });
  it('does not dim the whole tab screen during navigation', () => {
    const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
    expect(layout).not.toContain('screenFade.setValue(0.35)');
    expect(layout).not.toContain('? 18 : -18');
    expect(layout).not.toContain('screenFade');
    expect(layout).not.toContain('Open notification settings');
  });
});

describe('AI Coach avatar consistency', () => {
  it('uses Orbit pfp on Social card like inside AI Coach', () => {
    const social = readFileSync('client/screens/RoomChatScreen.tsx', 'utf8');
    expect(social).toContain('<FocusGatedCoachBot volume={coachVolume} reducedMotion={reducedMotion} size={50} />');
    expect(social).not.toContain('<PixelAvatar spriteId={spriteId} size={50}');
  });
});

describe('AI Coach quick options', () => {
  it('keeps options in equal two column rows', () => {
    const coach = readFileSync('client/screens/AiChatScreen.tsx', 'utf8');
    expect(coach).toContain("flexBasis: '47%'");
    expect(coach).not.toContain("width: '48.8%'");
  });
});

describe('Android effect tone down', () => {
  it('keeps Android glow and loops lighter', () => {
    expect(readFileSync('client/AmbientGlowBackdrop.tsx', 'utf8')).toContain("Platform.OS === 'android' ? (isOled ? 0.13");
    expect(readFileSync('client/screens/RoomChatScreen.tsx', 'utf8')).not.toContain("function SocialBreathingAura");
    expect(readFileSync('client/screens/RoomChatScreen.tsx', 'utf8')).not.toContain("function StaggeredGlassRoom");
    expect(readFileSync('client/screens/TodayScreen.tsx', 'utf8')).toContain("focused && appActive && fill > 0 && !reduced && Platform.OS !== 'android'");
  });
});

describe('Chat presence dot', () => {
  it('shows green dot inside chat when active', () => {
    expect(readFileSync('shared/presenceStatus.ts', 'utf8')).toContain('showOnlineDot: true');
    expect(readFileSync('client/screens/RoomChatScreen.tsx', 'utf8')).toContain('activeRoom.members.some(member => member.online');
  });
});

describe('Meal card image generation layout', () => {
  it('keeps food row height and text width stable', () => {
    const log = readFileSync('client/screens/LogScreen.tsx', 'utf8');
    expect(log).toContain('minHeight: 72');
    expect(log).toContain("minWidth: 76, flexShrink: 0");
    expect(log).toContain('<Text numberOfLines={2} style={s.label}>{entry.name}</Text>');
  });
});
