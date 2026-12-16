import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Text, TextInput, AppState} from 'react-native';
import {useFocusEffect} from 'expo-router';
import {AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState} from 'expo-audio';
import {audioUriToPayload, estimateVoiceMeal} from '../src/services/voiceMealLogger';
import type {Food} from '../shared/types';
import {Card, Button, s, C} from './ui';
import {useAiProcessing} from './AiProcessing';
import {aiJobKey} from '../shared/aiProcessing';
export default function VoiceMealCard({onPreview}: {onPreview: (food:Food)=>void}) {
 const aiProcessing=useAiProcessing();
 const recorder=useAudioRecorder(RecordingPresets.HIGH_QUALITY), state=useAudioRecorderState(recorder,250);
 const [text,setText]=useState(''), [busy,setBusy]=useState(false), [error,setError]=useState(''), [uri,setUri]=useState<string|null>(null);
 const focused=useRef(false), recording=useRef(false);
 const stop=useCallback(async()=>{try{if(recorder.isRecording)await recorder.stop();}finally{recording.current=false;await setAudioModeAsync({allowsRecording:false}).catch(()=>{});if(focused.current)setUri(recorder.uri);}},[recorder]);
 useFocusEffect(useCallback(()=>{focused.current=true;return()=>{focused.current=false;void stop().catch(()=>{});};},[stop]));
 useEffect(()=>{const sub=AppState.addEventListener('change',value=>{if(value!=='active')void stop().catch(()=>{});});return()=>sub.remove();},[stop]);
 useEffect(()=>{if(!state.isRecording&&recording.current)void stop().catch(()=>{});},[state.isRecording,stop]);
 async function act(fn:()=>Promise<void>){setBusy(true);setError('');try{await fn();}catch(e){if(focused.current)setError(e instanceof Error?e.message:'Please try again.');}finally{if(focused.current)setBusy(false);}}
 async function start(){const permission=await AudioModule.requestRecordingPermissionsAsync();if(!focused.current)return;if(!permission.granted)throw new Error('Microphone access was declined. Type your meal below instead.');try{await setAudioModeAsync({allowsRecording:true,playsInSilentMode:true});await recorder.prepareToRecordAsync();if(!focused.current){await stop();return;}setUri(null);recorder.recordForDuration(60);recording.current=true;}catch(e){await setAudioModeAsync({allowsRecording:false}).catch(()=>{});throw e;}}
 function analyze(audio:boolean){
  const mealText=text.trim();
  const audioUri=uri;
  setError('');
  aiProcessing.startAiJob({
   key:aiJobKey(audio?'voice-audio':'voice-text',audio?String(audioUri):mealText),
   title:audio?'Understanding your recording':'Understanding your meal',
   detail:audio?'Working out the food and quantity from your recording.':mealText,
   statuses:['Hang tight. Loading the macros.',audio?'Listening to what you said and identifying the food.':'Identifying the food and quantity.','Working out the calories, protein, carbs and fat.','Almost there. Bringing you the result.'],
   readyLabel:'Your voice meal is ready',
   resultRoute:'/log',
   task:async signal=>estimateVoiceMeal(audio?await audioUriToPayload(audioUri!):{text:mealText},signal),
   onResult:estimate=>onPreview({id:'voice-'+Date.now(),name:estimate.food_name,serving:estimate.serving_description,source:'ai_scan',transcript:estimate.transcript,fiber:estimate.fiber_g,sugar:estimate.sugar_g,ingredients:estimate.ingredients,missingNutrients:estimate.unknown_nutrients?.length?[...estimate.unknown_nutrients]:undefined,macros:{calories:estimate.estimated_calories,protein:estimate.protein_g,carbs:estimate.carbs_g,fat:estimate.fat_g}}),
   onError:error=>setError(error.message),
   onCancel:()=>setError('AI meal check cancelled.'),
  });
 }
 return <Card><Text style={s.label}>Tell us about your meal</Text><Text style={s.sub}>Describe your foods and quantities. Record up to 60 seconds, then choose Analyze audio to send it for an estimate. Review before adding to your diary.</Text><Button title={state.isRecording?'Stop recording':'Record meal'} disabled={busy} onPress={()=>void act(()=>recorder.isRecording?stop():start())}/>{state.isRecording&&<Text style={s.sub}>Recording · {Math.floor(state.durationMillis/1000)} / 60 seconds</Text>}{!!uri&&!state.isRecording&&<Button title="Analyze audio" disabled={busy} onPress={()=>analyze(true)}/>}<TextInput accessibilityLabel="Meal description" multiline maxLength={2000} placeholder="I had two rotis, a bowl of dal and some rice…" placeholderTextColor={C.muted} value={text} onChangeText={setText} style={[s.input,{minHeight:100}]}/><Button title="Estimate typed meal" secondary disabled={busy||state.isRecording||!text.trim()} onPress={()=>analyze(false)}/>{busy&&<Text style={s.sub}>Working…</Text>}{!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}</Card>;
}
