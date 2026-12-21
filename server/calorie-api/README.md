# Oakawol Calorie Tracker API

Node service with SQLite storage for email OTP sign in, diary sync and private meal photos.

Environment: PORT, DB_PATH, AUTH_SECRET, EMAIL_FROM, and either RESEND_API_KEY or SMTP_HOST with SMTP_PORT, SMTP_USER, SMTP_PASS.

Codes are HMAC hashed, expire in 10 minutes, allow 5 attempts, and requests are rate limited by email and IP. Session tokens are stored hashed. Diary data is stored per account and can be deleted with DELETE /account.

Meal photos are compressed in the app to JPEG at most 1280 pixels on the longest side. The server accepts JPEG only. It cleans EXIF and comment metadata itself and stores each photo at most 1 MB and 1600 pixels on either side. Each account can store at most 2000 photos and 250 MB. Files live under PHOTO_DIR in a per account directory with private permissions. Photo list, download and delete routes require the account session and only return that account photos. Diary sync rejects inline base64 photos so diary records store photo IDs only.

DELETE /account removes the account, diary, sessions, pending code, photo records and photo files. Daily backups keep the database and photos for 14 days, so deleted material can remain in an older private backup until that backup expires. Backups do not include the environment file or email provider key.

## Server scanner

Every scanner photo (identity, meal, packet front, back label and barcode label) is transcoded server side before the first model attempt to one copy with longest side at most 768, WebP, quality 82, and that same copy is reused by Luna and every fallback. If the copy cannot be made the scan stops with a clear error and the original large photo is not sent to a model. The saved diary photo is not shrunk by this. POST /scanner/photo runs GPT-6 Luna through Pollinations first for photo reading when POLLINATIONS_API_KEY is set, then Qwen3.7 Flash through Vercel AI Gateway, then Gemini 3.5 Flash Lite, then Command A Vision on error, low confidence, an unusable answer, or a packaged result that exact search cannot validate. GPT-6 Luna requests use reasoning effort medium. Qwen3.7 fallback requests use reasoning effort none. Both allow at least 2000 output tokens. Typed food logging uses GPT-6 Luna first, then Qwen3.7, then Gemini text. Food voice logging streams through the private socket to Gemini Transcribe Live 1. Recorded fallback uses Gemini Transcribe 1 with the same audio. GPT-6 Luna parses each ingredient first. Branded packaged or restaurant transcript items go to Exa exact search with GPT-6 Luna extraction and a Web matched badge. Home meals use GPT-6 Luna estimate with no Exa search. Qwen3.7 extraction and parsing are next, then Gemini text fallback. AI Coach does not use GPT-6 Luna. If Exa cannot validate an exact item, nutrition stays unconfirmed and unknown fields are not invented. Generated food images use Cloudflare FLUX.2 klein 4B with shared cache reuse for the same food and quantity and style. Raw voice stays in memory and is never stored. Both require the Oakawol email session token. Keys are read only from server environment variables. Never commit them and never put them in an EXPO_PUBLIC_ variable. Packaged front photos keep exact printed brand, product, variant, price and claims. Exact packet candidates are cached for 30 days. When EXA_API_KEY is set in the secure server environment, the server uses Exa Lite search first across major Indian retailers and Open Food Facts. GPT-6 Luna extracts the exact candidate from Exa results first when configured, Qwen3.7 Flash is next, with Gemini extraction as final fallback. Open Food Facts is next and last. There is no Google Programmable route and no Google grounded search in the chain, even when old Google keys are set. Health reports the packet chain as Luna, Exa when configured, then Open Food Facts. Command A Vision is the final vision fallback when COHERE_API_KEY is set in the secure server environment. The connector key is never copied to the server. Exact identity and price must agree. Ambiguous weights, conflicting sources and low confidence stay unknown with needs_pack_weight so the app asks for the back label. Packet scans send front and back label together. Printed back label values always win. Search only fills missing values. Unknown nutrients stay unknown.

