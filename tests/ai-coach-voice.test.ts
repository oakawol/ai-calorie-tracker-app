import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  appendCaption, base64ToBytes, bytesToBase64, captionWordVisual, coachVoiceHeading,
  coachVoiceNativeLoadMessage, coachVoiceStatus, coachVoiceSubtitle, isEchoCaption,
  isNormalVoiceLevel, isStrongInterruptLevel, mergeTranscriptText, nextCaptionWordIndex,
  nextAssistantPlaybackWindow, normalizeCaptionSpacing, pcm16Level, shouldLocalBargeIn,
  splitCaptionWords, subtractEchoReference,
  initializeCoachVoiceAudio, loadCoachVoiceExpoAudio, loadCoachVoiceNativeAudio,
  COACH_VOICE_EXPO_AUDIO_MISSING_MESSAGE, COACH_VOICE_FRESH_BUILD_MESSAGE,
  COACH_VOICE_PACKAGE_IMPORT_FAILED_MESSAGE, COACH_VOICE_PACKAGE_SHAPE_INVALID_MESSAGE,
  COACH_VOICE_TWO_WAY_AUDIO_MISSING_MESSAGE,
} from '../shared/coachVoice';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('AI Coach voice conversation', () => {
  it('round trips PCM bytes and formats captions', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255, 128, 64]);
    expect([...base64ToBytes(bytesToBase64(bytes))]).toEqual([...bytes]);
    expect(appendCaption('28 g ', 'protein bacha hai.')).toBe('28 g protein bacha hai.');
    expect(coachVoiceStatus('speaking', false)).toContain('interrupt');
    expect(coachVoiceHeading('speaking', false)).toBe('Speaking');
    expect(coachVoiceSubtitle('speaking', false)).toBe('Talk anytime to interrupt');
    expect(coachVoiceSubtitle('listening', false)).toBe('Speak naturally');
    expect(appendCaption("Hello! It's great", 'to hear from you.')).toBe("Hello! It's great to hear from you.");
    expect(splitCaptionWords('Hello I am going')).toEqual(['Hello', 'I', 'am', 'going']);
    expect(captionWordVisual(0)).toEqual({ opacity: 1, translateY: 0, scale: 1, highlighted: true });
    expect(captionWordVisual(1).opacity).toBeLessThan(captionWordVisual(0).opacity);
    expect(captionWordVisual(3).translateY).toBeLessThan(captionWordVisual(1).translateY);
    expect(captionWordVisual(-1).highlighted).toBe(false);
  });


  it('finishes captions and blocks echo fragments', () => {
    expect(normalizeCaptionSpacing("You've had 32grams of protein today towards yourremaining 105 gram goal.To reach your target"))
      .toBe("You've had 32 grams of protein today towards your remaining 105 gram goal. To reach your target");
    expect(appendCaption('You could add', 'items like paneer')).toBe('You could add items like paneer');
    expect(nextCaptionWordIndex(4, 6, 'speaking', false)).toBe(5);
    expect(nextCaptionWordIndex(5, 6, 'speaking', false)).toBe(5);
    expect(nextCaptionWordIndex(5, 6, 'listening', true)).toBe(6);
    expect(nextCaptionWordIndex(7, 6, 'listening', true)).toBe(8);
    expect(isEchoCaption('To reach your', "You've had 32 grams today. To reach your 105 gram goal, you could add paneer.")).toBe(true);
    expect(isEchoCaption('Wait stop', "You've had 32 grams today. To reach your 105 gram goal.")).toBe(false);
    expect(mergeTranscriptText('To reach your 105 gram goal', 'you could add paneer'))
      .toBe('To reach your 105 gram goal you could add paneer');
    expect(mergeTranscriptText('One complete message', 'complete message')).toBe('One complete message');
    const quiet = new Uint8Array(3200);
    const loud = new Uint8Array(3200);
    for (let index = 0; index < loud.length; index += 2) {
      const value = index % 4 === 0 ? 18000 : -18000;
      loud[index] = value & 255;
      loud[index + 1] = (value >> 8) & 255;
    }
    expect(isStrongInterruptLevel(pcm16Level(quiet))).toBe(false);
    expect(isStrongInterruptLevel(pcm16Level(loud))).toBe(true);
    expect(normalizeCaptionSpacing('Readyto chat about your nutrition')).toBe('Ready to chat about your nutrition');
    expect(appendCaption('Ready', 'to chat')).toBe('Ready to chat');
    for (const phrase of ['ruk ja', 'protein kitna hai', 'stop listen', 'bhai ek minute', 'mera dinner plan badal do']) {
      expect(isEchoCaption(phrase, 'Ready to chat about your nutrition or steps for today')).toBe(false);
    }
    const makePcm = (samples: number[]) => {
      const bytes = new Uint8Array(samples.length * 2);
      samples.forEach((sample, index) => {
        const value = Math.round(Math.max(-1, Math.min(1, sample)) * 32767);
        const raw = value < 0 ? value + 65536 : value;
        bytes[index * 2] = raw & 255;
        bytes[index * 2 + 1] = (raw >> 8) & 255;
      });
      return bytes;
    };
    const referenceSamples = Array.from({ length: 4800 }, (_, index) =>
      0.32 * Math.sin(index / 9) + 0.14 * Math.sin(index / 3.7));
    const echoOnly = makePcm(referenceSamples.slice(1600, 3200).map(value => value * 0.45));
    const echoResult = subtractEchoReference(echoOnly, makePcm(referenceSamples));
    expect(echoResult.echoRemoved).toBe(true);
    expect(isNormalVoiceLevel(echoResult.residualLevel)).toBe(false);
    const userPlusEcho = makePcm(referenceSamples.slice(1600, 3200).map((value, index) =>
      value * 0.45 + 0.16 * Math.sin(index / 5.3) + 0.07 * Math.sin(index / 2.1)));
    const fastEcho = subtractEchoReference(echoOnly, makePcm(referenceSamples), true);
    expect(fastEcho.echoRemoved).toBe(true);
    expect(isNormalVoiceLevel(fastEcho.residualLevel)).toBe(false);
    const userResult = subtractEchoReference(userPlusEcho, makePcm(referenceSamples));
    expect(userResult.echoRemoved).toBe(true);
    expect(isNormalVoiceLevel(userResult.residualLevel)).toBe(true);
    expect(shouldLocalBargeIn(userResult, pcm16Level(userPlusEcho))).toBe(true);
    const roomEcho = makePcm(referenceSamples.slice(1600, 3200).map((value, index) =>
      value * 0.5
      + (referenceSamples[1600 + index - 80] ?? 0) * 0.2
      + (referenceSamples[1600 + index - 320] ?? 0) * 0.1));
    const roomResult = subtractEchoReference(roomEcho, makePcm(referenceSamples));
    expect(roomResult.echoRemoved).toBe(true);
    expect(roomResult.correlation).toBeGreaterThan(0.8);
    expect(isNormalVoiceLevel(roomResult.residualLevel)).toBe(false);
    expect(shouldLocalBargeIn(roomResult, pcm16Level(roomEcho))).toBe(false);
    const firstWindow = nextAssistantPlaybackWindow(1000, 0, 2000);
    const secondWindow = nextAssistantPlaybackWindow(1100, firstWindow.endMs, 2000);
    expect(firstWindow.endMs).toBe(3000);
    expect(secondWindow.startMs).toBe(3000);
    expect(secondWindow.endMs).toBe(5000);
    expect(secondWindow.speakingUntilMs).toBe(5700);
    expect(isEchoCaption('protein', 'Your protein goal is 105 gram')).toBe(true);
    expect(isEchoCaption('protein kitna hai', 'Your protein goal is 105 gram hai')).toBe(false);
    expect(isEchoCaption('ruk ja bhai', 'Your protein goal is 105 gram')).toBe(false);
    expect(isEchoCaption('105 grams protein', 'Your remaining 105 gram protein goal')).toBe(true);
    const modal = read('client/AiCoachVoiceModal.tsx');
    expect(modal).not.toContain('Echo protected · Talk to interrupt');
    expect(modal).not.toContain('Listening for your voice');
    expect(modal).not.toContain('I am listening…');
    expect(modal).not.toContain('One moment…');
    expect(modal).not.toContain('Turn captions off');
    expect(modal).not.toContain('function CaptionWord');
    expect(modal).not.toContain('Mic gated');
    expect(modal).not.toContain('strongMicChunks');
    expect(modal).toContain("subtractEchoReference(bytes, reference, Platform.OS === 'android')");
    expect(modal).toContain('scheduleReconnect');
    expect(modal).toContain('micBytesRef.current > 9600');
    expect(modal).toContain('bufferedAmount');
    expect(modal).toContain('shouldLocalBargeIn(cleaned, originalLevel)');
    expect(modal).toContain('assistantCompleteRef');
    expect(modal).toContain('assistantCaptionRef');
    expect(modal).toContain('userCaptionRef');
    expect(modal).toContain('isEchoCaption(candidate, echoReference)');
    const screen = read('client/screens/AiChatScreen.tsx');
    expect(screen).not.toContain('Active now');
    const server = read('server/calorie-api/server.mjs');
    expect(server).toContain('isEchoTranscript(candidate, echoReference)');
    expect(server).toContain('mergeVoiceTranscript(existing.content, clean)');
    expect(server).toContain('assistantSpeakingUntil');
    expect(server).toContain('subtractEchoReference(pcm, echoReference)');
    expect(server).toContain('nextAssistantPlaybackWindow');
    expect(modal).toContain('nextAssistantPlaybackWindow');
    expect(server).not.toContain('strongMicChunks');
    expect(server).not.toContain('interruptOpenUntil');
  });

  it('keeps the Orbit style bot exact on both themes', () => {
    const modal = read('client/AiCoachVoiceModal.tsx');
    expect(modal).toContain("dark ? '#000000' : '#FFFFFF'");
    expect(modal).toContain('const botSize = Math.min(310, windowSize.width - 36, Math.max(220, windowSize.height * 0.38));');
    expect(modal).toContain('<OrbitCoachBot state={state} volume={volume} reducedMotion={reducedMotion} size={botSize} />');
    expect(modal).toContain('AI Coach voice');
    expect(modal).toContain('Knows your full day');
    expect(modal).not.toContain('SoftCloudMorph');
    expect(modal).not.toContain('AiBotVoiceAvatar');
    expect(modal).not.toContain('width: 238, height: 238, borderRadius: 119');
    expect(modal).not.toContain("backgroundColor: 'rgba(255,255,255,0.88)'");
    expect(modal).toContain('Ask AI Coach');
    expect(modal).toContain("backgroundColor: '#FF4655'");
    expect(modal).toContain('Ask AI Coach');
    expect(modal).toContain('More voice options');
    expect(modal).toContain('Share transcript');
    expect(modal).not.toContain('Camera · Photo · Share');
    expect(modal).toContain('socketGenerationRef');
    expect(modal).toContain('captionRoleRef');
    expect(modal).toContain('Voice settings');
    expect(modal).toContain('Mute microphone');
    expect(modal).toContain('End voice chat');
    expect(modal).toContain('bargeIn()');
    expect(modal).toContain('hapticStrongSelection');
    expect(modal).not.toContain('GEMINI_API_KEY');
  });

  it('opens voice from AI Coach and preserves transcript history', () => {
    const screen = read('client/screens/AiChatScreen.tsx');
    expect(screen).toContain('Start voice conversation');
    expect(screen).toContain('<AiCoachVoiceModal');
    expect(screen).toContain('applyVoiceResult');
    const server = read('server/calorie-api/server.mjs');
    expect(server).toContain("url.pathname === '/chat/voice/socket'");
    expect(server).toContain('saveVoiceTranscript');
    expect(server).toContain('coach_voice_usage');
  });

  it('checks the optional native module before loading the package', () => {
    let packageLoads = 0;
    const loadPackage = () => { packageLoads += 1; return { ok: true }; };
    expect(loadCoachVoiceNativeAudio(() => null, loadPackage)).toEqual({ status: 'two-way-audio-missing' });
    expect(packageLoads).toBe(0);
    expect(loadCoachVoiceNativeAudio(name => {
      expect(name).toBe('ExpoTwoWayAudio');
      return {};
    }, loadPackage)).toEqual({ status: 'ready', audio: { ok: true } });
    expect(packageLoads).toBe(1);
    expect(loadCoachVoiceNativeAudio(() => { throw new Error('missing'); }, loadPackage))
      .toEqual({ status: 'two-way-audio-missing' });
    expect(loadCoachVoiceNativeAudio(() => ({}), () => { throw new Error('import'); }))
      .toEqual({ status: 'package-import-failed' });
    expect(loadCoachVoiceNativeAudio(() => ({}), loadPackage, () => false))
      .toEqual({ status: 'package-shape-invalid' });
    expect(loadCoachVoiceExpoAudio(name => {
      expect(name).toBe('ExpoAudio');
      return null;
    }, loadPackage)).toEqual({ status: 'expo-audio-missing' });
    expect(coachVoiceNativeLoadMessage({ status: 'two-way-audio-missing' }))
      .toBe(COACH_VOICE_TWO_WAY_AUDIO_MISSING_MESSAGE);
    expect(coachVoiceNativeLoadMessage({ status: 'expo-audio-missing' }))
      .toBe(COACH_VOICE_EXPO_AUDIO_MISSING_MESSAGE);
    expect(coachVoiceNativeLoadMessage({ status: 'package-import-failed' }))
      .toBe(COACH_VOICE_PACKAGE_IMPORT_FAILED_MESSAGE);
    expect(coachVoiceNativeLoadMessage({ status: 'package-shape-invalid' }))
      .toBe(COACH_VOICE_PACKAGE_SHAPE_INVALID_MESSAGE);
    expect(COACH_VOICE_FRESH_BUILD_MESSAGE).toContain('fresh app build');
    expect(COACH_VOICE_FRESH_BUILD_MESSAGE).toContain('IPA or APK');
    const modal = read('client/AiCoachVoiceModal.tsx');
    expect(modal.indexOf('loadCoachVoiceNativeAudio(requireOptionalNativeModule')).toBeLessThan(
      modal.indexOf("require('@equationalapplications/expo-two-way-audio')"));
    expect(modal).toContain('loadCoachVoiceExpoAudio(requireOptionalNativeModule');
    expect(modal).toContain('coachVoiceNativeLoadMessage(nativeLoad)');
    expect(modal).toContain('coachVoiceNativeLoadMessage(expoAudioLoad)');
    expect(modal).not.toContain('COACH_VOICE_FRESH_BUILD_MESSAGE');
  });

  it('asks permission then sets audio mode then initializes', async () => {
    const order: string[] = [];
    const result = await initializeCoachVoiceAudio({
      requestPermission: async () => { order.push('permission'); return { granted: true }; },
      setAudioMode: async mode => {
        order.push('audio mode');
        expect(mode).toEqual({
          allowsRecording: true,
          playsInSilentMode: true,
          interruptionMode: 'doNotMix',
          shouldRouteThroughEarpiece: false,
        });
      },
      initialize: async () => { order.push('initialize'); return true; },
    });
    expect(result).toBe('ready');
    expect(order).toEqual(['permission', 'audio mode', 'initialize']);
  });

  it('never initializes without permission and treats false initialize as failure', async () => {
    let initializeCalls = 0;
    const denied = await initializeCoachVoiceAudio({
      requestPermission: async () => ({ granted: false }),
      setAudioMode: async () => { throw new Error('audio mode must not run'); },
      initialize: async () => { initializeCalls += 1; return true; },
    });
    expect(denied).toBe('permission-denied');
    expect(initializeCalls).toBe(0);
    const failed = await initializeCoachVoiceAudio({
      requestPermission: async () => ({ granted: true }),
      setAudioMode: async () => undefined,
      initialize: async () => { initializeCalls += 1; return false; },
    });
    expect(failed).toBe('initialize-failed');
    const modal = read('client/AiCoachVoiceModal.tsx');
    const start = modal.slice(modal.indexOf('const start = useCallback'));
    expect(start.indexOf("initialized !== 'ready'")).toBeLessThan(start.indexOf('native.toggleRecording(true)'));
    expect(start.indexOf('native.toggleRecording(true)')).toBeLessThan(start.indexOf('await connect(false)'));
    expect(modal).toContain('expoAudio.AudioModule.requestRecordingPermissionsAsync()');
    expect(modal).not.toContain('native.requestMicrophonePermissionsAsync');
  });

  it('keeps the iOS engine in hardware formats with 16 kHz converters', () => {
    const patch = read('patches/@equationalapplications+expo-two-way-audio+0.2.1.patch');
    expect(patch).toContain('input.outputFormat(forBus: 0)');
    expect(patch).toContain('mainMixer.outputFormat(forBus: 0)');
    expect(patch).toContain('AVAudioConverter(from: hardwareInputFormat, to: voiceIOFormat)');
    expect(patch).toContain('AVAudioConverter(from: voiceIOFormat, to: hardwarePlaybackFormat)');
    expect(patch).toContain('connect(speechPlayer, to: mainMixer, format: hardwarePlaybackFormat)');
    expect(patch).toContain('installTap(onBus: 0, bufferSize: 2048, format: hardwareInputFormat)');
    expect(patch).toContain('installTap(onBus: 0, bufferSize: 2048, format: hardwarePlaybackFormat)');
    expect(patch).not.toContain('+        avAudioEngine.connect(mainMixer, to: output, format: voiceIOFormat)');
    expect(patch).not.toContain('+        input.installTap(onBus: 0, bufferSize: 2048, format: voiceIOFormat)');
    expect(patch).not.toContain('+        mainMixer.installTap(onBus: 0, bufferSize: 2048, format: voiceIOFormat)');
    expect(patch).not.toContain('+            try session.setPreferredSampleRate(voiceIOFormat.sampleRate)');
    expect(patch).toContain('existingEngine.isRunning');
    expect(patch).toContain('try self.setup()');
    expect(patch).toContain('try self.start()');
  });

  it('declares native audio permissions and module', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.dependencies['@equationalapplications/expo-two-way-audio']).toBeTruthy();
    expect(pkg.scripts.postinstall).toBe('patch-package');
    expect(read('patches/@equationalapplications+expo-two-way-audio+0.2.1.patch')).toContain('promise.resolver');
    const app = JSON.parse(read('app.json')).expo;
    expect(app.android.permissions).toContain('android.permission.RECORD_AUDIO');
    expect(app.android.permissions).toContain('android.permission.MODIFY_AUDIO_SETTINGS');
    expect(app.ios.infoPlist.NSMicrophoneUsageDescription).toContain('voice conversation');
    expect(app.orientation).toBe('portrait');
  });
});
