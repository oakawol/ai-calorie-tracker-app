// Short, family-friendly Hinglish messages for the existing transient mascot.
// Each themed five-by-eight mini-pool provides 40 unique combinations; eight
// themes = 320 new lines per action. Keep each line short enough for the bubble.
type Group = readonly [readonly string[], readonly string[]];
function compose(groups: readonly Group[]): string[] {
  return groups.flatMap(([starts, ends]) => starts.flatMap(start => ends.map(end => start + ' ' + end)));
}

export const EXTRA_FOOD_LINES = compose([
  [
    ['Yum yum ji!', 'Oho, tasty entry!', 'Khana note ho gaya!', 'Aha, meal time!', 'Food diary mein ek nayi entry!'],
    ['Aaram se enjoy karo.', 'Har bite apne pace pe.', 'Food aur mood dono ka khayal.', 'Mast little meal moment.', 'Kuch yummy tha na?', 'Plate ko pyaar se enjoy karo.', 'Ek chhoti foodie smile.', 'Apne taste ka bhi dhyaan.'],
  ],
  [
    ['Diary buddy reporting!', 'Meal check ho gaya ji.', 'Foodie mission noted!', 'Aaj ki plate recorded.', 'Chhota sa diary update!'],
    ['Ab picture aur clear hai.', 'Ek entry, ek tiny step.', 'Yaad rakhna ab easy hai.', 'Routine mein ek aur note.', 'Har log ka apna role hai.', 'Aaj ka record aur complete.', 'Bas simple rakhte hain.', 'Future-you ko help milegi.'],
  ],
  [
    ['Shabash ji!', 'Well done, superstar!', 'Nice little win!', 'Good job, champ!', 'High five, foodie!'],
    ['Apni koshish notice karo.', 'Chhoti wins bhi count hoti hain.', 'Steady rehna hi kaafi hai.', 'Aaj khud ko credit do.', 'Apne pace pe chalna.', 'Effort ka ek happy point.', 'Perfect hona zaroori nahi.', 'Aaram se, ek din ek baar.'],
  ],
  [
    ['Chef buddy ki salaam!', 'Tiny foodie ka hello!', 'Plate patrol done!', 'Meal mascot happy!', 'Diary ka little chef!'],
    ['Ek imaginary happy dance.', 'Mascot bhi smile kar raha hai.', 'Chhoti si foodie shabashi.', 'Bowl bhar good vibes.', 'Aaj ka yummy chapter.', 'Tiny chef ki thumbs-up.', 'Kitchen se ek happy hello.', 'Hurray, diary time!'],
  ],
  [
    ['Khana time ka check-in.', 'Meal break noted!', 'Aaram wali plate!', 'Food moment done!', 'Apne liye ek meal break.'],
    ['Taste ka maza lena.', 'Jaldi karne ki zaroorat nahi.', 'Aaj apni comfort suno.', 'Bina judgement, bas note.', 'Food enjoy karna bhi care hai.', 'Thoda pause bhi achha hai.', 'Khana aur rest dono important.', 'Jo suit kare, wahi achha.'],
  ],
  [
    ['Cutie foodie moment!', 'Sweet little log!', 'Sunshine plate!', 'Oye, foodie star!', 'Pyaara sa meal note!'],
    ['Smile ka bonus free.', 'Aaj ki good vibes ready.', 'Khana time ki cute si win.', 'Tiny happiness collect karo.', 'Ek star diary ke naam.', 'Mazey se apna din jiyo.', 'Ek cozy thumbs-up.', 'Chhoti khushi ka moment.'],
  ],
  [
    ['Ek naya food record!', 'Aaj ki diary aage badhi.', 'Meal history updated!', 'Food notes ka tick!', 'Aaj ka ek useful log.'],
    ['Data ka kaam bas help karna.', 'Numbers se zyada care.', 'Har din alag ho sakta hai.', 'Ek meal se sab decide nahi hota.', 'Trends ko aaram se dekhna.', 'Diary ko honest rakhna kaafi.', 'Progress apne pace pe hoti hai.', 'Aaj ka note, kal ki insight.'],
  ],
  [
    ['Oho, ek aur entry!', 'Food check complete ji.', 'Khana wala tick!', 'Yummy little milestone!', 'Meal log ka happy moment.'],
    ['Ab apna time enjoy karo.', 'Tiny win ko yaad rakho.', 'Aaj ke liye ek cheer.', 'Chhoti cheezein matter karti hain.', 'Meal diary ka ek smile.', 'Apne aap se kind rehna.', 'Bas itna hi, keep it simple.', 'Din mein ek achha pause.'],
  ],
]);

