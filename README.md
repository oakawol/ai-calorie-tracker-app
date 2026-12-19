# Oakawol Calorie Tracker

A dark, mobile-first nutrition tracker built with Expo SDK 55, React Native, Expo Router, and strict TypeScript. Runs on iOS, Android, and the web.

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

Food photo logging, typed food logging, voice transcript parsing and packaged food extraction use GPT-6 Luna through Pollinations first, with fallbacks for reliability. Try the app at [calorie.oakawol.online](https://calorie.oakawol.online).

## One repository for Android and iOS

This is the only active repository for Oakawol Calorie Tracker. Android and iOS share this codebase. Platform settings live in app.json and app.config.js. GitHub Actions builds the Android APK and the iOS IPA from this repository. Background OTA publishing also exports Android and iOS from this repository. The separate Android repository is archived and read only.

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
- Profile: Mifflin–St Jeor calorie and macro goals, conservative adaptive TDEE, secure Gemini settings and Oakawol email code sign in.

## Oracle account and sync

Oakawol email code sign in runs on the Oracle calorie API. The same service stores diary sync data and private meal photos. Guest data stays on the device. Signed in diary changes sync to the account on Oracle. See [server/calorie-api/README.md](server/calorie-api/README.md) for service details.

## AI meal scanner

The server scanner runs on Oracle with Gemini 3.5 Flash Lite. The Gemini key stays in the Oracle service environment. Signed in accounts can use the server scanner. A personal Gemini key can also be saved in Profile settings. The personal key stays in iOS SecureStore with device only unlocked accessibility. Browser keys stay only in page memory and clear on reload. Keys travel in headers and are never displayed again. Camera permission is required for photo capture. Barcode lookup uses Open Food Facts without an account.

## Validation

```sh
npm run check
npm run lint
npm test
npx playwright install chromium
npm run test:e2e
npm run build:web
```

Vitest covers nutrition math and adaptive targets and fuzzy food search and serving normalization and scanner storage and dataset integrity. Playwright runs desktop Chrome and Pixel 7 workflows for logging and validation and deletion and persistence and goals and trends and navigation. These browser checks do not replace physical iPhone camera and Keychain and Oracle and Gemini checks. External API requests require network access. Food data and AI estimates may be incomplete.

## iOS builds

```sh
npx eas-cli login
npx eas-cli build:configure
npx eas-cli build --platform ios --profile preview
```

Apple developer membership and an Expo account are required for device distribution. `eas.json` includes preview and production profiles.


## Oracle service

The Oracle calorie API provides email code sign in and diary sync and private meal photos and chat rooms and the server scanner and self hosted Expo updates. Service notes live in [server/calorie-api/README.md](server/calorie-api/README.md).

## Indian food catalogue

The bundled catalogue merges Indian foods and extra foods and USDA foods inside the app. Values are independently assigned recipe estimates. They are not measured nutrition or a copied ICMR database. See [data/README.md](data/README.md).

Bundled rows make local search immediate and available offline. Alias and fuzzy search use bounded recency and frequency boosts from the current user logs.

```sh
npm run data:build
```

## Nutrition algorithms

[src/utils/algorithms.ts](src/utils/algorithms.ts) exposes the pure implementation in shared/algorithms.ts. EMA uses elapsed calendar days, so missing weigh-ins do not count as successive days. Adaptive TDEE requires at least 14 elapsed days, seven weigh-ins and explicitly confirmed complete food diaries for every day in the weight window. Confirm past days in Today; editing meals invalidates confirmation locally. A single meal never implies a complete day.

The adaptive estimate blends energy balance by 25%, caps changes at 150 kcal/day or 10% of baseline, and preserves calorie floors. It remains a heuristic requiring review, and does not compound previously adapted targets. Remaining macro allocation prioritizes the protein deficit, then divides carbohydrate/fat within the remaining calorie budget.

`npm run build:ios` verifies JavaScript bundling only; EAS creates the signed device binary. Native camera and Keychain and Gemini and Oracle TLS need device and server verification.

## Layout

`app/` contains Expo Router routes and the responsive navigation shell. `client/` contains screens and visual components. `src/` contains persistent state and auth and API services. `shared/` contains pure TypeScript domain logic. `server/calorie-api/` contains the Oracle service. `tests/` contains unit and browser verification.

Food data: independently estimated Indian recipe nutrition (see data/README.md) and Open Food Facts (Open Database License). Food thumbnails: Unsplash. Built-in favorites and the initial diary are illustrative sample data.
