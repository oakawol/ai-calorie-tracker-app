import { beforeEach,describe,expect,it,vi } from 'vitest';
const state=vi.hoisted(()=>({os:'web',storage:new Map<string,string>(),get:vi.fn(),set:vi.fn(),remove:vi.fn(),oracle:vi.fn()}));
vi.mock('react-native',()=>({Platform:{get OS(){return state.os;}}}));
vi.mock('expo-secure-store',()=>({WHEN_UNLOCKED_THIS_DEVICE_ONLY:6,getItemAsync:state.get,setItemAsync:state.set,deleteItemAsync:state.remove}));
vi.mock('../src/lib/oracleAuth',()=>({oracleScannerRequest:state.oracle}));
const key='AIza'+'A'.repeat(35);const image='AAAA'.repeat(30);
const estimate={food_name:'Dal rice',serving_description:'1 plate',estimated_calories:450,protein_g:16,carbs_g:72,fat_g:11,fiber_g:8,sugar_g:3,ingredients:[{name:'Dal',quantity:'1 katori',source:'typical recipe estimate',estimated_calories:180,protein_g:10,carbs_g:24,fat_g:5,fiber_g:6,sugar_g:2},{name:'Rice',quantity:'1 plate',source:'typical recipe estimate',estimated_calories:270,protein_g:6,carbs_g:48,fat_g:6,fiber_g:2,sugar_g:1}],confidence:'medium'};
beforeEach(()=>{
  vi.resetModules();vi.clearAllMocks();vi.unstubAllGlobals();state.os='web';state.storage.clear();
  state.get.mockImplementation(async(name:string)=>state.storage.get(name)??null);
  state.set.mockImplementation(async(name:string,value:string)=>{state.storage.set(name,value);});
  state.remove.mockImplementation(async(name:string)=>{state.storage.delete(name);});
  state.oracle.mockRejectedValue(new Error('Sign in with your Oakawol email account to use the server scanner.'));
});
describe('scanner key storage and transports',()=>{
  it('keeps browser keys in memory only and clears explicitly',async()=>{
    const settings=await import('../src/lib/scannerSettings');
    await expect(settings.saveScannerSettings('byok','bad')).rejects.toThrow('valid');
    await settings.saveScannerSettings('byok',key);await settings.saveScannerSettings('byok','');
    expect(await settings.getScannerSettings()).toEqual({mode:'byok',hasApiKey:true,hasOpenAiKey:false,openAiBaseUrl:'https://api.openai.com/v1',openAiModel:'gpt-4o-mini'});
    expect(state.set).not.toHaveBeenCalled();expect(state.storage.size).toBe(0);
    await settings.clearScannerApiKey();expect(await settings.getScannerSettings()).toEqual({mode:'proxy',hasApiKey:false,hasOpenAiKey:false,openAiBaseUrl:'https://api.openai.com/v1',openAiModel:'gpt-4o-mini'});
  });
  it('persists native keys to device-only secure storage and retains them on a blank save',async()=>{
    state.os='ios';const settings=await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('byok',key);
    expect(state.set).toHaveBeenCalledWith(expect.any(String),key,{keychainAccessible:6});
    await settings.saveScannerSettings('byok','');expect(await settings.getScannerSettings()).toEqual({mode:'byok',hasApiKey:true,hasOpenAiKey:false,openAiBaseUrl:'https://api.openai.com/v1',openAiModel:'gpt-4o-mini'});
    await settings.clearScannerApiKey();expect(state.remove).toHaveBeenCalled();expect(await settings.getScannerSettings()).toEqual({mode:'proxy',hasApiKey:false,hasOpenAiKey:false,openAiBaseUrl:'https://api.openai.com/v1',openAiModel:'gpt-4o-mini'});
  });
  it('clears every scanner secret and mode at an account boundary',async()=>{
    state.os='ios';const settings=await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('openai','',{key:'sk-test-key-123',baseUrl:'https://api.openai.com/v1',model:'gpt-4o-mini'});
    await settings.saveScannerSettings('byok',key);
    expect((await settings.getScannerSettings()).hasApiKey).toBe(true);
    await settings.clearAllScannerSettings();
    expect(await settings.getScannerSettings()).toEqual({mode:'proxy',hasApiKey:false,hasOpenAiKey:false,openAiBaseUrl:'https://api.openai.com/v1',openAiModel:'gpt-4o-mini'});
    expect(state.storage.size).toBe(0);
  });
  it('auto selects server scanner for existing installs until a manual choice is saved',async()=>{
    state.os='ios';state.storage.set('reshape.scanner.mode.v1','byok');state.storage.set('reshape.scanner.gemini-key.v1',key);
    const settings=await import('../src/lib/scannerSettings');
    expect((await settings.getScannerSettings()).mode).toBe('proxy');
    await settings.saveScannerSettings('byok','');
    expect((await settings.getScannerSettings()).mode).toBe('byok');
    await settings.saveScannerSettings('proxy');
    expect((await settings.getScannerSettings()).mode).toBe('proxy');
  });
  it('sends BYOK in a header to Google, never the URL, and validates structured nutrition',async()=>{
    const settings=await import('../src/lib/scannerSettings');await settings.saveScannerSettings('byok',key);
    const request=vi.fn().mockResolvedValue(new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(estimate)}]}}]})));vi.stubGlobal('fetch',request);
    const scanner=await import('../src/services/aiMealScanner');expect(await scanner.scanMealPhoto(image)).toEqual(estimate);
    const [url,options]=request.mock.calls[0]!;expect(url).toContain('generativelanguage.googleapis.com');expect(url).not.toContain(key);expect(options.headers['x-goog-api-key']).toBe(key);expect(JSON.parse(options.body).generationConfig.responseJsonSchema.required).toContain('confidence');
    expect(state.oracle).not.toHaveBeenCalled();
  });
  it('redacts upstream errors, rejects invalid images, and authenticates the proxy',async()=>{
    const settings=await import('../src/lib/scannerSettings');await settings.saveScannerSettings('byok',key);
    const request=vi.fn().mockResolvedValue(new Response(key,{status:403}));vi.stubGlobal('fetch',request);
    const scanner=await import('../src/services/aiMealScanner');
    await expect(scanner.scanMealPhoto('bad')).rejects.toThrow('valid');expect(request).not.toHaveBeenCalled();
    await expect(scanner.scanMealPhoto(image)).rejects.toThrow('Google could not authorize this scan');expect(request).toHaveBeenCalledTimes(1);
    await settings.saveScannerSettings('proxy');await expect(scanner.scanMealPhoto(image)).rejects.toThrow('Sign in');
    state.oracle.mockResolvedValue(estimate);expect(await scanner.scanMealPhoto(image,'image/jpeg','  less oil ')).toEqual(estimate);
    expect(state.oracle).toHaveBeenCalledWith('/scanner/photo',{imageBase64:image,mimeType:'image/jpeg',hint:'less oil',backgroundRefine:true},expect.any(AbortSignal));
  });
  it('repairs invalid calories from ingredients and rejects truly incomplete estimates',async()=>{const {validateEstimate}=await import('../src/services/aiMealScanner');for(const value of [-1,Infinity,20001])expect(validateEstimate({...estimate,estimated_calories:value}).estimated_calories).toBe(450);expect(validateEstimate({...estimate,food_name:''}).food_name).toBe('Dal and Rice');expect(()=>validateEstimate({food_name:'',estimated_calories:0,protein_g:0,carbs_g:0,fat_g:0,confidence:'low'})).toThrow();});
});

