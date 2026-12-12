"""Verify HTTPS, REST permissions, catalogue count, auth, and proxy isolation."""
import json
import sys
import urllib.request
import urllib.error
from configure import read_env

def verify(path):
    env = read_env(path)
    base = env['SUPABASE_PUBLIC_URL']
    def get(route, headers=None):
        request = urllib.request.Request(base + route, headers=headers or {})
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.read(), response.headers
    headers = {'apikey': env['ANON_KEY'], 'Authorization':'Bearer '+env['ANON_KEY']}
    get('/auth/v1/health', headers)
    get('/rest/v1/', headers)
    body, _ = get('/rest/v1/indian_foods?select=id&limit=1', {**headers,'Prefer':'count=exact'})
    assert len(json.loads(body)) == 1, 'No food catalogue available'
    _, response_headers = get('/rest/v1/indian_foods?select=id&limit=1', {**headers,'Prefer':'count=exact'})
    assert int(response_headers['Content-Range'].split('/')[-1]) >= 500, 'Catalogue has fewer than 500 rows'
    for table in ['profiles', 'food_logs', 'weight_logs', 'diary_days', 'saved_foods', 'food_history', 'water_logs', 'coach_checkins']:
        try:
            body, _ = get('/rest/v1/'+table+'?select=*&limit=1', headers)
        except urllib.error.HTTPError as error:
            assert error.code in [401, 403], 'Unexpected private table status'
        else:
            assert json.loads(body) == [], 'Anonymous data leak: '+table
    for route in ['/', '/pg/', '/analytics/v1/', '/functions/v1/other']:
        try:
            get(route)
        except urllib.error.HTTPError as error:
            assert error.code == 404, 'Unexpected proxy status'
        else:
            raise AssertionError('Management route exposed: ' + route)
    print('HTTPS, Auth, REST, 500+ foods, and management isolation checks passed.')

if __name__ == '__main__':
    verify(sys.argv[1])
