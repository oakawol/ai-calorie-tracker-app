# Oakawol Calorie Tracker API

Node service with SQLite storage for email OTP sign in, diary sync and private meal photos.

Environment: PORT, DB_PATH, AUTH_SECRET, EMAIL_FROM, and either RESEND_API_KEY or SMTP_HOST with SMTP_PORT, SMTP_USER, SMTP_PASS.

Codes are HMAC hashed, expire in 10 minutes, allow 5 attempts, and requests are rate limited by email and IP. Session tokens are stored hashed. Diary data is stored per account and can be deleted with DELETE /account.

Meal photos are compressed in the app to JPEG at most 1280 pixels on the longest side. The server accepts JPEG only, at most 1 MB and 1600 pixels on either side, rejects EXIF and comment metadata, and allows each account at most 2000 photos and 250 MB. Files live under PHOTO_DIR in a per account directory with private permissions. Photo list, download and delete routes require the account session and only return that account photos. Diary sync rejects inline base64 photos so diary records store photo IDs only.

DELETE /account removes the account, diary, sessions, pending code, photo records and photo files. Daily backups keep the database and photos for 14 days, so deleted material can remain in an older private backup until that backup expires. Backups do not include the environment file or email provider key.
