import React,{useLayoutEffect,useMemo,useRef,useState} from 'react';
import { View, Text, Alert } from 'react-native';
import Heart from 'lucide-react-native/icons/heart';
import {useNutritionPick} from '../src/store';
import type {Food,MealType} from '../shared/types';
import {combineFoods,createSavedFoodLookup} from '../shared/foodHistory';
import {hapticButtonPress,hapticStrongSelection,hapticTabSelect} from '../src/utils/haptics';
import {C,s,Card,Button} from './ui';
import PrivateMealPhoto from './PrivateMealPhoto';
import { FeedbackPressable } from './Motion';
import {createTapGuard} from '../shared/tapGuard';
const EMPTY_KEYS: ReadonlySet<string> = new Set();
export function FoodLibrary({meal,onPreview,onTabChange}:{meal:MealType,onPreview:(food:Food)=>void,onTabChange?:(tab:string)=>void}){
 const n=useNutritionPick(['addFood', 'addSavedFood', 'recentFoods', 'removeSavedFood', 'saveRoutine', 'savedFoods', 'selectedDate', 'user']);
 const [tab,setTab]=useState('Discover');
 const scope=useMemo(()=>({ owner:n.user?.id, date:n.selectedDate, meal, adds:createTapGuard(), busy:false }),[n.user?.id,n.selectedDate,meal]);
 const active=useRef<typeof scope | null>(null);
 useLayoutEffect(()=>{
   active.current=scope;
   return ()=>{active.current=null;};
 },[scope]);
 const [notice,setNotice]=useState<{scope:typeof scope;text:string}|null>(null);
 const [busyScope,setBusyScope]=useState<typeof scope|null>(null);
 const [pending,setPending]=useState<{scope:typeof scope;keys:ReadonlySet<string>}|null>(null);
 const message=notice?.scope===scope?notice.text:'';
 const busy=busyScope===scope;
 const addingKeys=pending?.scope===scope?pending.keys:EMPTY_KEYS;
 const act=async(fn:()=>Promise<unknown>,text:string)=>{
   // A native confirmation can outlive the account or screen that opened it.
   if(active.current!==scope||scope.busy)return;
   scope.busy=true;setBusyScope(scope);
   try{await fn();if(active.current===scope)setNotice({scope,text});}
   catch(e){if(active.current===scope)setNotice({scope,text:e instanceof Error?e.message:'Please try again.'});}
   finally{scope.busy=false;if(active.current===scope)setBusyScope(null);}
 };
 const instantAdd=(key:string,fn:()=>Promise<unknown>)=>{
   if(active.current!==scope||!scope.adds.tryStart(key))return;
   void hapticStrongSelection();setNotice(null);
   setPending(prev=>({scope,keys:new Set(prev?.scope===scope?prev.keys:[]).add(key)}));
   void fn().catch(e=>{
     if(active.current===scope)setNotice({scope,text:e instanceof Error?e.message:'Could not save. Food removed. Totals restored.'});
   }).finally(()=>{
     scope.adds.finish(key);
     if(active.current===scope)setPending(prev=>{
       if(prev?.scope!==scope)return prev;
       const keys=new Set(prev.keys);keys.delete(key);return keys.size?{scope,keys}:null;
     });
   });
 };
 const findSavedRoutine=useMemo(()=>{
   let lookup: ReturnType<typeof createSavedFoodLookup> | undefined;
   return (food:Food)=>(lookup??=createSavedFoodLookup(n.savedFoods))(food);
 },[n.savedFoods]);
 const savedSummaries=useMemo(()=>{
   if(tab!=='Saved')return [];
   return n.savedFoods.map(routine=>{
     let calories=0;const names:string[]=[];
     for(const food of routine.foods){names.push(food.name);calories+=food.macros.calories;}
     return names.join(' + ')+' · '+Math.round(calories)+' kcal · '+routine.meal;
   });
 },[tab,n.savedFoods]);
 const isLiked=(food:Food)=>Boolean(findSavedRoutine(food));
 const toggleLike=async(food:Food)=>{if(active.current!==scope||scope.busy)return;void hapticButtonPress();const existing=findSavedRoutine(food);if(existing){await act(()=>n.removeSavedFood(existing.id),food.name+' removed from Saved.')}else{await act(()=>n.saveRoutine(food.name,[food],meal),food.name+' added to Saved ❤️')}};
 const history=n.recentFoods;
 return <><View style={{flexDirection:'row',gap:7,flexWrap:'wrap'}}>{['Discover','Recent','Saved'].map(value=><FeedbackPressable key={value} accessibilityRole="tab" accessibilityLabel={value} accessibilityState={{selected:tab===value}} onPress={()=>{void hapticTabSelect();setTab(value);onTabChange?.(value)}} style={[s.pill,tab===value&&{backgroundColor:'#FF6B4A20'}]}><Text style={{color:tab===value?C.coral:C.muted}}>{value}</Text></FeedbackPressable>)}</View>
 {(tab==='Recent')&&<Card><Text style={s.label}>{'Recent foods'}</Text><Text style={s.sub}>Add one serving to the selected diary and meal. Your history stays available after diary deletion.</Text>{!history.length&&<Text style={s.sub}>Log your first food to build your history.</Text>}{history.slice(0,20).map(food=>{const liked=isLiked(food);return <View key={food.id} style={{gap:8,borderTopWidth:1,borderColor:C.line,paddingTop:12}}><FeedbackPressable accessibilityLabel={'Preview history '+food.name} onPress={()=>{if(active.current===scope)onPreview(food)}} onLongPress={()=>void toggleLike(food)} style={{flexDirection:'row',alignItems:'center',gap:13}}><PrivateMealPhoto food={food} size={54}/><View style={{flex:1,minWidth:0,gap:4}}><Text style={s.label}>{food.name}</Text><Text style={s.sub}>{food.serving} · {Math.round(food.macros.calories)} kcal · {food.logCount} logs</Text><Text style={[s.sub,{fontSize:11,color:C.green}]}>P {food.macros.protein}g · C {food.macros.carbs}g · F {food.macros.fat}g</Text></View></FeedbackPressable><FeedbackPressable accessibilityLabel={liked?'Unlike '+food.name:'Like and save '+food.name} onPress={()=>void toggleLike(food)} style={{alignSelf:'flex-start',padding:6}}><Heart size={22} color={liked?'#FF4D6D':C.muted} fill={liked?'#FF4D6D':'transparent'}/></FeedbackPressable><Button title={'+ Add one'} accessibilityLabel={'Add one serving of '+food.name} secondary disabled={addingKeys.has('recent:'+food.id+':'+meal)} onPress={()=>instantAdd('recent:'+food.id+':'+meal,()=>n.addFood(food,meal))}/></View>})}</Card>}
 {tab==='Saved'&&<Card><Text style={s.label}>Saved / Routine</Text><Text style={s.sub}>Your regular meals, ready in a tap. Routine additions go to the selected day and meal.</Text>{!n.savedFoods.length&&<Text style={s.sub}>Bookmark a food from its preview and it will stay here.</Text>}{n.savedFoods.map((routine,index)=><View key={routine.id} style={{gap:10,borderTopWidth:1,borderColor:C.line,paddingTop:14}}><FeedbackPressable accessibilityLabel={'Preview '+routine.name} accessibilityHint='Long press to remove from Saved' onPress={()=>{if(active.current===scope&&routine.foods[0])onPreview(combineFoods(routine.name,routine.foods))}} onLongPress={()=>Alert.alert('Remove from Saved?',routine.name,[{text:'Keep it',style:'cancel'},{text:'Remove',style:'destructive',onPress:()=>void act(()=>n.removeSavedFood(routine.id),'Routine removed.')}])} style={{flexDirection:'row',alignItems:'center',gap:13}}>{routine.foods[0]&&<PrivateMealPhoto food={routine.foods[0]} size={54}/>}<View style={{flex:1,minWidth:0,gap:4}}><Text style={s.label}>{routine.name}</Text><Text style={s.sub}>{savedSummaries[index]}</Text></View></FeedbackPressable><Button title={'+ Add one'} accessibilityLabel={'Add one '+routine.name} disabled={addingKeys.has('saved:'+routine.id+':'+meal)} onPress={()=>instantAdd('saved:'+routine.id+':'+meal,()=>n.addSavedFood(routine.id,{meal}))}/><Button title={'Remove routine '+routine.name} secondary disabled={busy} onPress={()=>void act(()=>n.removeSavedFood(routine.id),'Routine removed.')}/></View>)}</Card>}
{!!message&&<Text accessibilityRole="alert" style={s.sub}>{message}</Text>}</>;
}
