"""Generate deployment secrets once; never echo secrets or source shell input."""
import argparse
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import time
from urllib.parse import urlsplit

SECRET_LENGTHS = {'POSTGRES_PASSWORD':32,'JWT_SECRET':48,'DASHBOARD_PASSWORD':32,'SECRET_KEY_BASE':48,'VAULT_ENC_KEY':16,'PG_META_CRYPTO_KEY':32,'LOGFLARE_PUBLIC_ACCESS_TOKEN':32,'LOGFLARE_PRIVATE_ACCESS_TOKEN':32,'S3_PROTOCOL_ACCESS_KEY_ID':16,'S3_PROTOCOL_ACCESS_KEY_SECRET':32,'MINIO_ROOT_PASSWORD':32,'REALTIME_DB_ENC_KEY':8}

def validate_config(config):
    domain = config.get('DOMAIN', '')
    if not re.fullmatch(r'(?=.{4,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}', domain) or domain.endswith('.example.com') or 'your-domain' in domain:
        raise ValueError('Set a real DNS DOMAIN')
    for key in ['ACME_EMAIL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GEMINI_API_KEY']:
        if not config.get(key):
            raise ValueError('Missing ' + key)
    if not re.fullmatch(r'[^\s@]+@[^\s@]+', config['ACME_EMAIL']):
        raise ValueError('Invalid ACME_EMAIL')
    if any(any(c in value for c in ['\n', '\r', "'"]) for value in config.values()):
        raise ValueError('Single quotes/newlines are not supported in configuration values')
    port = int(config.get('SSH_PORT', '22'))
    if not 1 <= port <= 65535:
        raise ValueError('Invalid SSH_PORT')
    web = config.get('WEB_APP_URL', '').rstrip('/')
    if web:
        parsed = urlsplit(web)
        if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment or any(c.isspace() for c in web):
            raise ValueError('WEB_APP_URL must be an HTTPS origin without path or credentials')

def validate_config_file(path):
    if os.name == 'posix' and (path.stat().st_mode & 0o077):
        raise ValueError('Credential config must have mode 600 (chmod 600)')
    validate_config(read_env(path))

PIN = '6cf74b7e208c3682e80d6fc0046357675a48177d'

def read_env(path):
    result = {}
    for line in Path(path).read_text().splitlines():
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        key, value = line.split('=', 1)
        if not re.fullmatch(r'[A-Z][A-Z0-9_]*', key):
            raise ValueError('Invalid configuration key')
        result[key] = value.strip().strip("\"'")
    return result

def jwt(secret, role):
    def enc(value):
        return base64.urlsafe_b64encode(json.dumps(value, separators=(',', ':')).encode()).decode().rstrip('=')
    now = int(time.time())
    content = enc({'alg': 'HS256', 'typ': 'JWT'}) + '.' + enc({'role': role, 'iss': 'supabase', 'iat': now, 'exp': now + 5 * 365 * 86400})
    return content + '.' + base64.urlsafe_b64encode(hmac.new(secret.encode(), content.encode(), hashlib.sha256).digest()).decode().rstrip('=')

def configure(config, directory):
    validate_config(config)
    domain = config.get('DOMAIN', '')
    if not re.fullmatch(r'(?=.{4,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}', domain) or domain.endswith('.example.com') or 'your-domain' in domain:
        raise ValueError('Set a real DNS DOMAIN')
    for key in ['ACME_EMAIL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GEMINI_API_KEY']:
        if not config.get(key):
            raise ValueError('Missing ' + key)
    if not re.fullmatch(r'[^\s@]+@[^\s@]+', config['ACME_EMAIL']):
        raise ValueError('Invalid ACME_EMAIL')
    target = directory / '.env'
    values = read_env(target if target.exists() else directory / '.env.example')
    if not target.exists():
        for key, length in SECRET_LENGTHS.items():
            values[key] = secrets.token_hex(length)
        values['ANON_KEY'] = jwt(values['JWT_SECRET'], 'anon')
        values['SERVICE_ROLE_KEY'] = jwt(values['JWT_SECRET'], 'service_role')
    else:
        # Accept only the generator's strong format. Never adopt demo defaults or silently rotate a live DB.
        for key, length in SECRET_LENGTHS.items():
            if not re.fullmatch(r'[0-9a-f]{'+str(length*2)+'}', values.get(key, '')):
                raise ValueError('Existing installation has unrecognized or weak '+key+'; review migration manually')
        for key in ['ANON_KEY', 'SERVICE_ROLE_KEY']:
            parts = values.get(key, '').split('.')
            if len(parts) != 3:
                raise ValueError('Invalid existing '+key)
            signature = base64.urlsafe_b64encode(hmac.new(values['JWT_SECRET'].encode(), (parts[0]+'.'+parts[1]).encode(), hashlib.sha256).digest()).decode().rstrip('=')
            if not hmac.compare_digest(signature, parts[2]):
                raise ValueError('Existing JWT signature mismatch')
    values.update({k:v for k,v in config.items() if k.startswith('SMTP_') or k in ['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GEMINI_API_KEY','GEMINI_MODEL']})
    url = 'https://' + domain
    web = config.get('WEB_APP_URL', '').rstrip('/')
    values.update(SUPABASE_PUBLIC_URL=url, API_EXTERNAL_URL=url+'/auth/v1', SITE_URL='reshape://auth/callback', ADDITIONAL_REDIRECT_URLS='reshape://auth/callback', GOOGLE_ENABLED='true', GOTRUE_EXTERNAL_GOOGLE_ENABLED='true', FUNCTIONS_VERIFY_JWT='false', ENABLE_PHONE_SIGNUP='false', ENABLE_EMAIL_AUTOCONFIRM='false', ENABLE_EMAIL_SIGNUP=str(bool(config.get('SMTP_HOST'))).lower(), POOLER_TENANT_ID='reshape', COMPOSE_FILE='docker-compose.yml:docker-compose.kong.yml:compose.reshape.yml', OPENAI_API_KEY='')
    if web:
        values.update(SITE_URL=web, ADDITIONAL_REDIRECT_URLS='reshape://auth/callback,'+web+'/auth/callback')
    values.setdefault('GEMINI_MODEL', 'gemini-3.5-flash-lite')
    # Single quoted Compose values disable variable interpolation, including $ in SMTP credentials.
    if any('\n' in str(v) or "'" in str(v) or '\r' in str(v) for v in values.values()):
        raise ValueError('Single quotes/newlines are not supported in configuration values')
    os.umask(0o077)
    target.write_text(''.join(k+"='"+str(v)+"'\n" for k,v in values.items()))
    target.chmod(0o600)
    caddy = '{\n email '+config['ACME_EMAIL']+'\n}\n'+domain+' {\n @api path /auth/v1/* /rest/v1/* /storage/v1/* /functions/v1/scan-meal /functions/v1/scan-voice /realtime/v1/*\n handle @api {\n  reverse_proxy 127.0.0.1:8000\n }\n handle {\n  respond 404\n }\n}\n'
    (directory / 'Caddyfile').write_text(caddy)
    (directory / 'reshape-client.env').write_text('EXPO_PUBLIC_SUPABASE_URL='+url+'\nEXPO_PUBLIC_SUPABASE_ANON_KEY='+values['ANON_KEY']+'\n')
    print('Configuration written; credentials retained on repeat runs. Client values: reshape-client.env')

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('config', type=Path)
    parser.add_argument('docker_directory', type=Path)
    args = parser.parse_args()
    validate_config_file(args.config)
    configure(read_env(args.config), args.docker_directory)
