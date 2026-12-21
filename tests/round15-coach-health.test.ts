import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
const between = (source: string, start: string, end: string) => {
  const from = source.indexOf(start);
  expect(from, `missing ${start}`).toBeGreaterThanOrEqual(0);
  const to = source.indexOf(end, from + start.length);
  expect(to, `missing ${end}`).toBeGreaterThan(from);
  return source.slice(from, to);
};

describe('round fifteen coach and health fixes', () => {
  it('reminder prompt is checked only when shown or suppressed and cleanup resets the guard', () => {
    const prompt = read('client/ReminderPrompt.tsx');
    const effect = between(prompt, 'checkingFor.current = checkKey;', '}, [accountId, checkKey');
    // No checked mark straight after the storage read.
    expect(effect).not.toContain('checkedFor.current = checkKey;\n        setPromptState(state);');
    expect(effect).toContain("if (!settings.supported) { markChecked(); return; }");
    expect(effect).toContain('if (!shouldShowReminderPrompt(state, settings.enabled)) { markChecked(); return; }');
    expect(effect).toContain('if (!safeRoute) return;');
    const timer = between(effect, 'timer = setTimeout', '}, delay);');
    expect(timer.indexOf('markChecked();')).toBeLessThan(timer.indexOf('setVisible(true);'));
    // A failed read is not a suppression.
    expect(between(effect, '} catch {', '} finally {')).not.toContain('markChecked');
    const cleanup = effect.slice(effect.indexOf('return () => {'));
    expect(cleanup).toContain('if (timer) clearTimeout(timer);');
    expect(cleanup).toContain("if (checkingFor.current === checkKey) checkingFor.current = '';");
  });

  it('typed voice sends on the socket before the local action and keeps its key until text changes', () => {
    const modal = read('client/AiCoachVoiceModal.tsx');
    const sendAsk = between(modal, 'const sendAsk = () => {', 'const sendPhoto');
    expect(sendAsk.indexOf("sendSocket({ type: 'text', text })"))
      .toBeLessThan(sendAsk.indexOf('transcriptCallbackRef.current?.(clean)'));
    expect(sendAsk).toContain('typedActionKeyRef.current = clean;');
    // A failed send runs no local action and keeps the words.
    expect(between(sendAsk, 'if (!readyRef.current', 'const clean')).not.toContain('transcriptCallbackRef');
    // Late typed echo cannot act again, editing the text releases the key.
    expect(modal).toContain("if (role === 'user' && clean === typedActionKeyRef.current)");
    expect(modal).toContain("if (normalizeCaptionSpacing(next.trim()) !== typedActionKeyRef.current) typedActionKeyRef.current = '';");
  });

  it('voice startup queues apply and retry, connect closes the old socket and stale onopen closes', () => {
    const modal = read('client/AiCoachVoiceModal.tsx');
    expect(modal).toContain('const runStart = useCallback');
    expect(modal).toContain('await runStart();');
    const retry = between(modal, 'const retry = async () => {', 'const applySettingsOnce');
    expect(retry.indexOf('await startRunRef.current?.promise'))
      .toBeLessThan(retry.indexOf('await runStart();'));
    const apply = between(modal, 'const applySettingsOnce = async () => {', 'const applySettings = async () => {');
    expect(apply.indexOf('await startRunRef.current?.promise'))
      .toBeLessThan(apply.indexOf('await connect(true);'));
    expect(modal).toContain('if (lifecycleBusyRef.current) return;');
    const connect = between(modal, 'const connect = useCallback', 'socket.onmessage');
    expect(connect.indexOf('previousSocket?.close()')).toBeLessThan(connect.indexOf('new WebSocket(url)'));
    const onopen = between(connect, 'socket.onopen = () => {', 'socket.send(JSON.stringify({');
    expect(onopen).toContain('generation !== socketGenerationRef.current || socketRef.current !== socket');
    expect(onopen).toContain('socket.close()');
  });

  it('meal delete pending is saved before the health opt in check on both platforms', () => {
    const kit = between(read('src/services/healthKit.ts'), 'function removeMealNow', 'export function flushHealthDeletes');
    expect(kit.indexOf('pendingDeleteKey(accountId)'))
      .toBeLessThan(kit.indexOf('if (!await optedIn(accountId)) return;'));
    const connect = between(read('src/services/healthConnect.ts'), 'export function removeMealFromHealthConnect', 'export function flushHealthConnectDeletes');
    expect(connect.indexOf('pendingDeleteKey(accountId)'))
      .toBeLessThan(connect.indexOf('if (!await optedIn(accountId)) return;'));
  });

  it('background steps status refreshes after health connect and disconnect', () => {
    const card = read('client/NativeIntegrationsCard.tsx');
    const toggle = between(card, 'title={health?.enabled ? \'Disconnect\' : \'Connect\'}', '{health?.enabled && <Button');
    expect(toggle.indexOf('setHealth(')).toBeLessThan(toggle.indexOf('await refreshBackgroundSteps(account);'));
  });

  it('notification tap listener removes itself when it resolves after cleanup', () => {
    const bridge = read('client/ChatNotificationBridge.tsx');
    const effect = between(bridge, 'let cancelled = false;', 'const linkSubscription');
    expect(effect).toContain('if (cancelled) { fn(); return; }');
    expect(bridge).toContain('cancelled = true;\n      remove();');
  });

  it('reminder reschedule coalesces to the latest call after 400 ms and explicit actions supersede it', () => {
    const notifications = read('src/services/notifications.ts');
    expect(notifications).toContain('const RESCHEDULE_DEBOUNCE_MS = 400;');
    const reschedule = between(notifications, 'export function rescheduleReminders', 'function activateReminderAccountNow');
    expect(reschedule).toContain('pendingReschedule.accountId = accountId;');
    expect(reschedule).toContain('pendingReschedule.settings = settings;');
    expect(reschedule).toContain('clearTimeout(pendingReschedule.timer);');
    expect(reschedule).toContain('return pendingReschedule.promise;');
    // Toggle and account activation never wait behind, or get undone by, the debounce.
    expect(notifications).toContain('supersedePendingReschedule(result);');
    expect(between(notifications, 'export function activateReminderAccount(', 'return result;'))
      .toContain('activateReminderAccountNow(accountId, settings)');
    // Reads wait for the coalesced pass instead of reporting the old plan.
    expect(notifications).toContain('while (pendingReschedule) await pendingReschedule.promise.catch(() => undefined);');
  });

  it('voice meal recorder state polls only inside the recorded fallback child', () => {
    const card = read('client/VoiceMealCard.tsx');
    expect(card.match(/useAudioRecorderState\(recorder, 100\)/g)).toHaveLength(1);
    const child = between(card, 'function RecordedFallbackRecorderState', 'export default function VoiceMealCard');
    expect(child).toContain('useAudioRecorderState(recorder, 100)');
    expect(between(card, 'export default function VoiceMealCard', 'const [stage'))
      .not.toContain('useAudioRecorderState');
    expect(card).toContain("{!liveMode && recordingState === 'recording' && <RecordedFallbackRecorderState recorder={recorder} onRecorderState={handleRecordedState} />}");
  });

  it('coach design and models stay untouched', () => {
    const modal = read('client/AiCoachVoiceModal.tsx');
    expect(modal).toContain('<OrbitCoachBot state={state} volume={volume} reducedMotion={reducedMotion} size={botSize} />');
    expect(modal).toContain("const VOICES = [");
    expect(modal).toContain("{ label: 'Warm', value: 'Aoede' }");
    expect(modal).toContain('AI Coach voice');
  });
});