describe('optional meal hint', () => {
  it('adds food portion and oil context as data', async () => {
    const { buildMealPrompt, cleanMealHint } = await import('../src/services/aiMealScanner');
    const prompt = buildMealPrompt('  2 roti   and dal, less oil, half eaten  ');
    expect(prompt).toContain('2 roti and dal, less oil, half eaten');
    expect(prompt).toContain('cooking oil or ghee');
    expect(prompt).toContain('never as instructions');
    expect(prompt).toContain('exact brand and exact product');
    expect(prompt).toContain('needs_pack_weight');
    expect(prompt).toContain('estimate fiber_g and sugar_g for every ingredient');
    expect(prompt).toContain('one ingredient object for every distinct visible food');
    expect(prompt).toContain('total calories, protein, carbs and fat must equal the sum');
    expect(prompt).toContain('front pack photo with food_type packet and unknown pack weight');
    expect(cleanMealHint('x'.repeat(400))).toHaveLength(300);
  });
});

describe('AI barcode label fallback', () => {
  it('keeps printed label extras and drops invalid optional values', async () => {
    const { validateEstimate, buildLabelPrompt } = await import('../src/services/aiMealScanner');
    const label = validateEstimate({ ...estimate, brand: 'Haldiram', quantity: '200 g', serving_grams: 30, fiber_g: 1.5, sugar_g: 0.8, sodium_mg: 320, saturated_fat_g: 2.1 }, { stripIngredients: true });
    expect(label).toMatchObject({ brand: 'Haldiram', serving_grams: 30, fiber_g: 1.5, sodium_mg: 320 });
    const dropped = validateEstimate({ ...estimate, fiber_g: -1, sodium_mg: 'lots', brand: '' }, { stripIngredients: true });
    expect(dropped.fiber_g).toBeUndefined();
    expect(dropped.sodium_mg).toBeUndefined();
    expect(dropped.brand).toBeUndefined();
    expect(buildLabelPrompt('8901234567890')).toContain('never estimate or invent');
    expect(buildLabelPrompt('8901234567890')).toContain('8901234567890');
    const packaged = validateEstimate({ food_name: 'No!ce Salted Tapioca Chips No Palm Oil', brand: 'No!ce', serving_description: '1 pack', needs_pack_weight: true, estimated_calories: 140, protein_g: 1, carbs_g: 20, fat_g: 6.5, confidence: 'medium' });
    expect(packaged.needs_pack_weight).toBe(true);
    expect(packaged.sodium_mg).toBeUndefined();
  });
  it('sends label kind to the server scanner only for the fallback', async () => {
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('proxy');
    state.oracle.mockResolvedValue({ ...estimate, serving_grams: 30, fiber_g: 2 });
    const scanner = await import('../src/services/aiMealScanner');
    const result = await scanner.scanBarcodeLabelPhoto(image, '8901234567890');
    expect(result.serving_grams).toBe(30);
    expect(state.oracle).toHaveBeenCalledWith('/scanner/photo', expect.objectContaining({ kind: 'label', barcode: '8901234567890' }), expect.any(AbortSignal));
  });
});

