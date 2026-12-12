import { createClient } from 'npm:@supabase/supabase-js@2';

const PROMPT = `You are a precision nutritionist AI. Interpret the spoken or typed meal description in English, Hindi, or Hinglish and estimate its nutritional content. For example, 2 roti aur ek katori dal tadka means two rotis and one bowl of dal tadka. Respect stated quantities and Indian serving sizes. If no food is described, do not invent a meal; return null rather than inventing food.
Return ONLY valid JSON with no markdown or extra text, matching this exact schema:
{
  "food_name": "string (concise meal name)",
  "serving_description": "string (e.g., '1 bowl (~350g)')",
  "estimated_calories": number,
  "protein_g": number,
  "carbs_g": number,
  "fat_g": number,
  "confidence": "high" | "medium" | "low"
}
If multiple items are described, combine them into a single meal estimate. Round all numbers to the nearest integer.`;
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const schema = {
  type: ['object', 'null'],
  properties: { food_name: { type: 'string' }, serving_description: { type: 'string' }, estimated_calories: { type: 'integer' }, protein_g: { type: 'integer' }, carbs_g: { type: 'integer' }, fat_g: { type: 'integer' }, confidence: { type: 'string', enum: ['high', 'medium', 'low'] } },
  required: ['food_name', 'serving_description', 'estimated_calories', 'protein_g', 'carbs_g', 'fat_g', 'confidence'],
};

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return reply({ error: 'Use POST to scan a meal.' }, 405);
  const auth = request.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return reply({ error: 'Sign in to scan a meal.' }, 401);
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const apiKey = Deno.env.get('GEMINI_API_KEY');
  if (!supabaseUrl || !anonKey || !apiKey) return reply({ error: 'Meal scanning is not configured yet.' }, 503);
  try {
    const client = createClient(supabaseUrl, anonKey, { auth: { persistSession: false }, global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(10000) }) } });
    const { data, error } = await client.auth.getUser(auth.slice(7));
    if (error || !data.user) return reply({ error: 'Your session expired. Please sign in again.' }, 401);
    // Bound body reads, including requests without Content-Length.
    const maxBody = 8 * 1024 * 1024;
    if (Number(request.headers.get('content-length')) > maxBody) return reply({ error: 'Recording is too large. Use a shorter recording.' }, 413);
    const reader = request.body?.getReader();
    if (!reader) return reply({ error: 'A meal description is required.' }, 400);
    const chunks: Uint8Array[] = []; let length = 0;
    while (true) {
      const part = await reader.read(); if (part.done) break;
      length += part.value.length;
      if (length > maxBody) { await reader.cancel(); return reply({ error: 'Recording is too large. Use a shorter recording.' }, 413); }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(length); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    let body: Record<string, unknown>;
    try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return reply({ error: 'Invalid JSON request.' }, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({ error: 'Expected a JSON meal description.' }, 400);
    const textInput = body.text; const audio = body.audioBase64; const mime = body.mimeType;
    if ((typeof textInput === 'string') === (typeof audio === 'string')) return reply({ error: 'Provide either text or audio.' }, 400);
    if (typeof textInput === 'string' && (!textInput.trim() || textInput.length > 4000)) return reply({ error: 'Describe your meal in up to 4000 characters.' }, 400);
    if (typeof audio === 'string' && (audio.length < 100 || audio.length > maxBody - 16384 || audio.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(audio) || !['audio/flac','audio/aiff','audio/mp3','audio/opus','audio/mp4','audio/m4a','audio/x-m4a','audio/mpeg','audio/wav','audio/x-wav','audio/webm','audio/ogg','audio/aac'].includes(String(mime)))) return reply({ error: 'Provide valid meal audio under 6 MB.' }, 400);
    const parts: Record<string, unknown>[] = [{ text: PROMPT }];
    if (typeof textInput === 'string') parts.push({ text: 'Meal description: ' + textInput });
    else parts.push({ inlineData: { mimeType: mime, data: audio } });
    const model = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
    if (!/^[a-zA-Z0-9.-]+$/.test(model)) return reply({ error: 'Meal scanning configuration is invalid.' }, 503);
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', signal: AbortSignal.timeout(45000), headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { maxOutputTokens: 2048, responseMimeType: 'application/json', responseJsonSchema: schema } }),
    });
    if (!response.ok) return reply({ error: response.status === 429 ? 'Meal scanning is busy. Try again shortly.' : 'Could not analyze this meal description. Please try again.' }, response.status === 429 ? 429 : 502);
    const payload = await response.json();
    const text = payload.candidates?.[0]?.content?.parts?.filter((part: { thought?: boolean }) => part.thought !== true).map((part: { text?: string }) => part.text || '').join('');
    let estimate: Record<string, unknown>;
    try { estimate = JSON.parse(text); } catch { return reply({ error: 'No meal estimate was returned. Try describing your meal again.' }, 502); }
    if (!estimate || typeof estimate !== 'object' || typeof estimate.food_name !== 'string' || !estimate.food_name.trim() || estimate.food_name.length > 300 || typeof estimate.serving_description !== 'string' || !estimate.serving_description.trim() || estimate.serving_description.length > 500 || !['high', 'medium', 'low'].includes(String(estimate.confidence))) return reply({ error: 'The meal estimate was incomplete. Try describing your meal again.' }, 502);
    const result: Record<string, unknown> = { food_name: estimate.food_name.trim(), serving_description: estimate.serving_description.trim(), confidence: estimate.confidence };
    for (const key of ['estimated_calories', 'protein_g', 'carbs_g', 'fat_g']) {
      const value = estimate[key];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > (key === 'estimated_calories' ? 20000 : 3000)) return reply({ error: 'The meal estimate could not be verified. Please try again.' }, 502);
      result[key] = Math.round(value);
    }
    return reply(result);
  } catch (error) {
    return reply({ error: error instanceof DOMException && ['AbortError','TimeoutError'].includes(error.name) ? 'Meal scanning timed out. Please try again.' : 'Meal scanning is temporarily unavailable. Please try again.' }, 503);
  }
});
