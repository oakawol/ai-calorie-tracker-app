import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Platform, Switch, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Bell from 'lucide-react-native/icons/bell';
import Check from 'lucide-react-native/icons/check';
import Copy from 'lucide-react-native/icons/copy';
import LockKeyhole from 'lucide-react-native/icons/lock-keyhole';
import RefreshCw from 'lucide-react-native/icons/refresh-cw';
import Trash2 from 'lucide-react-native/icons/trash-2';
import { useAppTheme } from '../src/theme/ThemeContext';
import { oracleSessionTokenForOwner } from '../src/lib/oracleAuth';
import { copyRoomText } from '../src/lib/roomImageActions';
import {
  disconnectNtfyCompanion,
  getNtfyCompanionStatus,
  registerChatNotifications,
  rotateNtfyCompanion,
  sendNtfyTestAlert,
  sendTestChatPush,
  setupNtfyCompanion,
  type NtfyCompanionDetails,
  type NtfyCompanionStatus,
} from '../src/services/chatNotifications';
import { hapticButtonPress, hapticStrongSelection } from '../src/utils/haptics';
import { FeedbackPressable } from './Motion';

const SERVER_URL = 'https://calorie.oakawol.online';
const APP_STORE_URL = 'https://apps.apple.com/us/app/ntfy/id1625396347';
type FieldKey = 'server' | 'username' | 'password' | 'topic';

function StepChip({ number, label, color, dark }: { number: number; label: string; color: string; dark: boolean }) {
  return (
    <View style={{
      flex: 1,
      minWidth: 0,
      minHeight: 38,
      borderRadius: 13,
      borderWidth: 1,
      borderColor: color,
      backgroundColor: dark ? '#111111' : '#FFFFFF',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 8,
      paddingVertical: 7,
    }}>
      <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: color, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <Text style={{ color: '#FFFFFF', fontSize: 11, lineHeight: 14, fontWeight: '900', includeFontPadding: true }}>{number}</Text>
      </View>
      <Text maxFontSizeMultiplier={1.12} numberOfLines={2} style={{ flex: 1, minWidth: 0, color: dark ? '#FFFFFF' : '#000000', fontSize: 11, lineHeight: 15, fontWeight: '900', includeFontPadding: true }}>{label}</Text>
    </View>
  );
}

