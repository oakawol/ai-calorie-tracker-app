import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { Activity, Leaf } from 'lucide-react-native';
import { C, Card, s } from './ui';

export function ScoreRing({ label, score, color, size = 92, note }: { label: string; score: number; color: string; size?: number; note?: string }) {
  const safe = Math.max(0, Math.min(100, Math.round(score)));
  const radius = size / 2 - 8;
  const circumference = 2 * Math.PI * radius;
  return <View style={{ flex: 1, minWidth: 92, alignItems: 'center', gap: 5 }}>
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={radius} stroke={C.cardInner} strokeWidth={9} fill="none" />
        <G transform={'rotate(-90 ' + size / 2 + ' ' + size / 2 + ')'}>
          <Circle cx={size / 2} cy={size / 2} r={radius} stroke={color} strokeWidth={9} fill="none" strokeLinecap="round"
            strokeDasharray={String(circumference)} strokeDashoffset={circumference * (1 - safe / 100)} />
        </G>
      </Svg>
      <Text style={{ color: C.text, fontSize: size > 100 ? 30 : 24, fontWeight: '900' }}>{safe}</Text>
    </View>
    <Text style={{ color: C.text, fontSize: 13, fontWeight: '800', textAlign: 'center' }}>{label}</Text>
    {!!note && <Text style={[s.sub, { fontSize: 11, lineHeight: 15, textAlign: 'center' }]}>{note}</Text>}
  </View>;
}

export default function BalanceBoard({ nutrition, activity, nutritionNote, activityNote }: {
  nutrition: number;
  activity: number;
  nutritionNote?: string;
  activityNote?: string;
}) {
  return <Card style={{ padding: 18, gap: 12 }}>
    <View style={s.row}>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={s.eyebrow}>BALANCE BOARD</Text>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '800' }}>Nutrition and Activity</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <Leaf color={C.green} size={17} />
        <Activity color={C.blue} size={17} />
      </View>
    </View>
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <ScoreRing label="Nutrition" score={nutrition} color={C.green} size={84} note={nutritionNote} />
      <ScoreRing label="Activity" score={activity} color={C.blue} size={84} note={activityNote} />
    </View>
  </Card>;
}
