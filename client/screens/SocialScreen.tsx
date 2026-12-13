import React, { useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Droplets, Flame, Heart, MessageCircle, Send, Sparkles, Trophy } from 'lucide-react-native';
import { useNutrition } from '../../src/store';
import { localDate } from '../../shared/dates';
import { sumMacros } from '../../shared/nutrition';
import { hapticGoalCelebration, hapticTabSelect } from '../../src/utils/haptics';
import PixelAvatar, { PIXEL_SPRITES, type PixelSpriteId } from '../PixelAvatar';
import { C, Card, Heading, Page, Button, s } from '../ui';

export default function SocialScreen() {
  const n = useNutrition();
  const today = localDate();
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState('');
  const todayLogs = n.logs.filter((log) => log.date === today);
  const todayMacros = sumMacros(todayLogs);
  const todayWater = n.waterLogs.filter((log) => log.date === today).reduce((sum, log) => sum + log.amountMl, 0);
  const proteinGoal = n.profile.proteinGoalG ?? n.goals.protein;
  const waterGoal = n.profile.waterGoalMl ?? n.goals.waterMl ?? 2500;
  const spriteId = PIXEL_SPRITES.some((item) => item.id === n.profile.avatarId) ? (n.profile.avatarId as PixelSpriteId) : undefined;

  const shareable = useMemo(() => {
    const items: { title: string; value: string; detail: string }[] = [];
    if (todayMacros.protein >= proteinGoal && proteinGoal > 0) {
      items.push({
        title: 'Protein goal met',
        value: `${Math.round(todayMacros.protein)} g protein`,
        detail: `Goal ${proteinGoal} g · ${Math.round(todayMacros.protein - proteinGoal)} g over`,
      });
    }
    if (todayWater >= waterGoal && waterGoal > 0) {
      items.push({
        title: 'Hydration goal met',
        value: `${(todayWater / 1000).toFixed(2)} L water`,
        detail: `Goal ${(waterGoal / 1000).toFixed(2)} L · ${todayWater - waterGoal} ml over`,
      });
    }
    const todayWorkouts = n.workouts.filter((workout) => workout.date === today);
    if (todayWorkouts.length > 0) {
      items.push({
        title: 'Workout completed',
        value: todayWorkouts.map((workout) => workout.title).join(' and '),
        detail: `${todayWorkouts.reduce((sum, workout) => sum + workout.minutes, 0)} minutes · ${todayWorkouts.reduce((sum, workout) => sum + workout.calories, 0)} kcal burned`,
      });
    }
    if (n.streak.current >= 3) {
      items.push({
        title: 'Logging streak growing',
        value: `${n.streak.current} day streak`,
        detail: `Longest streak ${n.streak.longest} days`,
      });
    }
    return items;
  }, [todayMacros.protein, proteinGoal, todayWater, waterGoal, n.workouts, today, n.streak]);

  const alreadyShared = (title: string) => n.milestones.some((milestone) => milestone.date === today && milestone.title === title);

  return (
    <Page>
      <Heading eyebrow="FRIENDS AND SMALL WINS" title="Social" subtitle="Milestones from your circle, with sprite avatars and real numbers only." />
      <Card>
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          <PixelAvatar spriteId={spriteId} seed={n.user?.id ?? n.profile.displayName} size={64} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={s.label}>Share my milestone</Text>
            <Text style={s.sub}>
              Today protein {Math.round(todayMacros.protein)} of {proteinGoal} g · water {(todayWater / 1000).toFixed(2)} of {(waterGoal / 1000).toFixed(2)} L
            </Text>
          </View>
          <Trophy color={C.coral} size={24} />
        </View>
        {shareable.length === 0 && (
          <Text style={s.sub}>No goal is met yet today. Hit your protein or hydration goal, finish a workout, or grow your streak and a share button appears here from your real data.</Text>
        )}
        {shareable.map((item) => (
          <View key={item.title} style={{ backgroundColor: C.cardInner, borderRadius: 14, padding: 14, gap: 8 }}>
            <Text style={{ color: C.text, fontWeight: '800' }}>{item.title}</Text>
            <Text style={s.sub}>{item.value} · {item.detail}</Text>
            <Button
              title={alreadyShared(item.title) ? 'Shared today' : `Share ${item.title.toLowerCase()}`}
              secondary={alreadyShared(item.title)}
              disabled={alreadyShared(item.title)}
              onPress={() => void n.addMilestone({ date: today, title: item.title, value: item.value, detail: item.detail })
                .then(() => { void hapticGoalCelebration(); setMessage('Milestone shared to the feed.'); })
                .catch((error) => setMessage(error instanceof Error ? error.message : 'Could not share milestone.'))}
            />
          </View>
        ))}
        {!!message && <Text accessibilityRole="alert" style={s.sub}>{message}</Text>}
      </Card>

      <Text style={s.label}>Milestone feed</Text>
      {n.milestones.length === 0 && (
        <Card>
          <Sparkles color={C.coral} size={26} />
          <Text style={s.label}>Your feed is quiet for now</Text>
          <Text style={s.sub}>
            Friends milestones appear here when they meet protein and hydration goals. We never fill this feed with fake friends or invented wins. Share your first real milestone above and invite friends to join Oakawol.
          </Text>
        </Card>
      )}
      {n.milestones.map((milestone) => {
        const isProtein = milestone.title.toLowerCase().includes('protein');
        const isWater = milestone.title.toLowerCase().includes('hydration') || milestone.title.toLowerCase().includes('water');
        const Icon = isWater ? Droplets : isProtein ? Flame : Trophy;
        const commentsOpen = !!openComments[milestone.id];
        return (
          <Card key={milestone.id}>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <PixelAvatar spriteId={spriteId} seed={milestone.id} size={52} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontWeight: '800', fontSize: 16 }}>{milestone.title}</Text>
                <Text style={s.sub}>{milestone.date}</Text>
              </View>
              <Icon color={isWater ? C.blue : C.coral} size={24} />
            </View>
            <Text style={{ color: C.coral, fontSize: 27, fontWeight: '800' }}>{milestone.value}</Text>
            <Text style={s.sub}>{milestone.detail}</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                accessibilityLabel={milestone.liked ? 'Unlike milestone' : 'Like milestone'}
                onPress={() => { void hapticTabSelect(); void n.toggleMilestoneLike(milestone.id); }}
                style={[s.pill, { flexDirection: 'row', alignItems: 'center', gap: 7 }, milestone.liked && { backgroundColor: C.coral }]}
              >
                <Heart color={milestone.liked ? C.onAccent : C.coral} size={16} fill={milestone.liked ? C.onAccent : 'transparent'} />
                <Text style={[s.pillText, milestone.liked && { color: C.onAccent }]}>{milestone.likes} likes</Text>
              </Pressable>
              <Pressable
                accessibilityLabel="Toggle milestone comments"
                onPress={() => { void hapticTabSelect(); setOpenComments({ ...openComments, [milestone.id]: !commentsOpen }); }}
                style={[s.pill, { flexDirection: 'row', alignItems: 'center', gap: 7 }]}
              >
                <MessageCircle color={C.muted} size={16} />
                <Text style={s.pillText}>{milestone.comments.length} comments</Text>
              </Pressable>
            </View>
            {commentsOpen && (
              <View style={{ gap: 10 }}>
                {milestone.comments.length === 0 && <Text style={s.sub}>No comments yet. Cheer them on.</Text>}
                {milestone.comments.map((comment, index) => (
                  <View key={`${milestone.id}-${index}`} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                    <PixelAvatar seed={`${milestone.id}-${index}`} size={34} />
                    <Text style={[s.sub, { flex: 1, color: C.text }]}>{comment}</Text>
                  </View>
                ))}
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <TextInput
                    accessibilityLabel="Write a comment"
                    placeholder="Write a kind comment"
                    placeholderTextColor={C.muted}
                    value={commentDrafts[milestone.id] ?? ''}
                    onChangeText={(value) => setCommentDrafts({ ...commentDrafts, [milestone.id]: value })}
                    style={[s.input, { flex: 1 }]}
                  />
                  <Pressable
                    accessibilityLabel="Send comment"
                    onPress={() => {
                      const text = (commentDrafts[milestone.id] ?? '').trim();
                      if (!text) return;
                      void n.commentMilestone(milestone.id, text).then(() => setCommentDrafts({ ...commentDrafts, [milestone.id]: '' }));
                    }}
                    style={{ backgroundColor: C.coral, borderRadius: 999, padding: 12 }}
                  >
                    <Send color={C.onAccent} size={17} />
                  </Pressable>
                </View>
              </View>
            )}
          </Card>
        );
      })}
    </Page>
  );
}
