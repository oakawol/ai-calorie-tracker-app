import assert from 'node:assert/strict';
import test from 'node:test';
import { loginCodeEmailHtml, weeklyReportEmailHtml } from './email-template.mjs';

test('weekly email uses warm yellow header with logo and stat cards', () => {
  const html = weeklyReportEmailHtml({
    name: 'Aviral <b>',
    range: { start: '2026-12-14', end: '2026-12-20' },
    report: { meals: 35, loggedDays: 7, average: { calories: 2710, protein: 157 } },
    unsubscribe: 'https://oakawol.online/calorie-api/reports/unsubscribe?u=1&t=abc',
  });
  assert.match(html, /#ffd98a/);
  assert.match(html, /#ffb347/);
  assert.match(html, /email-logo\.png/);
  assert.match(html, /Weekly Report/);
  assert.match(html, /meals logged/);
  assert.match(html, /avg kcal/);
  assert.match(html, /157 g/);
  assert.match(html, /Team Oakawol/);
  assert.match(html, /Turn off weekly report emails/);
  assert.doesNotMatch(html, /Aviral <b>/);
  assert.match(html, /Aviral &lt;b&gt;/);
});

test('login code email uses same warm style and shows the code', () => {
  const html = loginCodeEmailHtml('123456');
  assert.match(html, /#ffd98a/);
  assert.match(html, /email-logo\.png/);
  assert.match(html, /Sign In Code/);
  assert.match(html, /123456/);
  assert.match(html, /expires in 10 minutes/);
});