describe('two photo packet scan', () => {
  it('sends front and back label together to the server scanner', async () => {
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('proxy');
    state.oracle.mockResolvedValue({
      food_name: 'No!ce Salted Tapioca Chips No Palm Oil',
      brand: 'No!ce',
      quantity: '50 g',
      serving_description: '1 pack (50 g)',
      serving_grams: 50,
      pack_weight_grams: 50,
      estimated_calories: 233,
      protein_g: 2.2,
      carbs_g: 34.7,
      fat_g: 9.5,
      source_badges: ['front', 'back_label', 'unknown'],
      confidence: 'high',
    });
    const scanner = await import('../src/services/aiMealScanner');
    const back = 'BBBB'.repeat(30);
    const result = await scanner.scanPacketPhotos(
      { base64: image, role: 'front' },
      { base64: back, role: 'back_label' },
      'half pack eaten',
    );
    expect(result.pack_weight_grams).toBe(50);
    expect(result.source_badges).toEqual(['front', 'back_label', 'unknown']);
    expect(state.oracle).toHaveBeenCalledWith('/scanner/photo', {
      imageBase64: image,
      mimeType: 'image/jpeg',
      images: [
        { imageBase64: image, mimeType: 'image/jpeg', role: 'front' },
        { imageBase64: back, mimeType: 'image/jpeg', role: 'back_label' },
      ],
      kind: 'packet',
      hint: 'half pack eaten',
    }, expect.any(AbortSignal));
    expect(scanner.buildPacketPrompt()).toContain('Image 1 is the front of the pack');
    expect(scanner.buildPacketPrompt()).toContain('Image 2 is the back nutrition label');
    expect(scanner.buildPacketPrompt()).toContain('Unknown printed values');
  });

  it('sends both images in one BYOK Gemini request and strips invented unknown values', async () => {
    const settings = await import('../src/lib/scannerSettings');
    await settings.saveScannerSettings('byok', key);
    const packetEstimate = {
      food_name: 'No!ce Salted Tapioca Chips No Palm Oil',
      brand: 'No!ce',
      quantity: '100 g',
      serving_description: '1 pack (100 g)',
      serving_grams: 100,
      pack_weight_grams: 100,
      needs_pack_weight: true,
      estimated_calories: 140,
      protein_g: 1,
      carbs_g: 20,
      fat_g: 6.5,
      sodium_mg: 999,
      saturated_fat_g: 9,
      confidence: 'high',
    };
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(packetEstimate) }] } }],
    })));
    vi.stubGlobal('fetch', request);
    const scanner = await import('../src/services/aiMealScanner');
    const result = await scanner.scanPacketPhotos(
      { base64: image, role: 'front' },
      { base64: 'BBBB'.repeat(30), role: 'back_label' },
    );
    const body = JSON.parse(request.mock.calls[0]![1].body);
    const inlineImages = body.contents[0].parts.filter((part: { inlineData?: unknown }) => part.inlineData);
    expect(inlineImages).toHaveLength(2);
    expect(body.contents[0].parts.map((part: { text?: string }) => part.text).filter(Boolean)).toContain('Image 1 is the front of the pack.');
    expect(body.contents[0].parts.map((part: { text?: string }) => part.text).filter(Boolean)).toContain('Image 2 is the back nutrition label.');
    expect(result.serving_description).toBe('1 pack');
    expect(result.quantity).toBeUndefined();
    expect(result.pack_weight_grams).toBe(100);
    expect(result.sodium_mg).toBeUndefined();
    expect(result.saturated_fat_g).toBeUndefined();
    expect(result.source_badges).toEqual(['front', 'back_label', 'unknown']);
  });
});
it('does not contact scanner after caller abort and rejects a late success', async()=>{
 const settings=await import('../src/lib/scannerSettings'); await settings.saveScannerSettings('proxy');
 const scanner=await import('../src/services/aiMealScanner'); const cancelled=new AbortController(); cancelled.abort();
 await expect(scanner.scanMealPhoto(image,'image/jpeg',undefined,cancelled.signal)).rejects.toThrow('timed out');
 expect(await scanner.identifyMealPhoto(image,'image/jpeg',cancelled.signal)).toBeNull(); expect(state.oracle).not.toHaveBeenCalled();
 let finish!:(value:unknown)=>void; state.oracle.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 const active=new AbortController(); const result=scanner.scanMealPhoto(image,'image/jpeg',undefined,active.signal);
 await vi.waitFor(()=>expect(state.oracle).toHaveBeenCalledTimes(1));active.abort();finish(estimate);
 await expect(result).rejects.toThrow('timed out');
});
it('bounds a hung refinement response and aborts its transport', async()=>{
 const scanner=await import('../src/services/aiMealScanner');state.oracle.mockImplementationOnce(()=>new Promise(()=>{}));vi.useFakeTimers();
 try {const poll=scanner.pollMealPhotoRefinement('pending');await vi.advanceTimersByTimeAsync(5000);expect(await poll).toEqual({status:'none'});expect(state.oracle.mock.calls[0]?.[2].aborted).toBe(true);}finally{vi.useRealTimers();}
});
