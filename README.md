# Oakawol Calorie Tracker

A dark, mobile-first nutrition tracker built with Expo SDK 55, React Native, Expo Router, and strict TypeScript. Runs on iOS, Android, and the web.

## Run

Requires Node.js 22+ and npm.

```sh
npm ci
npm start
```

Open the QR code on an iPhone with an SDK 55 compatible Expo Go installation, or use a development build. Windows cannot run the iOS simulator; EAS can build iOS in the cloud. `npm run web` opens the browser version.

The app starts with a clearly labeled local sample diary. Meals, weights, and goals persist on the device. Dates use the device's calendar, including around midnight. Reset the sample diary from Profile. No account or API keys are needed for local tracking.

## Features

- Today: animated calorie ring, macro targets, date navigation, grouped meals, and deletion (swipe on iOS).
- Log / Scan: instant Indian food name/alias/fuzzy search, optional Open Food Facts packaged-food search, live barcode camera or manual barcode entry, AI meal photos, and quick add. Review nutrition and adjust servings before saving.
- Progress: 7 / 30 / 90 day weight chart with calendar-aware EMA smoothing and observed weights, daily weight check-ins, and weekly macro adherence for logged days.
- Profile: Mifflin–St Jeor calorie and macro goals, conservative adaptive TDEE, secure Gemini BYOK settings, Google sign-in, and email/password accounts.

## Supabase setup

1. Copy `.env.example` to `.env`. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` to your project URL and public anon key. Restart Expo after changing environment variables.
2. Run [supabase/schema.sql](supabase/schema.sql) and [supabase/indian_foods_seed.sql](supabase/indian_foods_seed.sql) in the Supabase SQL editor. The schema includes owner-only RLS policies, profile triggers, and constraints.
3. Enable email/password Auth. With confirmation enabled, confirm your email in the browser and then sign in in the app. Configure Supabase's confirmation redirect to your deployed website.
4. Signed-in accounts use a separate cloud diary; sample entries are never uploaded automatically. Signing out restores the local diary. Signed-in writes require a connection and report sync failures. Cached account data can be viewed when offline. Data refreshes when signing in or reopening the app; simultaneous changes on another device appear on the next refresh.

iOS auth sessions use chunked Expo SecureStore storage. Browser sessions use localStorage. Public app configuration never includes the service role key.

## AI meal scanner

The default scanner calls `scan-meal`, an authenticated Supabase Edge Function. The Gemini key stays in server secrets. The function uses the supplied precision nutritionist prompt, requests structured JSON, and validates the result. AI estimates require review before logging.

```sh
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase secrets set GEMINI_API_KEY=YOUR_GEMINI_KEY
npx supabase functions deploy scan-meal
```

Optionally set `GEMINI_MODEL` to a vision model available to your Gemini account; the default is `gemini-3.5-flash-lite`. The function explicitly verifies each user's bearer token. The default server scanner requires an authenticated account. Alternatively, choose **Use my Gemini key** in Profile: the personal key stays in iOS SecureStore with device-only unlocked accessibility; browser keys stay only in page memory and clear on reload. BYOK sends photos directly to Google using your quota and needs no Supabase account. Keys travel in headers and are never displayed again. Remove the key in Profile to return to the server scanner. Camera permission is required for photo capture. Barcode lookup uses Open Food Facts without an account.

## Validation

```sh
npm run check
npm run lint
npm test
npx playwright install chromium
npm run test:e2e
npm run build:web
```

Vitest covers nutrition math, EMA/adaptive targets, fuzzy food search, serving normalization, scanner storage/transports and dataset integrity. PGlite executes both SQL files twice and checks actual PostgreSQL RLS isolation, catalogue read-only access and diary invalidation triggers. Playwright runs desktop Chrome and Pixel 7 workflows for logging, validation, deletion, persistence, goals, trends, and navigation. These browser checks do not replace physical iPhone camera, Keychain, live Supabase RLS, or Gemini checks. External API requests require network access; food data and AI estimates may be incomplete.

## iOS builds

```sh
npx eas-cli login
npx eas-cli build:configure
npx eas-cli build --platform ios --profile preview
```

Apple developer membership and an Expo account are required for device distribution. Supply the public Supabase environment variables in the EAS build environment. `eas.json` includes preview and production profiles.


## Self-hosted Supabase on Oracle Cloud

The executable installer and full instructions are in [server/oci/README.md](server/oci/README.md). Deployment needs an SSH-accessible Ubuntu host, a DNS hostname, Google OAuth credentials and a server Gemini key. The installer pins upstream Supabase, explicitly selects Kong, generates strong passwords and signed anon/service JWTs, binds published backend ports to loopback, configures Caddy HTTPS and the host firewall, applies both SQL files and deploys the self-hosted scanner function. OCI Security Lists or NSGs must also admit ports 80/443. Public management routes are blocked.

```bash
# On the Ubuntu OCI host, from this repository:
sudo install -d -m 700 /root/reshape-config
sudo cp server/oci/deployment.env.example /root/reshape-config/deployment.env
sudo chmod 600 /root/reshape-config/deployment.env
sudo nano /root/reshape-config/deployment.env
sudo bash server/oci/deploy.sh /root/reshape-config/deployment.env
```

Copy the generated `/opt/reshape-supabase/docker/reshape-client.env` to the app root as `.env` and restart Expo. It contains only the public URL and anon key. Keep the server's full `.env` on the server. Secrets persist across repeat runs; back up database and storage volumes before upgrades.

Google's authorized redirect URI is `https://YOUR_SUPABASE_DOMAIN/auth/v1/callback`; GoTrue permits the mobile redirect `reshape://auth/callback`. Google sign-in uses PKCE and the system authentication browser, requiring a development/production build with that scheme. Set optional `WEB_APP_URL` in deployment.env for an additional exact web redirect. Email signup requires working SMTP. The OCI installer copies functions into the self-hosted Edge Runtime rather than using managed-project CLI deployment. Live deployment remains unverified until run against the target server.

