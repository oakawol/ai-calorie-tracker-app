# Chat push notifications setup

## Why closed app alerts do not arrive today

The app and server code for chat push is ready. Two native pieces are missing.

1. There is no EAS project id in app config. Without it the phone cannot get an Expo push token, so no token reaches the server.
2. There are no APNs or FCM credentials registered for this app, and no google-services.json in the repo. Expo Push Service needs those credentials to deliver to Apple and Google.

Local alerts while the app is open work by OTA. Closed or killed app alerts need the steps below plus a new IPA and APK installed over the old app. Do not delete the old app.

## One time setup

Run these on a computer signed in to the Expo account that will own the app.

```bash
npx eas-cli@latest login
npx eas-cli@latest init
```

The init command writes extra.eas.projectId into app config. Commit that change. The project id is public config. It is not a secret.

## Android FCM credentials

1. Open Firebase Console and create or open the project for package app.reshape.nutrition.
2. Add an Android app with package name app.reshape.nutrition.
3. Download google-services.json and place it in the repo root.
4. Add this inside the android section of app config.

```json
"googleServicesFile": "./google-services.json"
```

5. In Firebase Project settings then Service accounts, generate a private key JSON for Firebase Cloud Messaging API V1.
6. Upload that key to EAS credentials for Android push notifications. Never commit the service account key and never paste it in chat.

```bash
npx eas-cli@latest credentials
```

Choose Android then Push Notifications then FCM V1 service account key.

## iOS APNs credentials

1. The Apple Developer account that signs the app must have Push Notifications enabled for bundle id app.reshape.nutrition.
2. Create an APNs Auth Key in Apple Developer Certificates Identifiers and Profiles then Keys. Enable Apple Push Notifications service.
3. Upload the .p8 key with its Key ID and Team ID to EAS credentials for iOS push notifications. Never commit the .p8 file and never paste it in chat.

```bash
npx eas-cli@latest credentials
```

Choose iOS then Push Notifications then APNs Auth Key.

If a friend certificate signs the IPA, that same Apple team must enable push for the bundle id and provide the APNs key. A signing certificate alone is not enough.

## Build and test

1. Build a fresh IPA and APK with the project id and google-services.json included.
2. Install over the old app. Do not delete the old app.
3. Open the app and sign in.
4. Open Profile then Reminders and health sync then Chat Push.
5. Tap Enable chat alerts and allow notifications.
6. Tap Send test alert. It should arrive within a few seconds.
7. Kill the app fully. Send a message from another account. The alert should arrive and tapping it should open that exact room.

## What the code already does

- Registers the token on sign in, on app foreground, on token refresh and from the Enable button.
- Creates the Android chat channel with high importance, sound and vibration.
- Suppresses the banner when that exact room is already open.
- Opens the exact room from a notification tap, including cold start.
- Respects per room mute. Mentions still alert in a muted room.
- Sends high priority payloads with badge count, category and channel.
- Deletes dead tokens when Expo reports DeviceNotRegistered.
- Send test alert tests the real server to Expo path without showing any token.