export default function NtfyAlertsCard({ accountId }: { accountId: string | null }) {
  const signedIn = Boolean(accountId);
  const mounted = useRef(false);
  const busyRef = useRef(false);
  const ownerRef = useRef(accountId);
  ownerRef.current = accountId;
  const current = useCallback(() => mounted.current && ownerRef.current === accountId, [accountId]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const { colors, isDark } = useAppTheme();
  const [status, setStatus] = useState<NtfyCompanionStatus | null>(null);
  const [details, setDetails] = useState<NtfyCompanionDetails | null>(null);
  const [busy, setBusy] = useState('');
  const [copied, setCopied] = useState<FieldKey | null>(null);
  const [testSent, setTestSent] = useState(false);
  const [message, setMessage] = useState('');
  const [androidAlerts, setAndroidAlerts] = useState(false);
  const androidResultVersion = useRef(0);

  const refresh = useCallback(async () => {
    if (Platform.OS !== 'ios' || !accountId) return;
    try {
      const next = await getNtfyCompanionStatus(accountId);
      if (current()) setStatus(next);
    } catch {
      if (!current()) return;
      setStatus(current => current ?? {
        configured: false,
        connected: false,
        serverUrl: SERVER_URL,
        createdAt: null,
        lastTestAt: null,
      });
    }
  }, [accountId, current]);

  useEffect(() => {
    let active = true;
    if (!signedIn) {
      setStatus(null);
      setAndroidAlerts(false);
    } else if (Platform.OS === 'android') {
      const before = androidResultVersion.current;
      void registerChatNotifications({ ask: false })
        .then(result => { if (active && before === androidResultVersion.current) setAndroidAlerts(result.push); })
        .catch(() => undefined);
    }
    // Reset on every account id change and not only when the
    // signed in flag flips. A direct switch from one account to
    // another kept the old status and private details on screen
    // and a copy tap could hand out the old account details.
    setStatus(null);
    setAndroidAlerts(false);
    setBusy('');
    setDetails(null);
    setCopied(null);
    setTestSent(false);
    setMessage('');
    if (signedIn) void refresh();
    return () => { active = false; };
  }, [accountId, refresh, signedIn]);

  async function run(key: string, task: () => Promise<void>) {
    if (busyRef.current || !current() || !accountId) return;
    busyRef.current = true;
    setBusy(key);
    setMessage('');
    try {
      await task();
    } catch (error) {
      if (current()) setMessage(error instanceof Error ? error.message : 'Please try again.');
    } finally {
      busyRef.current = false;
      if (current()) setBusy('');
    }
  }

  async function ensureDetails(): Promise<NtfyCompanionDetails> {
    if (!current() || !accountId) throw new Error('Your account changed. Please try again.');
    if (details) return details;
    const next = await setupNtfyCompanion(accountId);
    if (!current()) throw new Error('Your account changed. Please try again.');
    setDetails(next);
    setStatus(next);
    return next;
  }

  async function copyField(field: FieldKey) {
    await run(`copy-${field}`, async () => {
      const value = field === 'server'
        ? SERVER_URL
        : (await ensureDetails())[field];
      if (!current() || !accountId) return;
      if (field !== 'server') await oracleSessionTokenForOwner(accountId);
      if (!current()) return;
      if (!await copyRoomText(value, current)) throw new Error('Copy is not available in this build.');
      if (!current()) return;
      setCopied(field);
      void hapticStrongSelection();
      setMessage(field === 'server' ? 'Server copied.' : 'Private detail copied.');
    });
  }

  async function sendTest() {
    await run('test', async () => {
      await ensureDetails();
      if (!current() || !accountId) return;
      await sendNtfyTestAlert(accountId);
      if (!current()) return;
      setTestSent(true);
      setStatus(current => current ? { ...current, connected: true, lastTestAt: Date.now() } : current);
      setMessage('Test notification sent. Check your screen.');
      void hapticStrongSelection();
    });
  }

  async function rotate() {
    await run('rotate', async () => {
      if (!accountId) return;
      const next = await rotateNtfyCompanion(accountId);
      if (!current()) return;
      setDetails(next);
      setStatus(next);
      setCopied(null);
      setTestSent(false);
      setMessage('New private details are ready. Update the ntfy subscription.');
    });
  }

  async function disconnect() {
    await run('disconnect', async () => {
      if (!accountId) return;
      await disconnectNtfyCompanion(accountId);
      if (!current()) return;
      setDetails(null);
      setCopied(null);
      setTestSent(false);
      setStatus(current => current ? { ...current, connected: false, lastTestAt: null } : current);
      setMessage('iPhone companion alerts are disconnected.');
    });
  }

  const shell = {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: isDark ? '#6D28D9' : '#C4B5FD',
    backgroundColor: isDark ? '#050505' : '#FFFFFF',
    padding: 16,
    gap: 14,
    overflow: 'hidden' as const,
  };

  if (Platform.OS === 'android') {
    return (
      <View style={{ ...shell, borderColor: isDark ? '#2563EB' : '#93C5FD' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <LinearGradient colors={['#059669', '#10B981']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }}>
            <Bell color="#FFFFFF" size={22} strokeWidth={2.4} />
          </LinearGradient>
          <View style={{ flex: 1 }} />
          <View style={{ borderWidth: 1, borderColor: colors.green, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
            <Text style={{ color: colors.green, fontSize: 10, lineHeight: 14, fontWeight: '900', letterSpacing: 0.8 }}>ANDROID</Text>
          </View>
        </View>
        <View style={{ gap: 5 }}>
          <Text maxFontSizeMultiplier={1.18} style={{ color: colors.text, fontSize: 19, lineHeight: 25, fontWeight: '900', includeFontPadding: true }}>Android chat alerts</Text>
          <Text maxFontSizeMultiplier={1.2} style={{ color: colors.muted, fontSize: 13, lineHeight: 20, includeFontPadding: true }}>
            Proper chat alerts already work on Android. No companion app is needed here.
          </Text>
        </View>
        <View style={{
          borderWidth: 1,
          borderColor: colors.green,
          borderRadius: 18,
          padding: 14,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          backgroundColor: isDark ? '#052E1B' : '#ECFDF5',
        }}>
          <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: '#16A34A', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Check color="#FFFFFF" size={22} strokeWidth={3} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: '900', includeFontPadding: true }}>
              {androidAlerts ? 'Alerts are on' : 'No companion needed'}
            </Text>
            <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18, includeFontPadding: true }}>
              Closed app chat alerts come straight from Oakawol.
            </Text>
          </View>
        </View>
        <View style={{
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 18,
          padding: 14,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          backgroundColor: colors.cardInner,
        }}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '900', includeFontPadding: true }}>Chat notifications</Text>
            <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18, includeFontPadding: true }}>Family Fitness and all rooms</Text>
          </View>
          <Switch
            accessibilityLabel="Chat notifications"
            value={androidAlerts}
            disabled={!signedIn || !!busy}
            onValueChange={next => {
              void hapticStrongSelection();
              if (!next) {
                setMessage('Use Android Settings to turn Oakawol notifications off.');
                return;
              }
              void run('android-enable', async () => {
                // A user tap must not reuse the initial silent probe; it
                // deliberately runs without asking for notification permission.
                const result = await registerChatNotifications({ ask: true });
                if (!current()) return;
                if (result.push || result.reason === 'permission-denied' || result.reason === 'no-session') {
                  androidResultVersion.current++;
                  setAndroidAlerts(result.push);
                }
                setMessage(result.push
                  ? 'Chat alerts are on for this phone.'
                  : result.reason === 'permission-denied'
                    ? 'Allow Oakawol notifications in Android Settings, then try again.'
                    : 'Chat alerts could not register yet. Check internet and try again.');
              });
            }}
            trackColor={{ true: '#16A34A', false: colors.line }}
            thumbColor="#FFFFFF"
          />
        </View>
        <Text style={{ color: colors.muted, fontSize: 10, lineHeight: 14, fontWeight: '900', letterSpacing: 1 }}>WHAT YOU SEE</Text>
        <View style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 18, padding: 13, gap: 3, backgroundColor: colors.cardInner }}>
          <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '900', includeFontPadding: true }}>Family Fitness</Text>
          <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18, includeFontPadding: true }}>Aarav: Dinner is ready. Come fast!</Text>
        </View>
        <FeedbackPressable
          accessibilityRole="button"
          accessibilityLabel="Send test alert"
          disabled={!signedIn || !!busy}
          onPress={() => {
            void hapticButtonPress();
            void run('android-test', async () => {
              const result = await sendTestChatPush();
              if (!current()) return;
              if (result.accepted > 0 || result.reason === 'permission-denied' || result.reason === 'no-session') {
                androidResultVersion.current++;
                setAndroidAlerts(result.accepted > 0);
              }
              const failure = result.failures ? Object.keys(result.failures)[0] : undefined;
              setMessage(result.accepted > 0
                ? 'Test alert sent. It should arrive in a few seconds.'
                : result.reason === 'permission-denied'
                  ? 'Allow Oakawol notifications in Android Settings first.'
                  : result.reason === 'no-session'
                    ? 'Sign in again to send a test alert.'
                    : result.reason !== 'sent'
                      ? 'Could not check chat alerts. Check your connection and try again.'
                      : result.attempted === 0
                        ? 'No phone is registered for chat alerts yet. Turn the switch on and try again.'
                        : `Test alert was not accepted${failure ? ` (${failure})` : ''}. Try again shortly.`);
            });
          }}
          style={({ pressed }) => ({
            minHeight: 52,
            borderRadius: 16,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: busy ? colors.cardInner : '#059669',
            opacity: pressed ? 0.84 : 1,
            transform: [{ scale: pressed ? 0.985 : 1 }],
          })}
        >
          <Text style={{ color: busy ? colors.muted : '#FFFFFF', fontSize: 14, lineHeight: 20, fontWeight: '900' }}>
            {busy === 'android-test' ? 'Sending test' : 'Send test alert'}
          </Text>
        </FeedbackPressable>
        <Text style={{ color: colors.muted, fontSize: 11, lineHeight: 16, textAlign: 'center', includeFontPadding: true }}>
          {signedIn ? 'Same Settings look. Same tap to open room.' : 'Sign in to turn on chat alerts or send a test.'}
        </Text>
        {!!message && <Text accessibilityRole="alert" style={{ color: colors.text, fontSize: 12, lineHeight: 18, includeFontPadding: true }}>{message}</Text>}
      </View>
    );
  }

  const fields: Array<{ key: FieldKey; label: string; value: string; color: string }> = [
    { key: 'server', label: 'SERVER URL', value: SERVER_URL, color: colors.blue },
    { key: 'username', label: 'PRIVATE USERNAME', value: '••••••••••••', color: colors.purple },
    { key: 'password', label: 'PRIVATE PASSWORD', value: '••••••••••••••••', color: colors.pink },
    { key: 'topic', label: 'PRIVATE TOPIC', value: '••••••••••••••••', color: colors.orange },
  ];
  const progressLabel = testSent ? 'Test ready' : copied ? 'Copy details' : 'Start with step 1';

  return (
    <View style={shell}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <LinearGradient colors={['#7C3AED', '#DB2777']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }}>
          <Bell color="#FFFFFF" size={22} strokeWidth={2.4} />
        </LinearGradient>
        <View style={{ flex: 1 }} />
        <View style={{ borderWidth: 1, borderColor: colors.blue, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
          <Text style={{ color: colors.blue, fontSize: 10, lineHeight: 14, fontWeight: '900', letterSpacing: 0.8 }}>IPHONE ONLY</Text>
        </View>
      </View>

      <View style={{ gap: 5 }}>
        <Text maxFontSizeMultiplier={1.18} style={{ color: colors.text, fontSize: 19, lineHeight: 25, fontWeight: '900', includeFontPadding: true }}>iPhone closed app alerts</Text>
        <Text maxFontSizeMultiplier={1.2} style={{ color: colors.muted, fontSize: 13, lineHeight: 20, includeFontPadding: true }}>
          Get chat alerts even when Oakawol is fully closed. One small companion app does this job.
        </Text>
      </View>

      <View style={{ flexDirection: 'row', gap: 7 }}>
        <StepChip number={1} label="Install ntfy" color="#7C3AED" dark={isDark} />
        <StepChip number={2} label="Copy details" color="#DB2777" dark={isDark} />
        <StepChip number={3} label="Send a test" color="#EA580C" dark={isDark} />
      </View>

      {!signedIn && (
        <Text style={{ color: colors.orange, fontSize: 13, lineHeight: 20, fontWeight: '800', includeFontPadding: true }}>
          Sign in first so your private alerts can connect.
        </Text>
      )}
      {signedIn && status && !status.configured && (
        <Text style={{ color: colors.orange, fontSize: 13, lineHeight: 20, fontWeight: '800', includeFontPadding: true }}>
          Companion alerts are not switched on yet. Try again shortly.
        </Text>
      )}

      <View style={{ gap: 9 }}>
        {fields.map(field => {
          const done = copied === field.key;
          return (
            <FeedbackPressable
              key={field.key}
              accessibilityRole="button"
              accessibilityLabel={`Copy ${field.label.toLowerCase()}`}
              disabled={!signedIn || !!busy}
              onPress={() => {
                void hapticButtonPress();
                void copyField(field.key);
              }}
              style={({ pressed }) => ({
                minHeight: 58,
                borderWidth: 1,
                borderColor: done ? colors.green : colors.line,
                borderRadius: 16,
                paddingHorizontal: 13,
                paddingVertical: 9,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                backgroundColor: colors.cardInner,
                opacity: !signedIn ? 0.55 : pressed ? 0.84 : 1,
              })}
            >
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: field.color, flexShrink: 0 }} />
              <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                <Text style={{ color: colors.muted, fontSize: 9, lineHeight: 13, fontWeight: '900', letterSpacing: 0.8 }}>{field.label}</Text>
                <Text numberOfLines={1} style={{ color: colors.text, fontSize: 12, lineHeight: 18, fontWeight: '800', includeFontPadding: true }}>{field.value}</Text>
              </View>
              {done
                ? <Check color={colors.green} size={19} strokeWidth={3} />
                : <Copy color={field.color} size={18} strokeWidth={2.2} />}
            </FeedbackPressable>
          );
        })}
      </View>

      <View style={{ borderWidth: 1, borderColor: colors.yellow, borderRadius: 16, padding: 13, gap: 4, backgroundColor: isDark ? '#1C1403' : '#FFFBEB' }}>
        <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '900', includeFontPadding: true }}>Use another server</Text>
        <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18, includeFontPadding: true }}>
          In ntfy tap plus. Turn on Use another server first. Paste the server and private topic. Subscribe and log in when asked with the private username and password.
        </Text>
      </View>

      <View style={{ flexDirection: 'row', gap: 9 }}>
        <FeedbackPressable
          accessibilityRole="button"
          accessibilityLabel="Open App Store"
          onPress={() => {
            void hapticButtonPress();
            void Linking.openURL(APP_STORE_URL).catch(() => setMessage('App Store could not open. Search for ntfy by Philipp Heckel.'));
          }}
          style={({ pressed }) => ({ flex: 1, minWidth: 0, borderRadius: 16, overflow: 'hidden', opacity: pressed ? 0.84 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] })}
        >
          <LinearGradient colors={['#7C3AED', '#DB2777']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ minHeight: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 }}>
            <Text numberOfLines={1} style={{ color: '#FFFFFF', fontSize: 14, lineHeight: 20, fontWeight: '900' }}>Open App Store</Text>
          </LinearGradient>
        </FeedbackPressable>
        <FeedbackPressable
          accessibilityRole="button"
          accessibilityLabel="Send test alert"
          disabled={!signedIn || !!busy}
          onPress={() => {
            void hapticButtonPress();
            void sendTest();
          }}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            minHeight: 52,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: testSent ? colors.green : colors.orange,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 10,
            backgroundColor: isDark ? '#111111' : '#FFFFFF',
            opacity: !signedIn ? 0.55 : pressed ? 0.84 : 1,
            transform: [{ scale: pressed ? 0.985 : 1 }],
          })}
        >
          <Text numberOfLines={1} style={{ color: testSent ? colors.green : colors.orange, fontSize: 14, lineHeight: 20, fontWeight: '900' }}>
            {busy === 'test' ? 'Sending test' : testSent ? 'Test sent' : 'Send test alert'}
          </Text>
        </FeedbackPressable>
      </View>

      {testSent && (
        <View style={{ borderWidth: 1, borderColor: colors.green, borderRadius: 15, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: isDark ? '#052E1B' : '#ECFDF5' }}>
          <Check color={colors.green} size={18} strokeWidth={3} />
          <Text style={{ flex: 1, minWidth: 0, color: colors.text, fontSize: 12, lineHeight: 18, fontWeight: '800', includeFontPadding: true }}>
            Test notification sent. Check your screen.
          </Text>
        </View>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <LockKeyhole color={colors.orange} size={16} />
        <Text style={{ flex: 1, minWidth: 0, color: colors.muted, fontSize: 12, lineHeight: 18, includeFontPadding: true }}>
          Keep these private. Never share them.
        </Text>
      </View>

      {(status?.connected || details) && (
        <View style={{ flexDirection: 'row', gap: 14, flexWrap: 'wrap' }}>
          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel="New private details"
            disabled={!!busy}
            onPress={() => {
              void hapticButtonPress();
              void rotate();
            }}
            style={{ minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            <RefreshCw color={colors.blue} size={16} />
            <Text style={{ color: colors.blue, fontSize: 12, lineHeight: 18, fontWeight: '900' }}>
              {busy === 'rotate' ? 'Making new details' : 'New private details'}
            </Text>
          </FeedbackPressable>
          <FeedbackPressable
            accessibilityRole="button"
            accessibilityLabel="Disconnect iPhone companion alerts"
            disabled={!!busy}
            onPress={() => {
              void hapticButtonPress();
              void disconnect();
            }}
            style={{ minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            <Trash2 color={colors.red} size={16} />
            <Text style={{ color: colors.red, fontSize: 12, lineHeight: 18, fontWeight: '900' }}>
              {busy === 'disconnect' ? 'Disconnecting' : 'Disconnect'}
            </Text>
          </FeedbackPressable>
        </View>
      )}

      <View style={{ gap: 7 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={{ flex: 1, color: colors.muted, fontSize: 9, lineHeight: 13, fontWeight: '900', letterSpacing: 0.8 }}>SETUP PROGRESS</Text>
          <Text style={{ color: testSent ? colors.green : colors.orange, fontSize: 11, lineHeight: 16, fontWeight: '900' }}>{progressLabel}</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <View style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: '#7C3AED' }} />
          <View style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: copied || testSent ? '#DB2777' : colors.line }} />
          <View style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: testSent ? '#EA580C' : colors.line }} />
        </View>
      </View>

      {!!message && <Text accessibilityRole="alert" style={{ color: colors.text, fontSize: 12, lineHeight: 18, includeFontPadding: true }}>{message}</Text>}
    </View>
  );
}
