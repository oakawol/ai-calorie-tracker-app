#!/usr/bin/env bash
# Run on the Ubuntu OCI host, as root. Inputs are files, never shell-sourced.
set -euo pipefail
umask 077
[[ $EUID -eq 0 ]] || { echo 'Run with sudo'; exit 1; }
HERE=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd -- "$HERE/../.." && pwd)
CONFIG=$(realpath "${1:?Usage: sudo bash server/oci/deploy.sh /secure/deployment.env}")
INSTALL=/opt/reshape-supabase
PIN=6cf74b7e208c3682e80d6fc0046357675a48177d
. /etc/os-release
[[ $ID == ubuntu ]] || { echo 'Ubuntu is required'; exit 1; }
[[ -f $ROOT/supabase/indian_foods_seed.sql ]] || { echo 'Missing Indian food seed'; exit 1; }
python3 -c 'import sys; from pathlib import Path; sys.path.insert(0,sys.argv[1]); from configure import validate_config_file; validate_config_file(Path(sys.argv[2]))' "$HERE" "$CONFIG"
apt-get update
apt-get install -y ca-certificates curl gnupg git python3 ufw
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu %s stable\n' "$(dpkg --print-architecture)" "$VERSION_CODENAME" > /etc/apt/sources.list.d/docker.list
chmod 0644 /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
if [[ ! -d $INSTALL/.git ]]; then
  git clone --filter=blob:none --no-checkout https://github.com/supabase/supabase.git "$INSTALL"
  git -C "$INSTALL" checkout "$PIN"
fi
[[ $(git -C "$INSTALL" rev-parse HEAD) == "$PIN" ]] || { echo 'Unexpected upstream checkout; review upgrades separately'; exit 1; }
cd "$INSTALL/docker"
cp "$HERE/compose.reshape.yml" .
python3 "$HERE/configure.py" "$CONFIG" "$PWD"
# Compose !override requires Compose >=2.24.4; fail before starting on older versions.
docker compose config --format json > /run/reshape-compose.json
python3 - <<'PY'
import json
with open('/run/reshape-compose.json') as f: config=json.load(f)
for name, service in config['services'].items():
    for port in service.get('ports', []):
        if port.get('host_ip') != '127.0.0.1':
            raise SystemExit('Refusing non-loopback published port: '+name)
PY
rm /run/reshape-compose.json
install -d volumes/functions/scan-meal volumes/functions/scan-voice
cp "$ROOT/supabase/functions/scan-meal/index.ts" volumes/functions/scan-meal/index.ts
cp "$ROOT/supabase/functions/scan-voice/index.ts" volumes/functions/scan-voice/index.ts
docker compose pull
docker compose up -d --wait --wait-timeout 300
docker compose exec -T db psql -U postgres -d postgres -v ON_ERROR_STOP=1 < "$ROOT/supabase/schema.sql"
docker compose exec -T db psql -U postgres -d postgres -v ON_ERROR_STOP=1 < "$ROOT/supabase/indian_foods_seed.sql"
# Preserve configured SSH port; OCI Security Lists/NSGs must also admit 80/443.
SSH_PORT=$(python3 -c 'import sys; sys.path.insert(0,sys.argv[1]); from configure import read_env; p=int(read_env(sys.argv[2]).get("SSH_PORT",22)); assert 1<=p<=65535; print(p)' "$HERE" "$CONFIG")
ufw allow "$SSH_PORT/tcp"
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
# Caddy's official repository, with a dedicated signing key.
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
chmod 0644 /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
apt-get update
apt-get install -y caddy
caddy validate --config "$PWD/Caddyfile" --adapter caddyfile
install -m 0644 Caddyfile /etc/caddy/Caddyfile
systemctl enable --now caddy
systemctl reload caddy
python3 "$HERE/verify.py" "$PWD/.env"
echo 'Deployment verified. Copy /opt/reshape-supabase/docker/reshape-client.env to the app .env.'
