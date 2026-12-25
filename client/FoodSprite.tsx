import React, { useEffect } from 'react';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { C } from './ui';
import Svg, { Circle, Ellipse, Path, Polygon, Rect } from 'react-native-svg';

interface FoodSpriteProps {
  name: string;
  category?: string;
  brand?: string;
  barcode?: string;
  size?: number;
}

type SpriteKind =
  | 'roti' | 'paratha' | 'dal' | 'sabzi' | 'rice' | 'biryani' | 'apple' | 'banana'
  | 'mango' | 'citrus' | 'berries' | 'grapes' | 'pineapple' | 'fruit' | 'chai'
  | 'coffee' | 'drink' | 'juice' | 'samosa' | 'pakoda' | 'paneer' | 'chicken'
  | 'egg' | 'fish' | 'meat' | 'milk' | 'yogurt' | 'sweet' | 'cake' | 'icecream'
  | 'burger' | 'pizza' | 'pasta' | 'noodles' | 'sandwich' | 'fries' | 'soup'
  | 'salad' | 'nuts' | 'packaged' | 'bread' | 'dosa' | 'idli' | 'thali' | 'bowl';

export function detectFoodSpriteKind(name: string, category = '', brand = '', barcode = ''): SpriteKind {
  const text = `${name} ${category}`.toLowerCase();
  const has = (...words: string[]) => words.some(word => text.includes(word));
  if (has('biryani', 'pulao', 'pulav')) return 'biryani';
  if (has('paratha', 'parantha', 'thepla', 'puri', 'bhature', 'naan', 'kulcha')) return 'paratha';
  if (has('roti', 'chapati', 'phulka', 'bhakri', 'bread') && !has('sandwich', 'burger')) return has('bread', 'toast') ? 'bread' : 'roti';
  if (has('dal', 'daal', 'sambar', 'rasam', 'rajma', 'chole', 'chana curry', 'lentil')) return 'dal';
  if (has('dosa', 'uttapam', 'uthappam', 'pesarattu', 'appam')) return 'dosa';
  if (has('idli', 'dhokla', 'khaman')) return 'idli';
  if (has('thali', 'meals')) return 'thali';
  if (has('pizza')) return 'pizza';
  if (has('burger')) return 'burger';
  if (has('pasta', 'spaghetti', 'macaroni')) return 'pasta';
  if (has('noodle', 'maggi', 'hakka', 'chowmein')) return 'noodles';
  if (has('sandwich', 'toast')) return 'sandwich';
  if (has('french fries', 'fries', 'wedges')) return 'fries';
  if (has('samosa', 'kachori', 'gujiya')) return 'samosa';
  if (has('pakoda', 'pakora', 'bhaji', 'vada', 'tikki', 'cutlet', 'momos', 'momo', 'roll', 'chaat', 'pani puri', 'bhel')) return 'pakoda';
  if (has('paneer', 'tofu', 'soya chaap')) return 'paneer';
  if (has('chicken', 'murgh', 'murgi')) return 'chicken';
  if (has('egg', 'anda', 'omelette', 'omelet')) return 'egg';
  if (has('fish', 'prawn', 'shrimp', 'crab', 'machli', 'hilsa', 'rohu')) return 'fish';
  if (has('mutton', 'lamb', 'beef', 'pork', 'keema', 'meat')) return 'meat';
  if (has('apple', 'seb')) return 'apple';
  if (has('banana', 'kela')) return 'banana';
  if (has('mango', 'aam')) return 'mango';
  if (has('orange', 'santra', 'lemon', 'nimbu', 'lime', 'citrus', 'grapefruit')) return 'citrus';
  if (has('strawberry', 'blueberry', 'raspberry', 'blackberry', 'berries', 'berry')) return 'berries';
  if (has('grapes', 'angoor')) return 'grapes';
  if (has('pineapple', 'ananas')) return 'pineapple';
  if (has('fruit', 'phal', 'kiwi', 'papaya', 'guava', 'pear', 'peach', 'plum', 'melon', 'watermelon', 'litchi', 'lychee', 'fig', 'dates', 'raisins')) return 'fruit';
  if (has('chai', 'tea')) return 'chai';
  if (has('coffee', 'cappuccino', 'espresso', 'latte')) return 'coffee';
  if (has('juice', 'sharbat', 'soda', 'cola', 'mojito', 'lemonade', 'panna')) return 'juice';
  if (has('lassi', 'curd', 'dahi', 'yogurt', 'yoghurt', 'raita', 'buttermilk', 'chaas')) return 'yogurt';
  if (has('milk', 'doodh', 'shake', 'whey', 'protein')) return 'milk';
  if (has('ice cream', 'icecream', 'kulfi', 'falooda')) return 'icecream';
  if (has('cake', 'brownie', 'pastry', 'muffin', 'cookie', 'biscuit')) return 'cake';
  if (has('sweet', 'mithai', 'laddu', 'laddoo', 'jalebi', 'gulab', 'rasgulla', 'kheer', 'halwa', 'barfi', 'peda', 'modak', 'shrikhand', 'rabri', 'jamun')) return 'sweet';
  if (has('soup', 'shorba')) return 'soup';
  if (has('salad', 'kachumber', 'sprouts')) return 'salad';
  if (has('almond', 'cashew', 'walnut', 'peanut', 'pistachio', 'nuts', 'seeds', 'makhana', 'dry fruit')) return 'nuts';
  if (has('rice', 'chawal', 'khichdi', 'upma', 'poha', 'quinoa', 'oats', 'cereal', 'muesli', 'granola')) return 'rice';
  if (has('sabzi', 'sabji', 'curry', 'masala', 'vegetable', 'gravy', 'bharta', 'kofta', 'korma')) return 'sabzi';
  if (barcode || brand || has('packaged', 'packet', 'chips', 'namkeen')) return 'packaged';
  if (has('drink', 'beverage')) return 'drink';
  return 'bowl';
}

