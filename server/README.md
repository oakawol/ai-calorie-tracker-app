# Reshape backend

Supabase provides Postgres, Auth, and the meal scanning Edge Function. No additional Node server is needed. For the requested Oracle Cloud deployment, follow [OCI Ubuntu deployment](oci/README.md). Its installer uses the canonical repository-root `supabase/schema.sql`, `supabase/indian_foods_seed.sql`, and `supabase/functions/scan-meal/index.ts`, configures Google OAuth and Gemini, and verifies HTTPS endpoints.

`server/supabase/` contains synchronized schema/function mirrors for compatibility. Edit the root files first. The 500+ food seed remains canonical at root and is not duplicated here. The steps below are an alternative for a managed Supabase project, rather than the OCI installer.

1. Create a Supabase project, then run root `supabase/schema.sql` and `supabase/indian_foods_seed.sql` in its SQL editor. The scripts create tables, constraints, ownership policies, profile triggers, and the food catalogue. They can be re-run against this schema.
2. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in the app environment. Only the project URL and public key belong in the app.
3. Configure Auth email confirmation and redirect URLs for your installation (the app scheme is `reshape`). Email confirmation opens in the browser; return to the app and sign in after confirmation.
4. Install/authenticate Supabase CLI, link your project: `supabase --workdir server link --project-ref YOUR_PROJECT_REF`.
5. Set the server secret: `supabase --workdir server secrets set GEMINI_API_KEY=YOUR_KEY`. Optionally set `GEMINI_MODEL` to a compatible vision model; default is `gemini-3.5-flash-lite`.
6. Deploy: `supabase --workdir server functions deploy scan-meal`.

The scanner accepts POST JSON `{ "imageBase64": "...", "mimeType": "image/jpeg" }` with a signed-in user's bearer token. It verifies the token through Supabase Auth before invoking Gemini, validates image size and the returned estimate, and keeps the Gemini key server-side. Nutrition estimates require user review before logging. Invalid/expired sessions receive 401; missing configuration receives 503.

All user data policies compare the authenticated user's ID with the row owner for reads, writes, updates, and deletes. Account deletion cascades through data. Never put a service-role key or Gemini key in `EXPO_PUBLIC_*` variables.

Database mapping: `profiles.id` is the auth user UUID. `food_logs` and `weight_logs` use client-generated text IDs and a UUID `user_id`. Shared `FoodLog.date/meal/name/serving/macros` map to `logged_date/meal_type/food_name/serving_size/calories,protein_g,carbs_g,fat_g`; `food_id` preserves food identity for search personalization. Shared weight `date/weight` maps to `logged_date/weight_kg`; one weight entry per user per date. `diary_days` records explicitly completed intake days for adaptive TDEE estimates, with owner-only access. `indian_foods` permits public reads and blocks client writes.

Cloud deployment, live Auth/RLS, and Gemini requests require project credentials and are not verified by local TypeScript tests.

## Onboarding, routines and durable history migration

Re-run the updated root supabase/schema.sql before this app version. The additive migration preserves existing profiles and adds optional body_fat_pct (5–60), weekly_rate_kg (0–1), and onboarding_completed. Existing profiles remain incomplete until onboarding finishes.

saved_foods stores named routines containing 1–30 validated Food snapshots and a default meal. food_history stores a deduplicated snapshot, latest logging time and lifetime logging count per owner/key; deleting diary entries preserves history. Both tables enforce owner-only RLS and deny anonymous access.

The authenticated log_food(p_log jsonb, p_food_key text, p_food jsonb) RPC atomically inserts a diary entry and increments history. It derives user_id from auth.uid() and runs as the caller with RLS. Retrying the same diary ID does not increment twice. The app supplies its canonical snapshot key, avoiding divergent SQL name normalization. Legacy logs can be reconstructed into history by the app; the SQL does not manufacture past lifetime frequency.

Legacy hydration uses authenticated merge_food_history(p_entries jsonb), accepting up to 10,000 entries containing food_key, food, last_logged_at and log_count. Upserts preserve greatest count/timestamp; repeated hydration neither recounts nor overwrites concurrent newer history.
