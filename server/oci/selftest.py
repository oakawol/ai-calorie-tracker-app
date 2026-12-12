"""Local generator tests; no Docker or cloud access required."""
import base64
import hashlib
import hmac
import json
from pathlib import Path
import tempfile
from configure import configure, read_env

with tempfile.TemporaryDirectory() as temp:
    folder = Path(temp)
    (folder / '.env.example').write_text(Path(__file__).with_name('upstream-env.reference').read_text())
    config = dict(DOMAIN='nutrition.test.org', ACME_EMAIL='admin@test.org', GOOGLE_CLIENT_ID='client', GOOGLE_CLIENT_SECRET='secret', GEMINI_API_KEY='testkey', SMTP_HOST='smtp.test.org', SMTP_PASS='cash$money')
    config['WEB_APP_URL'] = 'https://app.test.org'
    configure(config, folder)
    first = read_env(folder / '.env')
    assert first['SITE_URL'] == 'https://app.test.org'
    assert first['ADDITIONAL_REDIRECT_URLS'].endswith(',https://app.test.org/auth/callback')
    assert len(first['REALTIME_DB_ENC_KEY']) == 16
    assert len(first['VAULT_ENC_KEY']) == 32
    assert first['SMTP_PASS'] == 'cash$money'
    for key, role in [('ANON_KEY','anon'), ('SERVICE_ROLE_KEY','service_role')]:
        header, payload, signature = first[key].split('.')
        assert json.loads(base64.urlsafe_b64decode(payload+'=='))['role'] == role
        expected = base64.urlsafe_b64encode(hmac.new(first['JWT_SECRET'].encode(), (header+'.'+payload).encode(), hashlib.sha256).digest()).decode().rstrip('=')
        assert signature == expected
    configure(config, folder)
    assert read_env(folder / '.env')['JWT_SECRET'] == first['JWT_SECRET']
    assert 'respond 404' in (folder / 'Caddyfile').read_text()
    try:
        configure({**config, 'DOMAIN':'$(bad)'}, folder)
    except ValueError:
        pass
    else:
        raise AssertionError('Invalid domain accepted')
    try:
        configure({**config, 'WEB_APP_URL':'https://app.test.org/evil'}, folder)
    except ValueError:
        pass
    else:
        raise AssertionError('Invalid web origin accepted')
    (folder / '.env').write_text((folder / '.env').read_text().replace(first['JWT_SECRET'], 'weak'))
    try:
        configure(config, folder)
    except ValueError:
        pass
    else:
        raise AssertionError('Weak existing secret accepted')
print('Generator checks passed: JWT signatures, encryption lengths, stable secrets, web redirects, literal $, weak secret rejection.')
