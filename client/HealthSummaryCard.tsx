import React, {useCallback, useEffect, useState} from 'react';
import {AppState, Text, View} from 'react-native';
import {useFocusEffect} from 'expo-router';
import {useNutrition} from '../src/store';
import {getHealthStatus, readHealthSummary, type HealthSummary} from '../src/services/healthKit';
import {Card, C, s} from './ui';
export default function HealthSummaryCard() {
 const n=useNutrition(), owner=n.user?.id;
 const [summary,setSummary]=useState<HealthSummary|null>(null), [error,setError]=useState(''), [connected,setConnected]=useState(false);
 const refresh=useCallback(()=>{let active=true;setError('');setSummary(null);void getHealthStatus(owner).then(async status=>{if(!active)return;setConnected(status.enabled);if(status.enabled){const data=await readHealthSummary(n.selectedDate,owner);if(active)setSummary(data);}}).catch(()=>{if(active)setError('Apple Health could not load activity. Try Sync Apple Health in Profile.');});return()=>{active=false;};},[owner,n.selectedDate,n.healthSyncMessage]);
 useFocusEffect(refresh);
 useEffect(()=>{let cancel:(()=>void)|undefined;const sub=AppState.addEventListener('change',state=>{if(state==='active'){cancel?.();cancel=refresh();}});return()=>{cancel?.();sub.remove();};},[refresh]);
 if(!connected)return null;
 return <Card><Text style={s.label}>Apple Health activity</Text><View style={[s.row,{flexWrap:'wrap'}]}>{[['Steps',summary?.steps?.toLocaleString()??'—'],['Active energy',summary?.activeCalories==null?'—':Math.round(summary.activeCalories)+' kcal'],['Latest weight',summary?.weightKg==null?'—':summary.weightKg.toFixed(1)+' kg'],['Sleep',summary?.sleepMinutes==null?'—':Math.floor(summary.sleepMinutes/60)+'h '+(summary.sleepMinutes%60)+'m'],['Workouts',summary?.workouts==null?'—':String(summary.workouts)]].map(([label,value])=><View key={label} style={{gap:7}}><Text style={{color:C.blue,fontSize:23,fontWeight:'600'}}>{value}</Text><Text style={s.sub}>{label}</Text></View>)}</View><Text style={s.sub}>Activity provides context and does not increase your food budget. Missing readings can mean no data or restricted Apple Health access.</Text>{!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}</Card>;
}