Limits: request body at most 8 MB, decoded photo or audio at most 6 MB, photo JPEG PNG or WebP, voice text at most 2000 characters or one supported audio recording, hint at most 300 characters. Packet scans accept exactly two photos within the same body limit. Rate limits default to 40 scans per account per hour, 200 per account per day and 80 per IP per hour. Override with SCANNER_USER_HOURLY_LIMIT, SCANNER_USER_DAILY_LIMIT and SCANNER_IP_HOURLY_LIMIT. GET /health reports scannerConfigured and scannerModel without exposing the key.

## Self hosted Expo Updates

The app checks https://oakawol.online/calorie-api/updates/manifest with runtimeVersion 1.0.0 and channel production. This service implements Expo Updates protocol version 1. It returns a multipart/mixed manifest part plus extensions part when the client accepts multipart, an application/expo+json manifest otherwise, and 204 when no update is published for that platform runtime and channel or when the phone already runs the published update. Assets are served immutable from /updates/assets/<updateId>/<file>.

Published files live under UPDATES_DIR, default ./data/updates relative to the service working directory, so /home/ubuntu/apps/calorie-api/data/updates on Oracle:

    production/1.0.0/ios/manifest.json
    production/1.0.0/android/manifest.json
    assets/<updateId>/<md5>.<ext>

Publish from a dev machine with npm run ota:publish -- --message "what changed". The script exports iOS and Android bundles, hashes every asset with md5 keys and base64url SHA-256 hashes, writes manifests into .ota-publish and prints rsync commands. Assets upload before manifests. Old assets are never deleted. A native rebuild and reinstall is required once so the installed binary contains expo-updates with this URL and runtime. After that, JavaScript and asset changes ship over the air. Native changes need a new binary and a new runtimeVersion.

There is no manifest code signing yet. Transport is HTTPS and asset hashes are verified by the client, but anyone who can write to UPDATES_DIR can publish an update. Protect the Oracle account and consider Expo code signing before wider distribution.

## AI Chat

POST /chat runs Gemini 3.5 Flash Lite first for AI Coach text. Cloudflare Workers AI Gemma 4 26B is the fallback on error or an empty reply. Signed in Oakawol accounts only. GET and DELETE /chat/history manage that account chat history. The app sends a compact context summary with profile, goal, targets, today food, protein, fiber, water, weight, steps, sleep, recovery, streak and recent days. Raw diary rows and photos are not sent. Provider keys are read only from the server environment. Never commit them and never put them in an EXPO_PUBLIC_ variable. Each Gemma fallback request sends a hashed x-session-affinity value for prefix cache reuse. Chat content is stored per account for history and is never written to server logs. DELETE /account removes chat history too.

The Workers AI free allowance is 10000 Neurons per day shared with Indore Life. The Gemma fallback has an estimated daily guard of 3000 Neurons in total and 700 per user, plus 6 messages per minute and 40 per hour per user. Override with CHAT_DAILY_NEURON_BUDGET, CHAT_USER_DAILY_NEURON_BUDGET, CHAT_USER_MINUTE_LIMIT and CHAT_USER_HOURLY_LIMIT. GET /health reports chatConfigured and chatModel without exposing credentials.

## Room music party

Room members search songs via the server's JioSaavn proxy (`SAAVN_API_BASE_URL`) and play audio natively via `expo-audio`. The server stores the queue and playback state with server timestamps and broadcasts changes over the existing room socket. Late joiners read the state endpoint and catch up to the shared position.

A member can request that everyone listens together. Others get an in-room card with Accept and Decline plus a push notification when they have a registered push token. Nobody autoplays before accepting. The host sees accepted, declined, and waiting lists and controls play, pause, seek, and next.

## iPhone companion alerts

Shared signing certificates cannot provide an APNs key. The free companion route uses a private self hosted ntfy server and the official ntfy iPhone app. The public base URL is https://calorie.oakawol.online. The Calorie API talks to ntfy only on the loopback internal URL. Public Caddy routing allows only health and version plus authenticated read access to private Oakawol topics. Admin routes stay off the public route.

