# OCI Ubuntu deployment

Run from an Ubuntu OCI host with at least 4 CPU cores, 8 GB RAM and adequate persistent disk. Check image architecture availability before choosing an ARM instance: `docker compose pull` fails before startup if any pinned image lacks support. This is a single-host deployment; snapshot/back up the database and storage volumes before upgrades. The app needs HTTPS and a DNS hostname pointing at the instance. No live server has been deployed or verified by these files alone.

The scripts pin upstream Supabase to `6cf74b7e208c3682e80d6fc0046357675a48177d` (retrieved December 13, 2026). Upstream now defaults to Envoy. We explicitly layer its Kong override and our own restrictive override. Reference files are copies of this commit, retained for review and offline generator tests, not executed. Review upstream changes and backups before changing the pin. Compose 2.24.4+ is necessary for `!override`.

1. In OCI Console, open the instance's VNIC/subnet. Inspect both NSGs and subnet Security Lists. Add stateful ingress TCP destination port 80 and 443 from `0.0.0.0/0` (and `::/0` only if IPv6 is configured). Preserve SSH ingress restricted to your administration IP. Do not open 5432, 6543, 8000, 8443 or Studio. Keep the existing egress rules needed for package downloads, image pulls, OAuth and Gemini. On custom Ubuntu images check OCI's existing iptables rules too; UFW cannot override an earlier OCI reject rule.
2. Configure an OAuth Web application in Google Cloud. Add `https://YOUR_DOMAIN/auth/v1/callback` as an authorized redirect URI. Supply its client ID and secret. The mobile redirect allowlist is `reshape://auth/callback`; use a development/production build with the configured scheme rather than an Expo Go redirect. Email signup is disabled unless SMTP_HOST is supplied; configure a working SMTP account for confirmation/recovery mail.
3. Upload this repository to the host, including `supabase/schema.sql`, `supabase/indian_foods_seed.sql` and both `supabase/functions/scan-meal/index.ts` and `supabase/functions/scan-voice/index.ts`. Keep credentials outside the repository:

   ```bash
   sudo install -d -m 700 /root/reshape-config
   sudo cp server/oci/deployment.env.example /root/reshape-config/deployment.env
   sudo chmod 600 /root/reshape-config/deployment.env
   sudo nano /root/reshape-config/deployment.env
   sudo bash server/oci/deploy.sh /root/reshape-config/deployment.env
   ```

The deployment installs Docker Engine and Compose v2 from Docker's official Ubuntu repository, clones the pinned Supabase tree to `/opt/reshape-supabase`, generates unique passwords/encryption keys and HS256 anon/service JWTs, configures GoTrue Google OAuth, starts services, applies both SQL files with `ON_ERROR_STOP`, installs Caddy and obtains a Let's Encrypt certificate. It enables UFW after preserving SSH_PORT (set the actual SSH port). Run on a dedicated host: existing firewall/proxy installations require review before using this installer.

All published Docker ports are validated to bind to loopback; the DB pooler publishes none. Docker can bypass UFW, so the Compose binding check is essential. Caddy exposes only the required API routes and specifically the scan-meal and scan-voice functions; Studio, analytics, pg-meta, GraphQL and other function endpoints are inaccessible through the proxy. Access administrative tools only through SSH tunneling. Never expose Docker's socket or the service-role key. Secrets remain in root-only `.env`; repeat configuration preserves existing passwords/JWTs. Do not delete `.env` against an existing data volume, because changing the PostgreSQL password in configuration does not rotate stored database passwords. The JWTs expire after five years; plan controlled rotation before then.

The Gemini function is copied into the self-hosted Edge Runtime's mounted function directory. Gateway JWT verification is disabled because the function explicitly authenticates every POST using `auth.getUser()`; CORS preflights remain available. GEMINI_API_KEY exists only in server environment. The existing upstream main worker dispatches the function.

4. Copy `/opt/reshape-supabase/docker/reshape-client.env` into the app's root `.env` and restart Expo. This file contains only the public URL and anon key. Never copy the full server `.env` to the app.

5. Verify again after DNS/ingress propagation:

   ```bash
   sudo python3 server/oci/verify.py /opt/reshape-supabase/docker/.env
   cd /opt/reshape-supabase/docker
   sudo docker compose ps
   ```

The verifier checks TLS, `/auth/v1/health`, `/rest/v1/`, public catalogue count, and denial of management endpoints. Validate real Google sign-in and an authenticated meal-photo scan from the device separately. Before upgrades, take a database backup (`docker compose exec -T db pg_dump -U postgres postgres`) and a separate storage-volume backup; encrypt backups outside this host and test restores. Never use `docker compose down -v` on production data.

Local tooling verification: `python server/oci/selftest.py`. Actual Docker startup, certificates, OCI network policy and live APIs require the target server and credentials.

Set optional `WEB_APP_URL=https://app.your-domain.com` to allow web OAuth redirects to `/auth/callback`. That origin must serve the Expo app. Without it only the mobile callback is allowlisted. The Gemini default is `gemini-3.5-flash-lite`. Config input must have mode 600 and is validated before package installation. Existing weak/unrecognized credentials abort instead of being silently replaced.

Some Oracle Ubuntu images have an INPUT REJECT before UFW chains. Inspect `sudo iptables -L INPUT --line-numbers -n`. If that REJECT precedes UFW, insert two specific allows (never flush the chain):

```bash
sudo iptables -C INPUT -p tcp --dport 80 -j ACCEPT || sudo iptables -I INPUT 1 -p tcp --dport 80 -j ACCEPT
sudo iptables -C INPUT -p tcp --dport 443 -j ACCEPT || sudo iptables -I INPUT 1 -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

Install netfilter-persistent if absent to persist those rules. Use equivalent ip6tables rules only with configured IPv6 DNS/routing. The installer does not flush Oracle's firewall or remove metadata protections.

Primary references: [Supabase Docker](https://supabase.com/docs/guides/self-hosting/docker), [self-hosted OAuth](https://supabase.com/docs/guides/self-hosting/self-hosted-oauth), [functions](https://supabase.com/docs/guides/self-hosting/functions), [Docker Ubuntu installation](https://docs.docker.com/engine/install/ubuntu/), [Caddy installation](https://caddyserver.com/docs/install#debian-ubuntu-raspbian), [OCI security rules](https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/securityrules.htm).


Phase 2 migrations are included in the re-runnable schema: `water_logs` is owner-private; `coach_checkins` is read-only to authenticated clients and written through `apply_coach_checkin`. This RPC serializes on the profile row, applies each Sunday week only once, validates a maximum 150 kcal change and sex-specific calorie floors, and returns the stored check-in on retries. Hydration and check-ins are included in anonymous isolation verification. Voice requests support English/Hinglish text or bounded audio, require a valid signed-in user, and use the same server-only Gemini credentials as photo scanning. No audio is stored by the function.
