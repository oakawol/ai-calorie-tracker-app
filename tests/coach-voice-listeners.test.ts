import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { registerCoachVoiceListener } from '../shared/coachVoiceListeners';

describe('coach live native subscription lifecycle', () => {
  it('tracks each successful subscription before a later registration throws', () => {
    const subscriptions: Array<{remove?:()=>void}> = [];
    const remove = vi.fn();
    const current = () => true;
    const track = (sub: {remove?:()=>void}) => { subscriptions.push(sub); };
    registerCoachVoiceListener(current, () => ({remove}), track, vi.fn());
    expect(() => registerCoachVoiceListener(current, () => {throw new Error('native failure')}, track, vi.fn())).toThrow('native failure');
    subscriptions.forEach(sub => sub.remove?.());
    expect(remove).toHaveBeenCalledOnce();
  });
  it('ignores queued native events after capture ownership is lost', () => {
    let owns = true;
    let queued!: (event: number) => void;
    const consume = vi.fn();
    registerCoachVoiceListener<number>(() => owns, callback => {queued=callback; return {}}, vi.fn(), consume);
    queued(1);
    owns=false;
    queued(2);
    expect(consume.mock.calls).toEqual([[1]]);
  });
  it('removes a subscription returned after a synchronous interruption', () => {
    let owns = true;
    const remove = vi.fn(), track = vi.fn();
    registerCoachVoiceListener<number>(() => owns, callback => {callback(1);return {remove}}, track, () => {owns=false});
    expect(remove).toHaveBeenCalledOnce();
    expect(track).not.toHaveBeenCalled();
  });
  it('wires native events and recorder startup to the capture and account owner', () => {
    const source = readFileSync('client/AiCoachVoiceModal.tsx', 'utf8');
    expect(source).toContain('accountRef.current === ownerAtStart && canRunVoice()');
    expect(source).toContain('const ownsCapture = () => current() && liveCaptureRef.current === capture');
    for(const name of ['onMicrophoneData','onInputVolumeLevelData','onOutputVolumeLevelData','onAudioInterruption']) expect(source).toContain("listen('" + name);
    expect(source).toContain('const recordingStarted = native.toggleRecording(true);\n      if (!ownsCapture()) return;');
  });
});