## Indian food catalogue

The canonical [data/indian-foods.json](data/indian-foods.json) contains **581 distinct foods**, 18 categories and 1,386 names/aliases with realistic household portions and gram weights. [supabase/indian_foods_seed.sql](supabase/indian_foods_seed.sql) creates the requested table and idempotent seed with public read-only RLS. Values are independently assigned recipe estimates, not measured nutrition or a copied ICMR database; see [data/README.md](data/README.md).

Bundled rows make local search immediate and available offline. Configured Supabase catalogue rows refresh once per app session, with an offline fallback. Alias and fuzzy search use bounded recency/frequency boosts from the current user's logs.

```sh
npm run data:build
node scripts/build-indian-foods.mjs --check
python server/oci/selftest.py
```

## Nutrition algorithms

[src/utils/algorithms.ts](src/utils/algorithms.ts) exposes the pure implementation in shared/algorithms.ts. EMA uses elapsed calendar days, so missing weigh-ins do not count as successive days. Adaptive TDEE requires at least 14 elapsed days, seven weigh-ins and explicitly confirmed complete food diaries for every day in the weight window. Confirm past days in Today; editing meals invalidates confirmation locally and transactionally in PostgreSQL. A single meal never implies a complete day.

The adaptive estimate blends energy balance by 25%, caps changes at 150 kcal/day or 10% of baseline, and preserves calorie floors. It remains a heuristic requiring review, and does not compound previously adapted targets. Remaining macro allocation prioritizes the protein deficit, then divides carbohydrate/fat within the remaining calorie budget.

`npm run build:ios` verifies JavaScript bundling only; EAS creates the signed device binary. Native camera, Keychain, real OAuth and Gemini, OCI startup and TLS need device/server verification.

## Layout

`app/` contains Expo Router routes and the responsive navigation shell; `client/` contains screens and visual components; `src/` contains persistent state, auth, and API services; `shared/` contains pure TypeScript domain logic; `supabase/` contains deployable SQL and the AI function; `tests/` contains unit and browser verification. `server/supabase/` is the authored backend source mirrored at the standard root Supabase CLI location.

Food data: independently estimated Indian recipe nutrition (see data/README.md) and Open Food Facts (Open Database License). Food thumbnails: Unsplash. Built-in favorites and the initial diary are illustrative sample data.
