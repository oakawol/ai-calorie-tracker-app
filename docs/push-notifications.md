# Closed app chat push setup

## Chosen route

Oracle sends directly to Google FCM for Android and Apple APNs for iOS.
The app registers native device tokens with `getDevicePushTokenAsync`.
No EAS project id is required for this route. Expo push remains only as a
fallback for older Expo tokens if a project id is added later.

Closed or killed app alerts still need native setup and a fresh IPA and APK
installed over the old app. Do not delete the old app.

## Current blocker

The Firebase project `oakawol-calorie-tracker` is ready on the free Spark
plan. Its Android app uses package name `app.reshape.nutrition`. Cloud
Messaging API V1 is enabled. The public `google-services.json` file is now
in the repo root and `app.config.js` uses it automatically.

The FCM service account private key is still missing. It must arrive through
the one time secure upload page at `/calorie-api/secure/fcm-key` with a
server generated token. Never paste it in chat and never commit it. The
page uses a hashed one time token with a short expiry and an attempt limit.
It validates the JSON and project id before saving the file outside git
with owner only permissions. It then sets `FCM_SERVICE_ACCOUNT_FILE` and
restarts the API service so health can report `androidDirect` true.

Real Android delivery still needs that private key plus a fresh APK and a
killed app test on a real phone.

## Android setup. Free

1. Sign in to Firebase Console with the Google account that will own the app.
2. Create a Firebase project. The Spark plan is enough. FCM sending is free.
3. Add an Android app with package name `app.reshape.nutrition`.
4. Download `google-services.json`.
5. Put that file in the repo root. `app.config.js` adds
   `android.googleServicesFile` automatically when the file exists.
   This file contains public app identifiers and may be committed.
6. In Firebase Project settings then Service accounts, generate a new private
   key for Firebase Cloud Messaging API V1.
7. Upload that private JSON through a secure file upload or secure vault.
   Never paste it in chat and never commit it.
8. Install it on Oracle outside git with owner only permissions and set one
   of these server environment values.

```bash
FCM_SERVICE_ACCOUNT_FILE=/secure/path/firebase-service-account.json
# or
FCM_SERVICE_ACCOUNT_JSON=<secret json value>
FCM_PROJECT_ID=<firebase project id>
```

The project id can normally be read from the service account JSON.

## iOS setup

APNs sending has no per message charge. Creating the APNs key and push
provisioning requires a paid Apple Developer Program account. If a friend
signs the IPA, that same paid Apple team must provide all of these.

1. Bundle id `app.reshape.nutrition` with Push Notifications enabled.
2. Provisioning profile for that bundle id with the push entitlement.
3. APNs Auth Key `.p8` file.
4. APNs Key ID.
5. Apple Team ID.

Upload the `.p8` file through a secure file upload or secure vault. Never
paste it in chat and never commit it. Install it on Oracle outside git with
owner only permissions and set these server environment values.

```bash
APNS_KEY_FILE=/secure/path/AuthKey.p8
APNS_KEY_ID=<key id>
APNS_TEAM_ID=<team id>
APNS_BUNDLE_ID=app.reshape.nutrition
APNS_ENV=production
```

Use `APNS_ENV=sandbox` only for a development signed build. The production
IPA must use the production APNs host and production entitlement.

## What the code does

- Requests notification permission from an explicit Enable tap and from chat.
- Creates the Android `oakawol-chat` channel with high importance, sound and
  vibration before token registration.
- Registers the native FCM or APNs token on sign in, foreground, token refresh
  and Enable.
- Removes the current token from Oracle on sign out.
- Stores token type and platform on Oracle.
- Sends sender, room and message preview with badge, sound, channel and exact
  room data.
- Respects per room mute. Mentions still alert in a muted room.
- Sends a silent data only wake beside every Android chat alert. Android
  shows a notification payload without waking a terminated app. The silent
  wake runs the delivered receipt task so the sender gets double grey ticks
  while the app is closed. Blue ticks still wait for the room to be read.
- Muted Android rooms get the silent wake only. No banner is shown.
- Failed receipts stay queued on the phone and retry on the next open.
- Suppresses the banner when that exact room is already open.
- Opens the exact room from a tap, including cold start.
- Deletes invalid FCM, APNs and Expo tokens reported by the provider.
- Health reports only whether direct Android, direct iOS and Expo fallback are
  configured. It never exposes a token or secret.
- Send test alert tests the real Oracle to provider path.

## Build and killed app test

1. Add `google-services.json` for Android.
2. Install FCM and APNs secrets on Oracle and restart the API service.
3. Confirm health shows `pushConfigured.androidDirect` and
   `pushConfigured.iosDirect` as true for the platforms being tested.
4. Build a fresh IPA and APK.
5. Install over the old app. Do not delete the old app.
6. Sign in, open Profile then Reminders and health sync then Chat Push.
7. Tap Enable chat alerts and allow notifications.
8. Tap Send test alert.
9. Kill the app fully.
10. Send a message from another account.
11. Confirm the alert arrives and the sender gets double grey ticks.
12. Tap the alert and confirm the exact room opens and ticks turn blue.
13. Repeat with the room muted. No banner should show and double grey
    ticks should still arrive.
14. Repeat with a mention in the muted room. The banner should show.

## Cost

- Firebase Cloud Messaging: free.
- Oracle server: existing server.
- APNs messages: free.
- Apple Developer Program: paid yearly unless the signing friend already has
  a paid account and provides the APNs key and push provisioning.
- EAS project: not required for the direct route.