function hash(value: string): number {
  let result = 0;
  for (let i = 0; i < value.length; i++) result = (result * 31 + value.charCodeAt(i)) >>> 0;
  return result;
}

function Bowl({ fill, rim = '#7A4A24' }: { fill: string; rim?: string }) {
  return <>
    <Ellipse cx={24} cy={20} rx={16} ry={5} fill="#FFF7E8" stroke={rim} strokeWidth={1.4} />
    <Ellipse cx={24} cy={20} rx={13.5} ry={3.8} fill={fill} />
    <Path d="M8 20 L40 20 L36 34 Q24 40 12 34 Z" fill="#8A5A2B" stroke="#5D3A18" strokeWidth={1.4} />
    <Path d="M13 27 Q24 31 35 27" stroke="#C68A45" strokeWidth={2} fill="none" />
    <Ellipse cx={24} cy={40} rx={10} ry={2.4} fill="#000" opacity={0.14} />
  </>;
}
function Steam() {
  return <>
    <Path d="M19 13 Q17 9 20 6" stroke="#B8C4C8" strokeWidth={1.7} fill="none" strokeLinecap="round" />
    <Path d="M28 13 Q26 9 29 6" stroke="#B8C4C8" strokeWidth={1.7} fill="none" strokeLinecap="round" />
  </>;
}
function Dots({ points, fill, r = 1.5 }: { points: [number, number][]; fill: string; r?: number }) {
  return <>{points.map(([x, y], i) => <Circle key={i} cx={x} cy={y} r={r} fill={fill} />)}</>;
}
function CuteFace({ cy = 27 }: { cy?: number }) {
  return <>
    <Ellipse cx={15.5} cy={cy + 3.5} rx={3.4} ry={2.2} fill="#FF9EBB" opacity={0.9} />
    <Ellipse cx={32.5} cy={cy + 3.5} rx={3.4} ry={2.2} fill="#FF9EBB" opacity={0.9} />
    <Circle cx={19.5} cy={cy} r={1.9} fill="#2B1B12" />
    <Circle cx={28.5} cy={cy} r={1.9} fill="#2B1B12" />
    <Circle cx={20.1} cy={cy - 0.7} r={0.65} fill="#FFFFFF" />
    <Circle cx={29.1} cy={cy - 0.7} r={0.65} fill="#FFFFFF" />
    <Path d={`M21 ${cy + 3.2} Q24 ${cy + 6} 27 ${cy + 3.2}`} stroke="#2B1B12" strokeWidth={1.7} fill="none" strokeLinecap="round" />
  </>;
}

