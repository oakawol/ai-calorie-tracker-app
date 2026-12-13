// Adds/refreshes plain world fruits in data/indian-foods.json (idempotent).
// Values are standard USDA-style reference values per 100 g edible portion,
// scaled to a common piece/katori serving. They are rounded estimates for
// logging, not laboratory measurements of a specific fruit.
// Row: [name, aliases(| separated), serving label, serving grams,
//       kcal, protein, carbs, fat, fiber, sugar, vitamin C mg,
//       potassium mg, calcium mg, iron mg, vitamin A mcg, folate mcg,
//       saturated fat g?, vitamin K mcg?, vitamin E mg?]  (nutrition per 100 g)
import { readFile, writeFile } from 'node:fs/promises';

const FRUITS = [
  // Existing catalogue fruits, refreshed to per-100 g reference values.
  ['Banana','Kela|केला|Vazhaipazham|Arati Pandu','1 medium banana',100,89,1.1,22.8,0.3,2.6,12.2,8.7,358,5,0.26,3,20,0.1,0.5,0.1],
  ['Mango','Aam|आम|Maambazham|Mamidipandu','1 katori diced mango',150,60,0.8,15,0.4,1.6,13.7,36.4,168,11,0.16,54,43,0.1,4.2,0.9],
  ['Papaya','Papita|पपीता|Pappali|Boppayi','1 katori diced papaya',150,43,0.5,10.8,0.3,1.7,7.8,60.9,182,20,0.25,47,37,0.1,2.6,0.3],
  ['Guava','Amrood|अमरूद|Peru|Koyya','1 medium guava',100,68,2.6,14.3,1,5.4,8.9,228,417,18,0.26,31,49,0.3,2.6,0.7],
  ['Apple','Seb|सेब|Safarchand','1 medium apple',150,52,0.3,13.8,0.2,2.4,10.4,4.6,107,6,0.12,3,3,0,2.2,0.2],
  ['Orange','Santra|संतरा|Narangi|नारंगी','1 medium orange',130,47,0.9,11.8,0.1,2.4,9.4,53.2,181,40,0.1,11,30,0,0,0.2],
  ['Sweet Lime','Mosambi|मौसंबी|Sathukudi','1 medium mosambi',130,43,0.7,10.9,0.2,2.4,8,45,160,35,0.1,8,25,0,0,0.2],
  ['Pomegranate','Anar|अनार|Madhulai','1 katori pomegranate arils',100,83,1.7,18.7,1.2,4,13.7,10.2,236,10,0.3,0,38,0.1,4.6,0.6],
  ['Watermelon','Tarbooz|तरबूज|Kalingad','1 bowl diced watermelon',200,30,0.6,7.6,0.2,0.4,6.2,8.1,112,7,0.24,28,3,0,0.1,0.1],
  ['Muskmelon','Kharbuja|खरबूजा|Kharbuj','1 bowl diced muskmelon',200,34,0.8,8.2,0.2,0.9,7.9,30,240,9,0.21,90,21,0,2.5,0.1],
  ['Chikoo','Sapota|चीकू|Sapodilla','1 medium chikoo',100,83,0.4,20,1.1,5.3,14.7,14.7,193,21,0.8,3,14,0.2,0,0.3],
  ['Custard Apple','Sitaphal|सीताफल|Sharifa|Sugar Apple','1 katori custard apple pulp',100,94,2.1,23.6,0.3,4.4,18,19,247,24,0.6,2,14,0.1,0,0.3],
  ['Jackfruit Ripe','Kathal|पका कटहल|Palapazham|Chakka|Ripe Jackfruit','1 katori ripe jackfruit bulbs',100,95,1.7,23.2,0.6,1.5,19.1,13.7,448,24,0.23,5,24,0.2,0.4,0.3],
  ['Pineapple','Ananas|अनानास|Annasi','1 katori diced pineapple',150,50,0.5,13.1,0.1,1.4,9.9,47.8,109,13,0.29,3,18,0,0.7,0.1],
  ['Jamun','जामुन|Java Plum|Jambul|Naaval Pazham|Indian Blackberry','1 katori jamun',100,62,0.7,14,0.2,0.6,12,18,55,15,0.2,2,4,0,0,0.2],
  ['Litchi','Lychee|लीची','10 peeled litchi',100,66,0.8,16.5,0.4,1.3,15.2,71.5,171,5,0.31,0,14,0.1,0,0.1],
  ['Indian Gooseberry','Amla|आंवला|Nellikai|Usirikaya','2 amla',50,44,0.9,10.2,0.6,4.3,5,445,198,25,0.31,15,6,0,0,0.5],
  ['Grapes','Grape|Angoor|अंगूर|Draksh|Thiratchai','1 katori grapes',100,69,0.7,18.1,0.2,0.9,15.5,3.2,191,10,0.36,3,2,0,14.6,0.2],
  ['Pear','Nashpati|नाशपाती|Perikkai','1 medium pear',150,57,0.4,15.2,0.1,3.1,9.8,4.3,116,9,0.18,1,7,0,4.5,0.1],
  ['Peach','Aadu|आड़ू','1 medium peach',130,39,0.9,9.5,0.3,1.5,8.4,6.6,190,6,0.25,16,4,0,2.6,0.7],
  ['Dates','Date|Khajoor|खजूर|Pericham Pazham','3 small dates',30,282,2.5,75,0.4,8,63.4,0,656,39,1.02,4,19,0,2.7,0.1],
  ['Fresh Coconut','Nariyal|नारियल|Thengai|Kobbari|Coconut','3 small pieces fresh coconut',30,354,3.3,15.2,33.5,9,6.2,3.3,356,14,2.43,0,26,29.7,0.2,0.2],
  // Kiwi and berries.
  ['Kiwi','Kiwi Fruit|Kivi|कीवी|Green Kiwi','1 medium kiwi',75,61,1.1,14.7,0.5,3,9,92.7,312,34,0.31,4,25,0,40.3,1.5],
  ['Golden Kiwi','SunGold Kiwi|Yellow Kiwi|सुनहरा कीवी','1 medium golden kiwi',75,63,1,15.8,0.6,1.4,12.3,161,315,17,0.2,3,31,0,6,1.4],
  ['Red Kiwi','RubyRed Kiwi|लाल कीवी','1 medium red kiwi',75,63,1.1,15,0.5,2.5,11,120,300,25,0.3,4,25,0,20,1.4],
  ['Kiwi Berry','Hardy Kiwi|Baby Kiwi','1 katori kiwi berries',100,72,1.2,18,0.6,3,12,93,288,33,0.5,4,25,0,20,1.2],
  ['Strawberry','Strawberries|स्ट्रॉबेरी','8 medium strawberries',120,32,0.7,7.7,0.3,2,4.9,58.8,153,16,0.41,1,24,0,2.2,0.3],
  ['Blueberry','Blueberries|ब्लूबेरी','1 katori blueberries',100,57,0.7,14.5,0.3,2.4,10,9.7,77,6,0.28,3,6,0,19.3,0.6],
  ['Raspberry','Raspberries|रास्पबेरी','1 katori raspberries',100,52,1.2,11.9,0.7,6.5,4.4,26.2,151,25,0.69,2,21,0,7.8,0.9],
  ['Blackberry','Blackberries|ब्लैकबेरी','1 katori blackberries',100,43,1.4,9.6,0.5,5.3,4.9,21,162,29,0.62,11,25,0,19.8,1.2],
  ['Cranberry','Cranberries|क्रैनबेरी|Fresh Cranberry','1 katori fresh cranberries',100,46,0.4,12.2,0.1,4.6,4,13.3,85,8,0.25,3,1,0,5.1,1.2],
  ['Boysenberry','Boysenberries','1 katori boysenberries',100,50,1.1,12.7,0.3,5.3,7,15,162,29,0.6,11,25,0,19,1],
  ['Loganberry','Loganberries','1 katori loganberries',100,55,1.3,13.2,0.5,5.3,7,20,151,25,0.7,2,21,0,8,0.9],
  ['Mulberry','Shahtoot|शहतूत|Mulberries','1 katori mulberries',100,43,1.4,9.8,0.4,1.7,8.1,36.4,194,39,1.85,1,6,0,7.8,0.9],
  ['Black Currant','Blackcurrant|काला करंट','1 katori black currants',100,63,1.4,15.4,0.4,4.3,10,181,322,55,1.54,3,8,0,1,1],
  ['Red Currant','Redcurrant|लाल करंट','1 katori red currants',100,56,1.4,13.8,0.2,4.3,7.4,41,275,33,1,4,8,0,11,0.5],
  ['White Currant','Whitecurrant','1 katori white currants',100,56,1.4,13.8,0.2,4.3,7.4,41,275,33,1,4,8,0,11,0.5],
  ['Gooseberry','European Gooseberry','1 katori gooseberries',100,44,0.9,10.2,0.6,4.3,5,27.7,198,25,0.31,15,6,0,0,0.4],
  ['Elderberry','Elderberries','1 katori elderberries',100,73,0.7,18.4,0.5,7,10,36,280,38,1.6,30,6,0,2.7,0.5],
  ['Lingonberry','Lingonberries|Cowberry','1 katori lingonberries',100,54,0.8,11.3,0.5,3.7,7,11,77,25,0.4,3,6,0,5,1],
  ['Cloudberry','Cloudberries','1 katori cloudberries',100,51,1.5,11,0.8,6.3,4,158,160,32,0.7,7,10,0,5,1],
  ['Goldenberry','Cape Gooseberry|Rasbhari|रसभरी|Makoy','1 katori goldenberries',100,53,1.9,11.2,0.7,4.9,7,11,210,9,1,36,10,0,5,0.5],
  ['Acai Berry','Acai|असाई बेरी','1 katori unsweetened acai pulp',100,70,1.5,4,5,3,2,1,120,35,0.5,15,5,1.2,5,1],
  ['Goji Berries','Dried Goji|गोजी बेरी','2 tbsp dried goji berries',30,349,14.3,77.1,0.4,13,45.6,48.4,1532,190,6.8,268,10,0,5,1],
  ['Chokeberry','Aronia|Chokeberries','1 katori chokeberries',100,47,1.4,9.6,0.3,5.3,5,13,214,32,0.9,12,5,0,5,0.5],
  ['Serviceberry','Saskatoon Berry|Juneberry','1 katori serviceberries',100,85,1.3,19,0.5,5.9,11,4,162,42,1,5,5,0,5,0.5],
  ['Sea Buckthorn','Sea Buckthorn Berries','1 katori sea buckthorn berries',100,82,1.5,10.2,5.4,4.7,3,695,133,42,1.4,150,5,1.5,5,3],
  ['Rose Hip','Rose Hips|Gulab Phal','1 small katori rose hips',50,162,1.6,38.2,0.3,24.1,18,426,429,169,1.1,2175,5,0,5,5],
  ['Acerola','Barbados Cherry|West Indian Cherry','1 katori acerola cherries',100,32,0.4,7.7,0.3,1.1,6,1677,146,12,0.2,38,5,0,5,0.2],
  ['Surinam Cherry','Pitanga','1 katori surinam cherries',100,33,0.8,7.5,0.4,0.3,5,26.3,103,9,0.2,75,5,0,5,0.2],
  // Stone fruit and temperate fruit.
  ['Cherry','Cherries|चेरी|Sweet Cherry','15 cherries',100,63,1.1,16,0.2,2.1,12.8,7,222,13,0.36,3,4,0,2.1,0.1],
  ['Sour Cherry','Tart Cherry|खट्टी चेरी','1 katori sour cherries',100,50,1,12.2,0.3,1.6,8.5,10,173,16,0.32,64,8,0,2.1,0.1],
  ['Plum','Aloo Bukhara|आलूबुखारा|Plums','2 medium plums',130,46,0.7,11.4,0.3,1.4,9.9,9.5,157,6,0.17,17,5,0,6.4,0.3],
  ['Apricot','Khubani|खुबानी|Apricots|Fresh Apricot','3 medium apricots',105,48,1.4,11.1,0.4,2,9.2,10,259,13,0.39,96,9,0,3.3,0.9],
  ['Nectarine','Nectarines','1 medium nectarine',142,44,1.1,10.6,0.3,1.7,7.9,5.4,201,6,0.28,17,5,0,2.2,0.8],
  ['Damson Plum','Damson','1 katori damson plums',100,46,0.7,11.4,0.3,1.4,9.9,9.5,157,6,0.17,17,5,0,6.4,0.3],
  ['Jujube','Ber|बेर|Indian Jujube','8 to 10 ber',100,79,1.2,20.2,0.2,2,15,69,250,21,0.48,2,5,0,5,0.3],
  ['Phalsa','फालसा|Falsa','1 katori phalsa',100,72,1.6,14.7,0.9,3,10,22,372,136,3.1,16,5,0,5,0.3],
  ['Karonda','करोंदा|Karanda|Bengal Currant','1 katori karonda',100,42,1.1,9.6,0.4,2,5,200,260,21,1.3,15,5,0,5,0.3],
  ['Kokum','कोकम|Garcinia','1 small katori fresh kokum',50,60,1,14,0.5,2,8,5,200,20,0.5,5,5,0,5,0.3],
  ['Persimmon','Fuyu Persimmon|Japani Phal|जापानी फल','1 medium persimmon',168,70,0.6,18.6,0.2,3.6,12.5,7.5,161,8,0.15,81,8,0,2.6,0.7],
  ['Asian Pear','Asian Nashpati|Nashi Pear','1 medium asian pear',150,42,0.5,10.6,0.2,3.6,7.1,3.8,121,4,0.1,0,8,0,4.5,0.1],
  ['Loquat','Loquats','5 to 6 loquats',100,47,0.4,12.1,0.2,1.7,8,1,266,16,0.28,76,5,0,5,0.2],
  ['Quince','Quinces','1 medium quince',100,57,0.4,15.3,0.1,1.9,8,15,197,11,0.7,2,5,0,4,0.1],
  ['Crabapple','Crab Apple','2 crabapples',100,76,0.4,19.5,0.3,5.5,14,7,163,14,0.4,8,5,0,5,0.2],
  ['Feijoa','Pineapple Guava','2 feijoa',100,61,0.7,15.2,0.4,6.4,8.2,32.9,172,17,0.14,1,23,0,5,0.2],
  ['Pawpaw','American Pawpaw','1 katori pawpaw pulp',100,80,1.2,18.8,1.2,2.6,12,18.8,345,12,0.5,5,5,0,5,0.5],
  ['American Persimmon','Wild Persimmon','1 katori american persimmon pulp',100,127,0.8,33.5,0.4,3.6,25,66,310,27,0.36,140,5,0,5,0.5],
  // Tropical fruit.
  ['Avocado','एवोकाडो|Makhan Phal|मक्खन फल','1 medium avocado flesh',136,160,2,8.5,14.7,6.7,0.7,10,485,12,0.55,7,81,2.1,21,2.1],
  ['Hass Avocado','Hass','1 medium hass avocado flesh',136,160,2,8.5,14.7,6.7,0.7,10,485,12,0.55,7,81,2.1,21,2.1],
  ['Dragon Fruit','ड्रैगन फ्रूट|Pitaya|White Dragon Fruit','half medium dragon fruit',150,60,1.2,13,0.4,3,9,9,287,18,0.65,0,5,0,5,0.3],
  ['Red Dragon Fruit','Red Pitaya|लाल ड्रैगन फ्रूट','half medium red dragon fruit',150,60,1.2,13,0.4,3,9,9,287,18,0.65,0,5,0,5,0.3],
  ['Yellow Dragon Fruit','Yellow Pitaya','half medium yellow dragon fruit',150,60,1.2,13,0.4,3,10,9,287,18,0.65,0,5,0,5,0.3],
  ['Passion Fruit','Krishna Phal|कृष्ण फल|Purple Passion Fruit|पैशन फ्रूट','3 passion fruits pulp',54,97,2.2,23.4,0.7,10.4,11.2,30,348,12,1.6,64,14,0.1,5,0.3],
  ['Yellow Passion Fruit','Yellow Passionfruit','3 yellow passion fruits pulp',54,97,2.2,23.4,0.7,10.4,11.2,30,348,12,1.6,64,14,0.1,5,0.3],
  ['Rambutan','रामबूटान','5 peeled rambutan',100,68,0.7,16.5,0.2,0.9,12,40,42,22,0.35,0,5,0,5,0.3],
  ['Mangosteen','मैंगोस्टीन','3 mangosteen pulp',100,73,0.4,17.9,0.6,1.8,13,2.9,48,12,0.3,0,5,0.2,5,0.3],
  ['Durian','दुरियन','1 katori durian pulp',150,147,1.5,27.1,5.3,3.8,18,19.7,436,6,0.43,2,36,1.5,44.2,0.3],
  ['Longan','Dragon Eye','1 katori peeled longan',100,60,1.3,15.1,0.1,1.1,12,84,266,1,0.13,0,5,0,5,0.2],
  ['Langsat','Duku|Longkong','1 katori peeled langsat',100,70,0.8,17,0.2,2,12,20,200,20,0.5,2,5,0,5,0.2],
  ['Salak','Snake Fruit','5 salak',100,82,0.8,20.9,0.4,2,15,8.4,256,38,0.5,2,5,0,5,0.2],
  ['Pulasan','Pulassan','5 peeled pulasan',100,68,0.7,16.5,0.2,0.9,12,40,42,22,0.35,0,5,0,5,0.3],
  ['Soursop','Guanabana','1 katori soursop pulp',100,66,1,16.8,0.3,3.3,13.5,20.6,278,14,0.6,2,14,0,5,0.2],
  ['Cherimoya','Cherimoyas','1 katori cherimoya pulp',100,75,1.6,17.7,0.7,3,12.9,12.6,287,10,0.27,0,23,0.1,5,0.3],
  ['Atemoya','Atemoyas','1 katori atemoya pulp',100,94,2.1,23.6,0.3,4.4,18,19,247,24,0.6,2,14,0.1,5,0.3],
  ['Ramphal','Bullock Heart|रामफल','1 katori ramphal pulp',100,101,1.7,25.2,0.6,3,18,15,300,20,0.5,2,10,0.1,5,0.3],
  ['Breadfruit','Bread Fruit','1 katori ripe breadfruit',100,103,1.1,27.1,0.2,4.9,11,29,490,17,0.54,2,14,0,0.1,0.1],
  ['Chempedak','Cempedak','1 katori chempedak bulbs',100,116,1.9,28.7,0.4,3,20,13,400,24,0.3,5,20,0.1,5,0.3],
  ['Marang','Marang Fruit','1 katori marang pulp',100,103,1.5,25,0.5,3,18,13,400,24,0.3,5,20,0.1,5,0.3],
  ['Tamarind','Imli|इमली|Fresh Tamarind','1 small katori tamarind pulp',50,239,2.8,62.5,0.6,5.1,38.8,3.5,628,74,2.8,2,14,0.1,5,0.1],
  ['Bael','Bel|बेल|Wood Apple|Stone Apple','1 katori bael pulp',100,137,1.8,31.8,0.3,2.9,20,8,600,85,0.6,55,5,0,5,0.3],
  ['Elephant Apple','Chalta|चलता','1 katori elephant apple pulp',100,59,0.8,14,0.2,2,8,20,200,20,0.5,5,5,0,5,0.3],
  ['Hog Plum','Amra|आमड़ा|Wild Mango Plum','2 hog plums',100,48,0.6,12,0.2,2,8,20,200,20,0.5,10,5,0,5,0.3],
  ['June Plum','Golden Apple|Ambarella','2 june plums',100,48,0.6,12,0.2,2,8,20,200,20,0.5,10,5,0,5,0.3],
  ['Star Fruit','Carambola|Kamrakh|कमरख','1 medium star fruit',91,31,1,6.7,0.3,2.8,4,34.4,133,3,0.08,3,12,0,5,0.2],
  ['Bilimbi','Bilimbi Fruit','5 bilimbi',100,22,0.6,4.5,0.1,0.6,2,30.4,133,3,0.1,3,5,0,5,0.2],
  ['Star Gooseberry','Otaheite Gooseberry','1 katori star gooseberries',100,44,0.9,10.2,0.6,4.3,5,27.7,198,25,0.31,15,6,0,5,0.4],
  ['Rose Apple','Jamrul|जामरुल','2 rose apples',100,25,0.6,5.7,0.3,1.2,4,22.3,123,29,0.07,3,5,0,5,0.2],
  ['Water Apple','Java Apple|Wax Apple','2 water apples',100,25,0.6,5.7,0.3,1.2,4,22.3,123,29,0.07,3,5,0,5,0.2],
  ['Malay Apple','Mountain Apple|Otaheite Apple','1 medium malay apple',100,25,0.6,5.7,0.3,1.2,4,22.3,123,29,0.07,3,5,0,5,0.2],
  ['Jabuticaba','Brazilian Grape Tree Fruit','1 katori jabuticaba',100,58,0.6,13.7,0.1,2,10,16.2,130,14,0.5,2,5,0,5,0.2],
  ['Camu Camu','Camu Camu Berry','1 small katori camu camu',50,17,0.4,4.1,0.2,1.1,2,2145,83,14,0.5,2,5,0,5,0.2],
  ['Cupuacu','Cupuacu Pulp','1 katori cupuacu pulp',100,72,1.7,14.4,2.3,4,10,23,300,20,0.5,2,5,0.5,5,0.5],
  ['Cashew Apple','Kaju Phal|काजू फल','1 medium cashew apple',100,43,0.8,10.9,0.4,1,7,200,160,10,0.5,10,5,0,5,0.3],
  ['Ice Apple','Tadgola|ताड़गोला|Nungu|Palmyra Fruit','3 ice apples',100,43,0.8,10.9,0.4,1,7,5,160,10,0.5,2,5,0,5,0.2],
  ['Santol','Santol Fruit','1 medium santol pulp',100,86,1,20,0.5,3,15,20,200,20,0.5,2,5,0,5,0.3],
  ['Rambai','Rambai Fruit','1 katori rambai',100,92,1,22,0.5,3,16,20,200,20,0.5,2,5,0,5,0.3],
  ['Burmese Grape','Leteku','1 katori burmese grapes',100,92,1,22,0.5,3,16,20,200,20,0.5,2,5,0,5,0.3],
  ['Governor Plum','Flacourtia|Indian Plum','1 katori governor plums',100,62,0.8,15,0.3,3,10,20,200,20,0.5,5,5,0,5,0.3],
  ['Natal Plum','Carissa','5 natal plums',100,62,0.8,15,0.3,3,10,20,200,20,0.5,5,5,0,5,0.3],
  ['White Sapote','White Sapote Fruit','1 medium white sapote',100,72,1,18.6,0.1,2,14,30,300,10,0.3,2,5,0,5,0.3],
  ['Black Sapote','Chocolate Pudding Fruit','1 katori black sapote pulp',100,62,0.6,15,0.2,3,10,22,350,22,0.4,20,5,0,5,0.3],
  ['Mamey Sapote','Mamey','1 katori mamey sapote',100,124,1.5,32.1,0.5,5.4,20,23,454,18,0.8,20,5,0,5,0.5],
  ['Canistel','Egg Fruit','1 medium canistel',100,138,1.7,36.7,0.1,0.1,25,43,358,26,0.9,80,5,0,5,0.5],
  ['Lucuma','Lucuma Fruit','1 katori lucuma pulp',100,99,1.5,25,0.5,2.3,15,20,300,20,0.5,50,5,0,5,0.5],
  ['Abiu','Abiu Fruit','1 medium abiu',100,62,0.8,15,0.2,2,10,20,200,20,0.5,2,5,0,5,0.3],
  ['Star Apple','Caimito','1 medium star apple',100,67,0.9,16.5,0.3,3,12,10,200,10,0.5,5,5,0,5,0.3],
  ['Velvet Apple','Mabolo','1 medium velvet apple',100,54,0.8,13,0.2,2,10,18,200,20,0.5,5,5,0,5,0.3],
  ['Spanish Lime','Mamoncillo|Quenepa','10 spanish limes',100,73,1,17.5,0.5,2,13,20,200,20,0.5,2,5,0,5,0.3],
  ['Water Chestnut','Singoda|सिंघाड़ा|Fresh Water Chestnut','1 katori peeled water chestnuts',100,97,1.4,23.9,0.1,3,5,4,584,11,0.6,0,5,0,5,0.2],
  // Citrus.
  ['Lemon','Nimbu|नींबू|Lemons','1 medium lemon',58,29,1.1,9.3,0.3,2.8,2.5,53,138,26,0.6,1,11,0,0,0.2],
  ['Lime','Kagzi Nimbu|कागज़ी नींबू|Limes','1 medium lime',67,30,0.7,10.5,0.2,2.8,1.7,29.1,102,33,0.6,1,8,0,0,0.2],
  ['Grapefruit','Chakotra|चकोतरा','half large grapefruit',123,42,0.8,10.7,0.1,1.6,6.9,31.2,135,22,0.08,58,13,0,0,0.1],
  ['Pomelo','Pummelo','1 katori pomelo segments',150,38,0.8,9.6,0,1,6.7,61,216,4,0.11,0,5,0,0,0.1],
  ['Mandarin','Mandarin Orange','1 medium mandarin',88,53,0.8,13.3,0.3,1.8,10.6,26.7,166,37,0.15,34,16,0,0,0.2],
  ['Clementine','Clementines','2 clementines',148,47,0.9,12,0.2,1.7,9.2,48.8,177,30,0.14,24,32,0,0,0.2],
  ['Tangerine','Tangerines','1 medium tangerine',88,53,0.8,13.3,0.3,1.8,10.6,26.7,166,37,0.15,34,16,0,0,0.2],
  ['Kinnow','किन्नू|Kinnow Orange','1 medium kinnow',130,47,0.9,11.8,0.2,2.4,9,50,180,40,0.1,20,30,0,0,0.2],
  ['Blood Orange','Malta Orange','1 medium blood orange',130,50,0.9,12.5,0.2,2.4,9,50,181,40,0.1,20,30,0,0,0.2],
  ['Navel Orange','Washington Navel Orange','1 medium navel orange',130,49,0.9,12.5,0.1,2.2,9.4,59,181,40,0.1,11,30,0,0,0.2],
  ['Valencia Orange','Valencia','1 medium valencia orange',130,47,0.9,11.8,0.1,2.4,9.4,53.2,181,40,0.1,11,30,0,0,0.2],
  ['Meyer Lemon','Meyer Lemons','1 medium meyer lemon',58,29,1.1,9.3,0.3,2.8,2.5,53,138,26,0.6,1,11,0,0,0.2],
  ['Kumquat','Kumquats','5 kumquats',95,71,1.9,15.9,0.9,6.5,9.4,43.9,186,62,0.86,29,17,0.1,5,0.3],
  ['Yuzu','Yuzu Fruit','1 yuzu',75,29,1.1,9.3,0.3,2.8,2.5,53,138,26,0.6,1,11,0,0,0.2],
  ['Kaffir Lime','Makrut Lime','1 kaffir lime',50,30,0.7,10.5,0.2,2.8,1.7,29.1,102,33,0.6,1,8,0,0,0.2],
  ['Tangelo','Tangelos','1 medium tangelo',109,47,0.5,11.7,0.1,1.8,9.6,43.5,148,34,0.06,17,20,0,0,0.2],
  ['Citron','Galgal|गलगल','1 small citron',100,29,1.1,9.3,0.3,2.8,2.5,53,138,26,0.6,1,11,0,0,0.2],
  ['Bitter Orange','Seville Orange','1 medium bitter orange',130,47,0.9,11.8,0.1,2.4,9.4,53.2,181,40,0.1,11,30,0,0,0.2],
  ['Buddha Hand','Buddhas Hand Citron','1 small katori buddha hand',50,29,1.1,9.3,0.3,2.8,2.5,53,138,26,0.6,1,11,0,0,0.2],
  // Melons.
  ['Cantaloupe','Cantaloupe Melon','1 katori diced cantaloupe',160,34,0.8,8.2,0.2,0.9,7.9,36.7,267,9,0.21,169,21,0,2.5,0.1],
  ['Honeydew','Honeydew Melon','1 katori diced honeydew',160,36,0.5,9.1,0.1,0.8,8.1,18,228,6,0.17,3,11,0,2.9,0.1],
  ['Galia Melon','Galia','1 katori diced galia melon',160,34,0.8,8.2,0.2,0.9,7.9,30,240,9,0.21,90,21,0,2.5,0.1],
  ['Canary Melon','Canary','1 katori diced canary melon',160,36,0.5,9.1,0.1,0.8,8.1,18,228,6,0.17,3,11,0,2.9,0.1],
  ['Charentais Melon','Charentais','1 katori diced charentais melon',160,34,0.8,8.2,0.2,0.9,7.9,36.7,267,9,0.21,169,21,0,2.5,0.1],
  ['Yellow Watermelon','Peela Tarbooz|पीला तरबूज','1 bowl diced yellow watermelon',200,30,0.6,7.6,0.2,0.4,6.2,8.1,112,7,0.24,28,3,0,0.1,0.1],
  ['Horned Melon','Kiwano','1 horned melon pulp',100,44,1.8,7.6,1.3,1.5,5,5.3,123,13,1.13,8,5,0,5,0.3],
  ['Ash Gourd','Petha|पेठा|Winter Melon|Safed Kaddu','1 katori ash gourd',100,13,0.4,3,0.2,2.9,2,13,6,19,0.4,0,5,0,5,0.1],
  // Common varieties people search by name.
  ['Red Banana','Lal Kela|लाल केला','1 medium red banana',100,90,1.1,22.8,0.3,2.6,12.2,8.7,358,5,0.26,20,20,0.1,0.5,0.1],
  ['Elaichi Banana','Yelakki Banana|इलायची केला','2 small elaichi bananas',100,89,1.1,22.8,0.3,2.6,12.2,8.7,358,5,0.26,3,20,0.1,0.5,0.1],
  ['Nendran Banana','Nendran|नेन्द्रन केला','1 medium nendran banana',150,122,1.3,31.9,0.4,2.3,15,18.4,499,3,0.6,56,22,0.1,0.5,0.1],
  ['Ripe Plantain','Plantain|Pakka Kela','1 medium ripe plantain',179,122,1.3,31.9,0.4,2.3,15,18.4,499,3,0.6,56,22,0.1,0.5,0.1],
  ['Alphonso Mango','Hapus|हापुस आम|Alphonso Aam','1 katori diced alphonso mango',150,60,0.8,15,0.4,1.6,13.7,36.4,168,11,0.16,54,43,0.1,4.2,0.9],
  ['Kesar Mango','केसर आम|Kesar Aam','1 katori diced kesar mango',150,60,0.8,15,0.4,1.6,13.7,36.4,168,11,0.16,54,43,0.1,4.2,0.9],
  ['Dasheri Mango','दशहरी आम|Dasheri Aam','1 katori diced dasheri mango',150,60,0.8,15,0.4,1.6,13.7,36.4,168,11,0.16,54,43,0.1,4.2,0.9],
  ['Langra Mango','लंगड़ा आम|Langra Aam','1 katori diced langra mango',150,60,0.8,15,0.4,1.6,13.7,36.4,168,11,0.16,54,43,0.1,4.2,0.9],
  ['Banganapalli Mango','बंगनपल्ली आम','1 katori diced banganapalli mango',150,60,0.8,15,0.4,1.6,13.7,36.4,168,11,0.16,54,43,0.1,4.2,0.9],
  ['Totapuri Mango','तोपापुरी आम|Totapuri Aam','1 katori diced totapuri mango',150,55,0.8,13.5,0.4,1.6,11,36.4,168,11,0.16,54,43,0.1,4.2,0.9],
  ['Gala Apple','Gala Seb','1 medium gala apple',150,57,0.3,13.7,0.1,2.1,10.5,4.6,107,6,0.12,3,3,0,2.2,0.2],
  ['Fuji Apple','Fuji Seb','1 medium fuji apple',150,63,0.2,15.2,0.2,2.1,13,4.6,107,6,0.12,3,3,0,2.2,0.2],
  ['Granny Smith Apple','Green Apple|Hara Seb|हरा सेब','1 medium granny smith apple',150,58,0.4,13.6,0.2,2.8,9.6,4.6,107,6,0.12,3,3,0,2.2,0.2],
  ['Green Grapes','Hare Angoor|हरे अंगूर','1 katori green grapes',100,69,0.7,18.1,0.2,0.9,15.5,3.2,191,10,0.36,3,2,0,14.6,0.2],
  ['Black Grapes','Kale Angoor|काले अंगूर','1 katori black grapes',100,69,0.7,18.1,0.2,0.9,15.5,3.2,191,10,0.36,3,2,0,14.6,0.2],
  ['Red Grapes','Lal Angoor|लाल अंगूर','1 katori red grapes',100,69,0.7,18.1,0.2,0.9,15.5,3.2,191,10,0.36,3,2,0,14.6,0.2],
  ['Concord Grapes','Concord Grape','1 katori concord grapes',100,72,0.6,17.9,0.3,0.9,15,3.2,191,10,0.36,3,2,0,14.6,0.2],
  ['Strawberry Guava','Strawberry Amrood','2 strawberry guavas',100,68,2.6,14.3,1,5.4,8.9,228,417,18,0.26,31,49,0.3,2.6,0.7],
  ['Allahabadi Guava','इलाहाबादी अमरूद|White Guava','1 medium allahabadi guava',100,68,2.6,14.3,1,5.4,8.9,228,417,18,0.26,31,49,0.3,2.6,0.7],
  // Fig, dried fruit and olives.
  ['Fig','Fresh Fig|Anjeer|अंजीर|Figs','2 medium figs',100,74,0.8,19.2,0.3,2.9,16.3,2,232,35,0.37,3,6,0.1,4.7,0.1],
  ['Dried Fig','Dried Anjeer|सूखा अंजीर','3 dried figs',40,249,3.3,63.9,0.9,9.8,47.9,1.2,680,162,2.03,0,9,0.1,15.6,0.4],
  ['Medjool Dates','Medjool Khajoor','2 medjool dates',48,277,1.8,75,0.2,6.7,66.5,0,696,64,0.9,7,15,0,2.7,0.1],
  ['Raisins','Raisin|Kishmish|किशमिश','2 tbsp raisins',30,299,3.1,79.2,0.5,3.7,59.2,2.3,749,50,1.88,0,1,0.1,3.5,0.1],
  ['Golden Raisins','Sunehri Kishmish','2 tbsp golden raisins',30,302,3.4,80.3,0.1,4.5,62.7,2.3,749,50,1.88,0,1,0,3.5,0.1],
  ['Prunes','Dried Plums','4 prunes',40,240,2.2,63.9,0.4,7.1,38.1,0.6,732,43,0.93,39,4,0,59.5,0.4],
  ['Dried Apricot','Sukhi Khubani|सूखी खुबानी','5 dried apricot halves',35,241,3.4,62.6,0.5,7.3,53.4,1,1162,55,2.66,180,10,0,3.1,4.3],
  ['Dried Cranberries','Dried Cranberry','1 small katori dried cranberries',40,308,0.1,82.4,1.4,5.7,65,0.2,40,8,0.23,2,1,0.1,5,1.4],
  ['Dried Mango','Sukha Aam|सूखा आम','1 small katori dried mango',40,319,2.5,78.6,1.2,2.4,66,5,400,20,1,50,10,0.3,5,1],
  ['Dried Pineapple','Sukha Ananas','1 small katori dried pineapple',40,245,1.4,63.5,0.6,3.9,55,10,300,30,1,3,10,0,5,0.5],
  ['Dried Apple','Apple Rings|Sukha Seb','1 small katori dried apple',40,243,0.9,65.9,0.3,8.7,57.2,1,450,14,1.4,2,3,0,5,0.5],
  ['Green Olives','Green Olive|Hara Jaitoon|हरा जैतून','10 green olives',30,145,1,3.8,15.3,3.3,0,0.9,8,52,0.49,26,1,2.3,1.4,3.8],
  ['Black Olives','Black Olive|Kala Jaitoon|काला जैतून','10 black olives',30,115,0.8,6.1,10.7,3.2,0,1.5,8,88,3.44,17,0,1.4,0,1.7],
];

