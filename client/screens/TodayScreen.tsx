import HydrationCard from '../HydrationCard';
import WeeklyCoachCard from '../WeeklyCoachCard';
import FestiveBanner from '../FestiveBanner';
import ReshapeBuddy, { type BuddyMood } from '../ReshapeBuddy';
import PixelAvatar from '../PixelAvatar';
import { useUserPixelSprite } from '../PixelAvatarPicker';
import MicronutrientsCard from '../MicronutrientsCard';
import FoodSprite from '../FoodSprite';
import CompanionChatModal from '../CompanionChatModal';
import PixelGardenCard from '../PixelGardenCard';
import { applyFestiveCalorieBoost, getFestivalForDate } from '../../src/data/indianFestivals';
import React, {useState} from 'react';
import {View,Text,Pressable,Image,Platform,useWindowDimensions} from 'react-native';
import {router} from 'expo-router';
import {ChevronLeft,ChevronRight,Plus,Trash2,Flame} from 'lucide-react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import CalorieRing from '../../src/components/CalorieRing';
import HealthSummaryCard from '../HealthSummaryCard';
import {hapticRingTick} from '../../src/utils/haptics';
import {useNutrition} from '../../src/store';
import {sumMacros,calculateWeeklySummary} from '../../shared/nutrition';
import {rebalanceRemainingMacros} from '../../shared/algorithms';
import {localDate,shiftDate,parseLocalDate} from '../../shared/dates';
import {dailyQuote} from '../../shared/quotes';
import type {MealType} from '../../shared/types';
import {C,s,Page,Card,Button,Heading,Progress} from '../ui';
const photos={toast:require('../../assets/foods/toast.jpg'),latte:require('../../assets/foods/latte.jpg'),bowl:require('../../assets/foods/bowl.jpg'),yogurt:require('../../assets/foods/yogurt.jpg'),almonds:require('../../assets/foods/almonds.jpg')};
function foodPhoto(food:{name:string,image?:string}){if(food.image)return {uri:food.image};const name=food.name.toLowerCase();return name.includes('toast')?photos.toast:name.includes('latte')||name.includes('coffee')?photos.latte:name.includes('yogurt')||name.includes('berries')?photos.yogurt:name.includes('almond')?photos.almonds:photos.bowl;}
export default function TodayScreen(){
 const n=useNutrition(),wide=useWindowDimensions().width>1050;const today=localDate();
 const entries=n.logs.filter(l=>l.date===n.selectedDate),waterMl=n.waterLogs.filter(l=>l.date===n.selectedDate).reduce((sum,l)=>sum+l.amountMl,0),total=sumMacros(entries),remaining=rebalanceRemainingMacros(n.goals,total),week=calculateWeeklySummary(n.logs,n.goals,n.selectedDate);
 const [error,setError]=useState('');
 const [festiveMode,setFestiveMode]=useState(false);
 const [chatOpen,setChatOpen]=useState(false);
 const {spriteId}=useUserPixelSprite(n.user?.id??n.profile.displayName);
 const festival=getFestivalForDate(n.selectedDate);
 const activeCalorieGoal=applyFestiveCalorieBoost(n.goals.calories, Boolean(festival?.isFeastDay && festiveMode));
 const buddyMood:BuddyMood=festival?'festive':entries.length===0?'sleepy':total.protein>=n.goals.protein?'flexing':'happy';
 const select=(date:string)=>{void hapticRingTick();n.setSelectedDate(date)};
 return <Page><Heading eyebrow="MAKE EVERY BITE COUNT" title="Your day, in balance." subtitle="A little awareness. A healthier you." action={<Button title="＋  Log food" onPress={()=>router.push('/log')}/>}/>
 <Card><Text style={s.eyebrow}>TODAY’S LITTLE BOOST</Text><Text style={{color:C.text,fontSize:17,lineHeight:25,fontWeight:'600'}}>“{dailyQuote(today)}”</Text><Text style={s.sub}>A new quote every day.</Text></Card>
 <FestiveBanner selectedDate={n.selectedDate} festiveMode={festiveMode} onToggleFestiveMode={()=>setFestiveMode(v=>!v)}/>
 <ReshapeBuddy mood={buddyMood} streak={n.streak.current} spriteId={spriteId} onPress={()=>setChatOpen(true)}/>
 <PixelGardenCard calories={total.calories} calorieGoal={activeCalorieGoal} protein={total.protein} proteinGoal={n.goals.protein} waterMl={waterMl} mealsLogged={entries.length}/>
 <Card><View style={[s.row,{flexWrap:'wrap',alignItems:'center'}]}><PixelAvatar spriteId={spriteId} size={42} onPress={()=>setChatOpen(true)}/><View style={[s.pill,{flexDirection:'row',gap:7}]}><Flame color={C.coral} size={16}/><Text style={{color:C.coral,fontWeight:'600'}}>{n.streak.current} day streak</Text></View><View style={[s.pill,{flexDirection:'row',gap:7}]}><Text style={{fontSize:15}}>❄️</Text><Text style={{color:C.blue,fontWeight:'700'}}>{n.streak.freezes} freeze{n.streak.freezes===1?'':'s'}</Text></View><Text style={s.sub}>Best streak · {n.streak.longest} days</Text></View><Text style={s.sub}>Log food on the same day to grow your streak. Backfilled food counts in your diary, not your streak. Every 5 streak days earns 1 freeze, up to 3. A freeze auto protects 1 missed day. Next freeze in {n.streak.nextFreezeIn} day{n.streak.nextFreezeIn===1?'':'s'}.</Text>{n.streak.protectedDates.length>0&&<Text style={{color:C.blue,fontSize:12}}>Freeze protected: {n.streak.protectedDates.join(', ')}</Text>}</Card>
 <View style={[s.row,{flexWrap:'wrap'}]}><View style={s.row}><Pressable accessibilityLabel="Previous day" onPress={()=>select(shiftDate(n.selectedDate,-1))}><ChevronLeft color={C.muted}/></Pressable><Text style={s.label}>{n.selectedDate===today?'Today':parseLocalDate(n.selectedDate).toLocaleDateString('en-US',{month:'long',day:'numeric'})}</Text><Pressable accessibilityLabel="Next day" onPress={()=>select(shiftDate(n.selectedDate,1))}><ChevronRight color={C.muted}/></Pressable></View><View style={{flexDirection:'row',gap:5}}>{Array.from({length:7},(_,i)=>shiftDate(today,i-6)).map(d=><Pressable key={d} accessibilityLabel={'Select '+d} onPress={()=>select(d)} style={[s.pill,{paddingHorizontal:11},d===n.selectedDate&&{backgroundColor:'#FF6B4A20'}]}><Text style={{color:d===n.selectedDate?C.coral:C.muted}}>{parseLocalDate(d).getDate()}</Text></Pressable>)}</View></View>
 <View style={{flexDirection:wide?'row':'column',gap:20}}><Card style={{flex:1}}><Text style={s.label}>Calorie budget</Text><CalorieRing consumed={total.calories} goal={activeCalorieGoal} dateKey={n.selectedDate}/><View style={s.row}><Text style={s.sub}>Consumed {total.calories} kcal</Text><Text style={s.sub}>Daily goal {activeCalorieGoal} kcal</Text></View></Card><Card style={{flex:1}}><Text style={s.label}>Your macros</Text>{(['protein','carbs','fat'] as const).map((key,i)=><View key={key} style={{gap:12,marginVertical:8}}><View style={s.row}><Text style={s.label}>{key.charAt(0).toUpperCase()+key.slice(1)}</Text><Text style={s.sub}>{Math.round(total[key])} / {n.goals[key]} g</Text></View><Progress value={total[key]/n.goals[key]} color={[C.green,C.blue,C.yellow][i]!}/><Text style={s.sub}>{Math.max(0,Math.round(n.goals[key]-total[key]))} g left to reach your goal</Text></View>)}</Card></View>
 <Card><Text style={s.label}>Diary completeness</Text><Text style={s.sub}>Confirm past days only after logging everything you ate and drank. Editing a meal reopens that day.</Text>{n.selectedDate<today?<Button title={n.completedDays.includes(n.selectedDate)?'Mark diary incomplete':'Confirm complete diary'} secondary onPress={()=>void n.setDayComplete(n.selectedDate,!n.completedDays.includes(n.selectedDate)).then(()=>setError('')).catch(e=>setError(e.message))}/>:<Text style={s.sub}>You can confirm this diary tomorrow.</Text>}{!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}</Card>
 <HydrationCard/><WeeklyCoachCard/><HealthSummaryCard/><MicronutrientsCard entries={entries}/><Heading eyebrow="EVERYDAY NOURISHMENT" title="Your meals" subtitle={entries.length+' foods logged'}/>
 {(['breakfast','lunch','dinner','snack'] as MealType[]).map(meal=>{const foods=entries.filter(f=>f.meal===meal),label=meal==='snack'?'Snacks':meal.charAt(0).toUpperCase()+meal.slice(1);return <Card key={meal}><View style={s.row}><Text style={s.label}>{label} · {sumMacros(foods).calories} kcal</Text><Pressable accessibilityLabel={'Add '+label} onPress={()=>router.push({pathname:'/log',params:{meal}})}><Plus color={C.coral}/></Pressable></View>{foods.map(food=>{const remove=()=>void n.deleteFood(food.id).catch(()=>{});const row=<View style={s.row}>{food.image?<Image source={foodPhoto(food)} style={{width:46,height:46,borderRadius:11}}/>:<FoodSprite name={food.name} size={44}/>}<View style={{flex:1,gap:5}}><Text style={s.label}>{food.name}</Text><Text style={s.sub}>{food.serving} · P {food.macros.protein} · C {food.macros.carbs} · F {food.macros.fat}</Text></View><Text style={s.sub}>{food.macros.calories} kcal</Text><Pressable accessibilityLabel={'Delete '+food.name} onPress={remove}><Trash2 size={17} color={C.muted}/></Pressable></View>;return Platform.OS==='web'?<View key={food.id}>{row}</View>:<Swipeable key={food.id} renderRightActions={()=><Button title={'Delete '+food.name} onPress={remove}/>}>{row}</Swipeable>})}{!foods.length&&<Text style={s.sub}>Add your {label.toLowerCase()} to start logging.</Text>}</Card>})}
 <Card><Text style={s.label}>A little perspective</Text><Text style={s.sub}>Suggested remaining: {remaining.calories} kcal · P {remaining.protein} g · C {remaining.carbs} g · F {remaining.fat} g. Protein comes first within your remaining calorie budget.</Text><Text style={{color:C.green}}>{week.loggedDays} days nourished this week</Text></Card>
 <CompanionChatModal visible={chatOpen} onClose={()=>setChatOpen(false)} seed={n.user?.id??n.profile.displayName} spriteId={spriteId} context={{remainingCalories:activeCalorieGoal-total.calories,remainingProtein:n.goals.protein-total.protein,streak:n.streak.current,mealsCount:entries.length}}/>
 </Page>;
}

