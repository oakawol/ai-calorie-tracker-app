import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Send, Sparkles, X } from 'lucide-react-native';
import { askCompanion, getCompanionTimeState, type CompanionContext } from '../src/services/companionAI';
import { useAppTheme } from '../src/theme/ThemeContext';
import { hapticGoalCelebration, hapticTabSelect } from '../src/utils/haptics';
import PixelAvatar, { type PixelSpriteId } from './PixelAvatar';
import { Card, s } from './ui';

interface ChatMsg {
  id: string;
  role: 'buddy' | 'user';
  text: string;
}

const QUICK_PROMPTS = [
  'What should I eat for protein?',
  'I went over calories today 🥺',
  'Cheer me up!',
];

interface CompanionChatModalProps {
  visible: boolean;
  onClose: () => void;
  seed: string;
  spriteId?: PixelSpriteId;
  context: CompanionContext;
}

export default function CompanionChatModal({ visible, onClose, seed, spriteId, context }: CompanionChatModalProps) {
  const { colors } = useAppTheme();
  const timeInfo = getCompanionTimeState();
  const [messages, setMessages] = useState<ChatMsg[]>([
    { id: 'welcome', role: 'buddy', text: timeInfo.greeting },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    void hapticTabSelect();
    setInput('');
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: q }]);
    setBusy(true);
    try {
      const reply = await askCompanion(q, context);
      setMessages((prev) => [...prev, { id: `b-${Date.now()}`, role: 'buddy', text: reply }]);
      void hapticGoalCelebration();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end' }}>
        <Card
          style={{
            backgroundColor: colors.bg,
            borderColor: colors.line,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            borderBottomLeftRadius: 0,
            borderBottomRightRadius: 0,
            maxHeight: '88%',
            paddingHorizontal: 16,
            paddingTop: 18,
            paddingBottom: 24,
            gap: 14,
          }}
        >
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <PixelAvatar spriteId={spriteId} seed={seed} size={42} />
              <View>
                <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>
                  Cozy Nutrition Buddy
                </Text>
                <Text style={{ color: colors.muted, fontSize: 12 }}>
                  {timeInfo.state === 'sleepy' ? '💤 Sleepy night mode' : timeInfo.state === 'waking' ? '🌱 Waking up' : '✨ Ready to help'}
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityLabel="Close companion chat"
              onPress={() => {
                void hapticTabSelect();
                onClose();
              }}
            >
              <X color={colors.muted} size={22} />
            </Pressable>
          </View>

          <ScrollView style={{ maxHeight: 280 }} contentContainerStyle={{ gap: 10 }}>
            {messages.map((m) => (
              <View
                key={m.id}
                style={{
                  alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                  backgroundColor: m.role === 'user' ? colors.coral : colors.card,
                  borderRadius: 16,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  maxWidth: '85%',
                  borderWidth: m.role === 'buddy' ? 1 : 0,
                  borderColor: colors.line,
                }}
              >
                <Text style={{ color: m.role === 'user' ? colors.onAccent : colors.text, fontSize: 14, lineHeight: 20 }}>
                  {m.text}
                </Text>
              </View>
            ))}
          </ScrollView>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {QUICK_PROMPTS.map((qp) => (
              <Pressable
                key={qp}
                onPress={() => void send(qp)}
                style={[s.pill, { backgroundColor: colors.cardInner, flexDirection: 'row', alignItems: 'center', gap: 6 }]}
              >
                <Sparkles color={colors.coral} size={13} />
                <Text style={{ color: colors.text, fontSize: 12 }}>{qp}</Text>
              </Pressable>
            ))}
          </ScrollView>

          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <TextInput
              accessibilityLabel="Ask your nutrition buddy"
              placeholder="Ask about protein, cravings, or motivation…"
              placeholderTextColor={colors.muted}
              value={input}
              onChangeText={setInput}
              onSubmitEditing={() => void send(input)}
              style={[s.input, { flex: 1, flexBasis: 0, minWidth: 0, backgroundColor: colors.cardInner, color: colors.text, borderColor: colors.line }]}
            />
            <Pressable
              accessibilityLabel="Send message"
              disabled={busy || !input.trim()}
              onPress={() => void send(input)}
              style={{
                backgroundColor: colors.coral,
                padding: 13,
                borderRadius: 12,
                opacity: busy || !input.trim() ? 0.5 : 1,
              }}
            >
              <Send color={colors.onAccent} size={18} />
            </Pressable>
          </View>
        </Card>
      </View>
    </Modal>
  );
}