export const EXTRA_WATER_LINES = compose([
  [
    ['Sip sip ji!', 'Glug glug!', 'Oho, paani time!', 'Hydration check!', 'Water diary updated!'],
    ['Chhote sips bhi count.', 'Aaram se, apne pace pe.', 'Bottle ki tiny victory.', 'Pyaas lage toh yaad rakhna.', 'Ek refreshing little moment.', 'Paani ka friendly reminder.', 'Apne comfort ka dhyaan.', 'Hydration ko simple rakho.'],
  ],
  [
    ['Paani ka ek happy tick!', 'Water log done ji.', 'Glass wali entry noted!', 'Hydration record aage badha.', 'Water check complete.'],
    ['Har entry picture clear karti hai.', 'Diary mein ek aur note.', 'Ab record yaad rahega.', 'Aaj ka water count updated.', 'Routine ko aaram se track karo.', 'Tiny step bhi useful hai.', 'Logged sip ka chhota cheer.', 'Paani diary ka thank you.'],
  ],
  [
    ['Hydration hero!', 'Shabash, water buddy!', 'Nice sip, champ!', 'Well done, sunshine!', 'High five, sip squad!'],
    ['Chhoti wins ko celebrate karo.', 'Aaj apni care notice karo.', 'Apni koshish achhi hai.', 'Consistency ka ek cute point.', 'No race, bas steady care.', 'Khud ko ek smile do.', 'Ek tiny thumbs-up.', 'Apne pace pe proud feel karo.'],
  ],
  [
    ['Mascot bhi sip le raha hai!', 'Water bottle ka hello!', 'Tiny glass ki smile!', 'Sip buddy khush!', 'Paani mascot reporting!'],
    ['Chhoti imaginary cheers.', 'Mascot ki happy splash.', 'Bottle ko high five.', 'Ek cozy water moment.', 'Tiny buddy ki shabashi.', 'Good vibes ka sip.', 'Aaj ki diary mein splash.', 'Aaram wali hydration vibes.'],
  ],
  [
    ['Refreshing break ji.', 'Paani ka little pause.', 'Thanda sa moment!', 'Hydration ka soft check-in.', 'Sip break noted!'],
    ['Apne liye time nikalna achha.', 'Ek deep breath bhi le lo.', 'Aaram se apni pyaas suno.', 'Overdo karna zaroori nahi.', 'Paani apni zaroorat ke hisaab se.', 'Steady routine, easy mood.', 'Bottle ko paas rakh sakte ho.', 'Thoda pause, phir apna kaam.'],
  ],
  [
    ['Cute little sip!', 'Sunshine hydration!', 'Pyaari si water entry!', 'Sweet splash!', 'Hydration ka mini celebration!'],
    ['Smile ka tiny bonus.', 'Aaj ki chhoti si khushi.', 'Ek cute water star.', 'Bottle wali good vibes.', 'Paani time ka happy point.', 'Aaj ka soft little cheer.', 'Sip aur smile, dono ready.', 'Ek friendly mascot wave.'],
  ],
  [
    ['Aaj ka water note!', 'Hydration tracking on softly.', 'Glass count noted!', 'Paani diary mein new entry.', 'Water log ka useful tick.'],
    ['Ek log se trend clear hota hai.', 'Routine ko judge nahi karna.', 'Apna comfort sabse pehle.', 'Goal ko race mat banao.', 'Aaj ka note, kal ki insight.', 'Har din ki zaroorat alag hoti hai.', 'Numbers bas guide hain.', 'Track karna easy rakho.'],
  ],
  [
    ['Bottle buddy ne note kiya!', 'Ek aur sip logged!', 'Oho, water break done!', 'Splash check, complete!', 'Hydration moment yaad ho gaya.'],
    ['Paani ka cute sa thank you.', 'Ab apna din enjoy karo.', 'Chhoti care ka ek cheer.', 'Gentle habits ka happy note.', 'Water break ka cozy tick.', 'Ek refreshing smile.', 'Khud se kind rehna.', 'Bas itna hi, no pressure.'],
  ],
]);
