import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('chat composer Rive icons', () => {
  it('bundles the supplied message input Rive file', () => {
    const data = fs.readFileSync(path.join(root, 'assets/rive/message-input.riv'));
    expect(data.subarray(0, 4).toString('ascii')).toBe('RIVE');
    expect(data.length).toBeGreaterThan(100 * 1024);
  });

  it('maps clip trash mic send and waveform artboards', () => {
    const icon = read('client/ChatComposerRiveIcon.tsx');
    expect(icon).toContain("clip: { artboard: 'Ico left'");
    expect(icon).toContain("trash: { artboard: 'Ico left', stateMachine: 'Ico left', trigger: 'Left click' }");
    expect(icon).toContain("mic: { artboard: 'Ico right'");
    expect(icon).toContain("send: { artboard: 'Ico right', stateMachine: 'State Machine 1', trigger: 'Activation message' }");
    expect(icon).toContain("waveform: { artboard: 'Voice lines'");
    expect(icon).toContain('if (!hasRiveNativePlayer()) return <>{fallback}</>;');
  });

  it('fires state machine triggers safely with static fallback', () => {
    const player = read('client/RivePlayer.tsx');
    expect(player).toContain('viewRef.current?.triggerInput?.(triggerName)');
    expect(player).toContain('setTriggerFailed(true)');
    expect(player).toContain('if (failed || triggerFailed) return <>{fallback}</>;');
  });

  it('keeps the native composer and wires every Rive moment', () => {
    const screen = read('client/screens/RoomChatScreen.tsx');
    expect(screen).toContain('accessibilityLabel="Type a message"');
    expect(screen).toContain('<ChatComposerRiveIcon kind="send" size={38}');
    expect(screen).toContain('<ChatComposerRiveIcon kind="mic" size={34}');
    expect(screen).toContain('<ChatComposerRiveIcon kind="clip" size={34}');
    expect(screen).toContain('<ChatComposerRiveIcon kind="waveform" width={122} height={40}');
    expect(screen).toContain('<ChatComposerRiveIcon kind="trash" size={38}');
    expect(screen).toContain('fallback={<LiveRecordingWaveform');
  });
});
