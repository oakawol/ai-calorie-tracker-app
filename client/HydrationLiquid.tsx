import React, {useEffect} from 'react';
import {Platform, View} from 'react-native';
import Svg, {Rect} from 'react-native-svg';
import Animated, {useAnimatedProps, useSharedValue, withTiming} from 'react-native-reanimated';
const Fill = Animated.createAnimatedComponent(Rect);
export default function HydrationLiquid({fraction}: {fraction: number}) {
 const level = useSharedValue(fraction);
 useEffect(() => {level.value = withTiming(fraction, {duration: 650});}, [fraction, level]);
 const animated = useAnimatedProps(() => ({y: 84*(1-level.value), height: 84*level.value}));
 return <View accessibilityLabel="Hydration level" accessibilityRole="progressbar" accessibilityValue={{min:0,max:100,now:Math.round(fraction*100)}} style={{height:84,overflow:'hidden',borderRadius:14,backgroundColor:'#60A5FA0D',borderWidth:1,borderColor:'#60A5FA25'}}><Svg width="100%" height="84" preserveAspectRatio="none" viewBox="0 0 300 84">{Platform.OS==='web'?<Rect x={0} y={84*(1-fraction)} width={300} height={84*fraction} fill="#60A5FA" opacity={.35}/>:<Fill x={0} width={300} fill="#60A5FA" opacity={.35} animatedProps={animated}/>}</Svg></View>;
}