export default React.memo(function FoodSprite({ name, category, brand, barcode, size = 36 }: FoodSpriteProps) {
  const scale = useSharedValue(0.86);
  const reducedMotion = useReducedMotion();
  const kind = detectFoodSpriteKind(name, category, brand, barcode);
  const variant = hash(name.toLowerCase()) % 4;
  const fruitColors = ['#D93A2B', '#F59E0B', '#7C3AED', '#22A447'];
  const packColors = ['#D94F30', '#2563EB', '#16A34A', '#9333EA'];
  useEffect(() => {
    if (reducedMotion) {
      scale.value = 1;
      return;
    }
    scale.value = withSpring(1, { damping: 13, stiffness: 230 });
    return () => cancelAnimation(scale);
  }, [reducedMotion, scale]);
  const animStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Animated.View style={animStyle} accessibilityLabel={`${name} food sprite`}>
      <Svg width={size} height={size} viewBox="0 0 48 48">
        <Rect x={1.5} y={1.5} width={45} height={45} rx={12} fill={C.cardInner} stroke={C.line} strokeWidth={1} />
        {(kind === 'roti' || kind === 'paratha' || kind === 'bread') && <>
          <Ellipse cx={24} cy={27} rx={16} ry={13} fill="#B97935" />
          <Ellipse cx={24} cy={24} rx={16} ry={13} fill={kind === 'bread' ? '#E8B96F' : '#F0C078'} stroke="#9A6228" strokeWidth={1.5} />
          <Ellipse cx={21} cy={21} rx={10} ry={7} fill="#F7D69A" />
          <Dots points={[[17,20],[29,17],[33,26],[20,30],[27,29]]} fill="#A96A2C" r={1.7} />
          {kind === 'paratha' && <Path d="M12 24 Q24 17 36 24 M14 31 Q24 25 34 31" stroke="#B97935" strokeWidth={1.6} fill="none" />}
          {kind === 'bread' && <Rect x={14} y={15} width={20} height={18} rx={5} fill="#F3D39A" stroke="#B97935" strokeWidth={2} />}
        </>}
        {(kind === 'dal' || kind === 'sabzi' || kind === 'rice' || kind === 'biryani' || kind === 'soup' || kind === 'salad' || kind === 'bowl') && <>
          <Steam />
          <Bowl fill={kind === 'dal' ? '#E99A1F' : kind === 'sabzi' ? '#6B9E3F' : kind === 'soup' ? '#C94F30' : kind === 'salad' ? '#8BC34A' : '#F7F0DC'} />
          {kind === 'dal' && <><Ellipse cx={24} cy={20} rx={6} ry={2.4} fill="#FFD36B" /><Dots points={[[16,20],[32,19],[27,22]]} fill="#B85C14" /></>}
          {kind === 'sabzi' && <Dots points={[[16,20],[23,18],[31,20],[27,22],[19,22]]} fill="#F59E0B" r={2} />}
          {(kind === 'rice' || kind === 'biryani') && <>
            <Dots points={[[15,20],[21,18],[28,18],[34,20],[24,21]]} fill="#FFFFFF" r={2.1} />
            {kind === 'biryani' && <Dots points={[[18,19],[29,20],[24,17]]} fill="#E07B24" r={1.8} />}
          </>}
          {kind === 'salad' && <Dots points={[[16,20],[24,18],[32,20],[21,22],[29,22]]} fill="#E64B35" r={2} />}
        </>}
        {(kind === 'apple' || kind === 'mango' || kind === 'citrus' || kind === 'fruit') && <>
          <Ellipse cx={19} cy={28} rx={10} ry={13} fill={kind === 'mango' ? '#F5A623' : kind === 'citrus' ? '#F97316' : kind === 'fruit' ? fruitColors[variant] : '#D92B2B'} />
          <Ellipse cx={29} cy={28} rx={10} ry={13} fill={kind === 'mango' ? '#FFC04D' : kind === 'citrus' ? '#FB923C' : kind === 'fruit' ? fruitColors[(variant + 1) % 4] : '#EF4444'} />
          <Ellipse cx={18} cy={23} rx={3.5} ry={6} fill="#FFF" opacity={0.35} />
          <Rect x={23} y={10} width={3} height={9} rx={1.5} fill="#6B4423" />
          <Polygon points="26,13 37,8 38,16 28,18" fill="#2E9E4F" />
        </>}
        {kind === 'banana' && <>
          <Path d="M35 8 Q42 24 28 38 Q17 45 8 39 Q22 37 29 27 Q35 18 31 9 Z" fill="#FACC15" stroke="#CA8A04" strokeWidth={1.6} />
          <Path d="M32 13 Q35 25 25 35" stroke="#FEF08A" strokeWidth={3} fill="none" strokeLinecap="round" />
          <Rect x={31} y={5} width={6} height={6} rx={2} fill="#7C4A21" />
        </>}
        {(kind === 'berries' || kind === 'grapes') && <>
          <Polygon points="24,8 34,5 35,14 26,16" fill="#2E9E4F" />
          {[[18,20],[28,19],[23,27],[15,29],[31,29],[23,36]].map(([x,y],i) =>
            <Circle key={i} cx={x} cy={y} r={7} fill={kind === 'berries' ? '#7C3AED' : '#6D28D9'} stroke="#4C1D95" strokeWidth={1} />)}
          <Dots points={[[16,18],[26,17],[21,25]]} fill="#DDD6FE" r={1.4} />
        </>}
        {kind === 'pineapple' && <>
          <Polygon points="24,4 18,15 24,13 29,15" fill="#2E9E4F" />
          <Ellipse cx={24} cy={29} rx={12} ry={15} fill="#F5B921" stroke="#B45309" strokeWidth={1.5} />
          <Path d="M15 20 L33 38 M33 20 L15 38 M14 29 L34 29" stroke="#B45309" strokeWidth={1.3} />
        </>}
        {(kind === 'chai' || kind === 'coffee') && <>
          <Steam />
          <Rect x={13} y={18} width={20} height={20} rx={4} fill="#E5E7EB" stroke="#8A5A2B" strokeWidth={1.6} />
          <Ellipse cx={23} cy={19} rx={9} ry={3.2} fill={kind === 'chai' ? '#B96A2B' : '#4B2E1F'} />
          <Path d="M33 23 Q42 24 39 32 Q37 37 32 35" stroke="#8A5A2B" strokeWidth={3} fill="none" />
          <Ellipse cx={23} cy={41} rx={13} ry={3} fill="#C68A45" />
        </>}
        {(kind === 'drink' || kind === 'juice' || kind === 'milk' || kind === 'yogurt') && <>
          <Path d="M15 12 L33 12 L31 40 L17 40 Z" fill={kind === 'juice' ? '#F97316' : kind === 'yogurt' ? '#FFF7E8' : '#F8FAFC'} stroke="#8A5A2B" strokeWidth={1.6} />
          <Ellipse cx={24} cy={13} rx={8.5} ry={2.8} fill={kind === 'juice' ? '#FDBA74' : '#FFFFFF'} />
          <Path d="M28 11 L34 4" stroke="#D94F30" strokeWidth={3} strokeLinecap="round" />
          {kind === 'yogurt' && <Dots points={[[20,24],[27,30],[22,35]]} fill="#F9A8D4" r={1.8} />}
          <Rect x={18} y={20} width={4} height={15} rx={2} fill="#FFF" opacity={0.45} />
        </>}
        {(kind === 'samosa' || kind === 'pakoda') && <>
          <Polygon points="24,8 41,39 7,39" fill="#E8A33D" stroke="#9A6228" strokeWidth={1.8} />
          <Polygon points="24,15 35,36 13,36" fill="#F4BE62" />
          <Path d="M24 8 L24 39" stroke="#B97935" strokeWidth={1.6} />
          <Dots points={[[20,28],[28,31],[24,21]]} fill="#9A6228" r={1.6} />
          {kind === 'pakoda' && <><Circle cx={15} cy={35} r={6} fill="#C97A2B" /><Circle cx={34} cy={35} r={6} fill="#D98A35" /></>}
        </>}
        {kind === 'paneer' && <>
          <Ellipse cx={24} cy={35} rx={17} ry={6} fill="#E7D8BE" stroke="#B97935" />
          {([[15,24],[25,20],[34,25],[20,31],[31,32]] as [number, number][]).map(([x,y],i) =>
            <Rect key={i} x={x-6} y={y-5} width={12} height={10} rx={2} fill="#FFF4D6" stroke="#D9A441" strokeWidth={1.3} />)}
          <Dots points={[[18,22],[29,27],[35,20]]} fill="#2E9E4F" r={1.6} />
        </>}
        {kind === 'chicken' && <>
          <Ellipse cx={27} cy={24} rx={14} ry={12} fill="#B85C24" stroke="#7C3F16" strokeWidth={1.6} transform="rotate(-25 27 24)" />
          <Ellipse cx={23} cy={19} rx={7} ry={4} fill="#E08A45" transform="rotate(-25 23 19)" />
          <Path d="M17 32 L10 40" stroke="#FFF4D6" strokeWidth={5} strokeLinecap="round" />
          <Circle cx={9} cy={40} r={4} fill="#FFF4D6" /><Circle cx={14} cy={42} r={3.5} fill="#FFF4D6" />
        </>}
        {kind === 'egg' && <>
          <Ellipse cx={24} cy={25} rx={15} ry={14} fill="#FFFCF2" stroke="#D8CDB8" strokeWidth={1.5} />
          <Circle cx={24} cy={25} r={7.5} fill="#F5A623" stroke="#D97706" />
          <Circle cx={21} cy={22} r={2.2} fill="#FFD36B" />
        </>}
        {(kind === 'fish' || kind === 'meat') && <>
          {kind === 'fish' ? <>
            <Polygon points="8,25 24,13 39,25 24,37" fill="#5B8DB8" stroke="#315C7D" strokeWidth={1.6} />
            <Polygon points="37,25 45,16 45,34" fill="#3E739E" />
            <Circle cx={17} cy={23} r={2} fill="#123" />
            <Path d="M24 16 Q20 25 24 34" stroke="#DCEFFA" strokeWidth={2} fill="none" />
          </> : <>
            <Ellipse cx={24} cy={26} rx={16} ry={12} fill="#A83A32" stroke="#6E211D" strokeWidth={1.6} />
            <Ellipse cx={24} cy={26} rx={8} ry={5.5} fill="#E8A09A" />
            <Dots points={[[15,22],[33,30],[29,19]]} fill="#F3C1BC" r={1.6} />
          </>}
        </>}
        {(kind === 'sweet' || kind === 'cake' || kind === 'icecream') && <>
          {kind === 'icecream' ? <>
            <Polygon points="16,25 32,25 24,44" fill="#D99A4E" stroke="#9A6228" />
            <Circle cx={24} cy={19} r={11} fill="#F9A8D4" stroke="#DB2777" strokeWidth={1.3} />
            <Circle cx={19} cy={15} r={3} fill="#FDE2EF" />
          </> : kind === 'cake' ? <>
            <Rect x={11} y={24} width={26} height={15} rx={3} fill="#7C3F21" />
            <Rect x={11} y={18} width={26} height={9} rx={4} fill="#F9A8D4" />
            <Circle cx={24} cy={14} r={4} fill="#D92B2B" />
            <Dots points={[[17,31],[25,34],[32,30]]} fill="#FFD36B" r={1.4} />
          </> : <>
            <Ellipse cx={24} cy={36} rx={17} ry={6} fill="#E7D8BE" stroke="#B97935" />
            <Circle cx={24} cy={25} r={13} fill="#C96A24" stroke="#8A4514" strokeWidth={1.5} />
            <Ellipse cx={19} cy={20} rx={4} ry={6} fill="#F0A35E" />
            <Dots points={[[27,22],[31,29],[21,31]]} fill="#FFE1A8" r={1.4} />
          </>}
        </>}
        {kind === 'burger' && <>
          <Path d="M10 22 Q24 8 38 22 Z" fill="#E8A33D" stroke="#9A6228" strokeWidth={1.5} />
          <Rect x={10} y={23} width={28} height={5} rx={2.5} fill="#65A30D" />
          <Rect x={11} y={28} width={26} height={6} rx={3} fill="#7C3F21" />
          <Path d="M10 35 L38 35 Q36 42 24 42 Q12 42 10 35" fill="#F0BE62" stroke="#9A6228" />
          <Dots points={[[18,16],[25,13],[31,17]]} fill="#FFF3C4" r={1.2} />
        </>}
        {kind === 'pizza' && <>
          <Polygon points="10,12 38,12 24,43" fill="#F5C542" stroke="#B97935" strokeWidth={1.8} />
          <Path d="M10 12 Q24 7 38 12 L36 17 Q24 13 12 17 Z" fill="#D99A4E" />
          <Dots points={[[20,20],[29,22],[24,31]]} fill="#C93A2E" r={3.2} />
          <Dots points={[[25,17],[18,28],[30,29]]} fill="#2E9E4F" r={1.6} />
        </>}
        {(kind === 'pasta' || kind === 'noodles') && <>
          <Steam /><Bowl fill="#F7D774" />
          <Path d="M14 19 Q20 14 25 19 Q30 24 35 18 M15 22 Q22 17 27 22 Q31 25 35 21" stroke="#E8A33D" strokeWidth={2.4} fill="none" strokeLinecap="round" />
          <Dots points={[[19,18],[29,20],[24,15]]} fill="#C93A2E" r={1.8} />
        </>}
        {kind === 'sandwich' && <>
          <Polygon points="9,16 39,16 39,38 9,38" fill="#F3D39A" stroke="#B97935" strokeWidth={1.8} />
          <Polygon points="9,16 39,38 9,38" fill="#E8B96F" />
          <Path d="M11 27 L37 27" stroke="#65A30D" strokeWidth={4} />
          <Dots points={[[18,22],[29,32]]} fill="#E64B35" r={2.4} />
        </>}
        {kind === 'fries' && <>
          {([[15,18],[21,12],[27,15],[33,19]] as [number, number][]).map(([x,y],i) =>
            <Rect key={i} x={x} y={y} width={5} height={22} rx={2} fill="#F5C542" stroke="#CA8A04" transform={`rotate(${i * 5 - 8} ${x + 2} ${y + 10})`} />)}
          <Polygon points="12,27 36,27 32,43 16,43" fill="#D94F30" stroke="#991B1B" />
          <Circle cx={24} cy={34} r={4} fill="#FFF3C4" />
        </>}
        {kind === 'nuts' && <>
          <Ellipse cx={24} cy={36} rx={16} ry={6} fill="#E7D8BE" stroke="#B97935" />
          {[[16,27],[24,22],[32,27],[20,32],[29,32]].map(([x,y],i) =>
            <Ellipse key={i} cx={x} cy={y} rx={6} ry={8} fill={i % 2 ? '#B97935' : '#D99A4E'} stroke="#7C4A21" transform={`rotate(${i * 18 - 30} ${x} ${y})`} />)}
        </>}
        {kind === 'packaged' && <>
          <Rect x={13} y={8} width={22} height={34} rx={4} fill={packColors[variant]} stroke="#5D3A18" strokeWidth={1.6} />
          <Rect x={13} y={14} width={22} height={7} fill="#FFF7E8" />
          <Circle cx={24} cy={29} r={7} fill="#FFF7E8" />
          <Dots points={[[21,27],[27,27],[24,32]]} fill={packColors[variant] ?? '#D94F30'} r={1.7} />
          <Rect x={17} y={38} width={14} height={2.4} fill="#FFF7E8" opacity={0.8} />
        </>}
        {(kind === 'dosa' || kind === 'idli' || kind === 'thali') && <>
          <Ellipse cx={24} cy={34} rx={18} ry={7} fill="#E7D8BE" stroke="#B97935" />
          {kind === 'dosa' && <><Polygon points="10,34 24,10 38,34" fill="#E8B96F" stroke="#9A6228" strokeWidth={1.6} /><Dots points={[[22,25],[28,29],[24,18]]} fill="#A96A2C" r={1.5} /></>}
          {kind === 'idli' && <>{[[17,27],[27,23],[33,30]].map(([x,y],i) => <Ellipse key={i} cx={x} cy={y} rx={8} ry={6} fill="#FFFCF2" stroke="#D8CDB8" />)}</>}
          {kind === 'thali' && <>
            <Circle cx={16} cy={27} r={7} fill="#E99A1F" stroke="#8A5A2B" />
            <Circle cx={29} cy={23} r={7} fill="#6B9E3F" stroke="#8A5A2B" />
            <Circle cx={31} cy={34} r={6} fill="#F7F0DC" stroke="#8A5A2B" />
            <Ellipse cx={17} cy={37} rx={7} ry={4} fill="#F0C078" stroke="#9A6228" />
          </>}
        </>}
        <CuteFace cy={kind === 'egg' ? 24 : kind === 'fries' ? 33 : kind === 'dal' || kind === 'sabzi' || kind === 'rice' || kind === 'biryani' || kind === 'soup' || kind === 'salad' || kind === 'bowl' || kind === 'pasta' || kind === 'noodles' ? 29 : 27} />
      </Svg>
    </Animated.View>
  );
});