Each signed in account gets one random private topic and one ntfy user with read only access to that exact topic. Topic username and password are encrypted in the Calorie database with a key derived from the server secret. Setup details return only to the signed in account over HTTPS with no store caching. A separate publisher account has write only access to the Oakawol topic pattern. The admin token and publisher token live only in the server environment.

Chat alerts respect muted rooms and mention override. A foreground open room suppresses the companion alert. Native iOS push or an Expo iOS token suppresses the companion route to avoid duplicates. Android keeps the direct FCM route and never uses ntfy. Notification tap uses the `oakawol` scheme (`oakawol:///chat`) and opens the exact room.

Required server environment values are NTFY_PUBLIC_BASE_URL and NTFY_INTERNAL_BASE_URL and NTFY_ADMIN_TOKEN and NTFY_PUBLISHER_TOKEN. NTFY_CREDENTIAL_SECRET is optional because AUTH_SECRET is used when it is absent. Never commit token values or private topic credentials.

## Firebase private key upload

The FCM service account private JSON is installed only through the one time
secure page at /secure/fcm-key with a server generated token. The token file
holds only a hash with a short expiry and an attempt limit. The upload is
size limited and validated for the oakawol-calorie-tracker project before it
is saved outside git with owner only permissions. The installer sets
FCM_SERVICE_ACCOUNT_FILE and FCM_PROJECT_ID in the server env file and the
service restarts so health reports androidDirect true. Never ask for the
private key in chat and never commit it.


## Chat video storage

Photos and thumbnails and database rows stay on the private server. Final chat videos use a private Cloudflare R2 bucket when the server values below are installed. Without those values videos stay on the private server and chat keeps working.

Required server values are R2_ACCOUNT_ID and R2_BUCKET and R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY. R2_ACCOUNT_ID may use the existing CLOUDFLARE_ACCOUNT_ID value. Create one private bucket. Create one R2 API token with Object Read and Write access for that bucket only. Install every value only through secure server entry. Never send a value in chat. Never commit a value. Never put a value in an app variable.

Chat videos up to 500 MB upload in raw 8 MB parts through a scoped capability for each part. The phone keeps a durable queue and resumes without asking after network loss or app restart. Android uses a foreground service. iPhone uses background URLSession. The server makes a fast preview copy at most 720p and 30 fps with preset veryfast and CRF 23. The original file is kept untouched beside the preview. The video is ready from the local preview at once and the cloud store runs behind it. It copies AAC audio when the audio already fits. It uploads the final MP4 to R2 and verifies size and SHA256 metadata before marking the object as cloud stored. The local copy stays for one hour after a new upload. Migrated old videos keep the local copy for 24 hours. Playback asks the private server first. The server checks room membership and returns a signed R2 link for ten minutes. Range requests go direct to R2. Save to Gallery uses the same signed link. The last ten videos on the phone still play offline.

Storage alerts start at 7 GB and 8.5 GB. New R2 uploads stop at 9.5 GB so storage stays inside the 10 GB free allowance. Videos after that point stay on the private server. Health reports aggregate video storage only. It never reports a key or a signed link or a user.

## Chat voice note noise reduction

Recorded chat voice notes are cleaned on this server only. AI Coach voice and food voice recording and audio files sent as attachments are never cleaned. DeepFilterNet with post filter is the quality winner from the benchmark. Install the official aarch64 deep-filter binary at server/calorie-api/bin/deep-filter or set VOICE_NOISE_DEEPFILTER_BIN to use it. Without that binary the bundled RNNoise standard model runs through ffmpeg arnndn. FFT denoise is the last engine fallback. When every engine fails the original voice note is delivered untouched. Temporary decoded and cleaned files are deleted after the preview encode. The original recording stays stored and downloadable. Set VOICE_NOISE_REDUCTION to off to disable cleaning. Health reports the active engine without any path or key.