const round = (value, places = 1) => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};
const slug = name => `indian-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

function toFood(row, existing) {
  const [name, aliases, servingLabel, grams, kcal, protein, carbs, fat, fiber, sugar,
    vitaminC, potassium, calcium, iron, vitaminA, folate, saturatedFat = 0, vitaminK = 5, vitaminE = 0.3] = row;
  const scale = grams / 100;
  const scaled = (value, places = 1) => round(value * scale, places);
  const localNames = [...new Set([name, ...aliases.split('|').map(alias => alias.trim()).filter(Boolean)])];
  return {
    id: existing?.id ?? slug(name),
    name,
    local_names: localNames,
    category: existing?.category ?? 'Fruit & fresh produce',
    serving_label: servingLabel,
    serving_grams: grams,
    calories: Math.round(kcal * scale),
    protein_g: scaled(protein),
    carbs_g: scaled(carbs),
    fat_g: scaled(fat),
    fiber_g: scaled(fiber),
    micronutrients: {
      fiber_g: scaled(fiber),
      sugar_g: scaled(sugar),
      sodium_mg: Math.round(2 * scale),
      saturated_fat_g: scaled(saturatedFat),
      vitamin_a_mcg: Math.round(vitaminA * scale),
      vitamin_c_mg: scaled(vitaminC),
      vitamin_d_mcg: 0,
      vitamin_e_mg: scaled(vitaminE, 2),
      vitamin_k_mcg: scaled(vitaminK),
      vitamin_b1_mg: scaled(0.04, 2),
      vitamin_b2_mg: scaled(0.04, 2),
      vitamin_b3_mg: scaled(0.4, 2),
      vitamin_b6_mg: scaled(0.06, 2),
      vitamin_b12_mcg: 0,
      folate_mcg: Math.round(folate * scale),
      iron_mg: scaled(iron, 2),
      calcium_mg: Math.round(calcium * scale),
      potassium_mg: Math.round(potassium * scale),
      magnesium_mg: Math.round(Math.min(40, Math.max(5, potassium * 0.05)) * scale),
      zinc_mg: scaled(0.1 + protein * 0.05, 2),
    },
  };
}

const catalogueUrl = new URL('../data/indian-foods.json', import.meta.url);
const foods = JSON.parse(await readFile(catalogueUrl, 'utf8'));
const byName = new Map(foods.map(food => [food.name.toLowerCase(), food]));
const names = new Set();
let added = 0;
let updated = 0;
for (const row of FRUITS) {
  const key = row[0].toLowerCase();
  if (names.has(key)) throw new Error(`Duplicate fruit row: ${row[0]}`);
  names.add(key);
  const existing = byName.get(key);
  const food = toFood(row, existing);
  if (existing) {
    foods[foods.indexOf(existing)] = food;
    updated++;
  } else {
    if (foods.some(item => item.id === food.id)) throw new Error(`Duplicate id: ${food.id}`);
    foods.push(food);
    added++;
  }
}
await writeFile(catalogueUrl, `${JSON.stringify(foods, null, 2)}\n`);
console.log(`World fruits: ${FRUITS.length} rows, ${added} added, ${updated} refreshed, catalogue ${foods.length} foods.`);
