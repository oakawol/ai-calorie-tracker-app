# Oakawol Calorie Tracker API

Node service with SQLite storage for email OTP sign in and diary sync.

Environment: PORT, DB_PATH, AUTH_SECRET, EMAIL_FROM, and either RESEND_API_KEY or SMTP_HOST with SMTP_PORT, SMTP_USER, SMTP_PASS.

Codes are HMAC hashed, expire in 10 minutes, allow 5 attempts, and requests are rate limited by email and IP. Session tokens are stored hashed. Diary data is stored per account and can be deleted with DELETE /account.
