"""Validate merged deployment configuration without a Docker daemon."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from configure import configure

source = Path(__file__).parent.resolve()
with tempfile.TemporaryDirectory() as temp:
    folder = Path(temp)
    for original, target in [('upstream-env.reference','.env.example'),('upstream-compose.reference.yml','docker-compose.yml'),('upstream-kong.reference.yml','docker-compose.kong.yml'),('compose.reshape.yml','compose.reshape.yml')]:
        shutil.copyfile(source/original, folder/target)
    configure(dict(DOMAIN='nutrition.test.org',ACME_EMAIL='admin@test.org',GOOGLE_CLIENT_ID='client',GOOGLE_CLIENT_SECRET='secret',GEMINI_API_KEY='test'), folder)
    command = [sys.argv[1], '--env-file', str(folder/'.env'), '-f',str(folder/'docker-compose.yml'),'-f',str(folder/'docker-compose.kong.yml'),'-f',str(folder/'compose.reshape.yml'),'config','--format','json']
    result = subprocess.run(command, capture_output=True, text=True)
    if result.returncode:
        print(result.stderr)
        raise SystemExit(result.returncode)
    config = json.loads(result.stdout)
    for name, service in config['services'].items():
        for port in service.get('ports',[]):
            assert port.get('host_ip') == '127.0.0.1', 'Non-loopback port: '+name
    assert config['services']['api-gw']['image'] == 'kong/kong:3.9.5'
    assert not config['services']['supavisor'].get('ports')
    assert str(config['services']['auth']['environment']['GOTRUE_EXTERNAL_GOOGLE_ENABLED']).lower() == 'true'
    print('Compose merge passed: Kong selected, all ports loopback, pooler unpublished, Google enabled.')
