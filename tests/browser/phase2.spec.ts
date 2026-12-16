import { expect, test, type Page } from '@playwright/test';
import { seedCompletedDemo } from './fixtures';
import { shiftDate } from '../../shared/dates';
import { calculateMacrosForCalories } from '../../shared/nutrition';
import type { Profile } from '../../shared/types';

test.setTimeout(120000);
function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  return errors;
}
async function expectFitsViewport(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
}
test('water portions follow the selected day, persist and undo without changing food', async ({ page }) => {
  const errors = trackErrors(page); await seedCompletedDemo(page); await page.goto('/');
  await expect(page.getByText('0 / 2,000 ml daily guide', { exact: true })).toBeVisible();
  const foodBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('@reshape/guest/v1')!).logs);
  await page.getByRole('button', { name: '+250 ml', exact: true }).click();
  await expect(page.getByText('250 / 2,000 ml daily guide', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '+500 ml', exact: true }).click();
  await expect(page.getByText('750 / 2,000 ml daily guide', { exact: true })).toBeVisible();
  await page.reload(); await expect(page.getByText('750 / 2,000 ml daily guide', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Undo last water', exact: true }).click();
  await expect(page.getByText('250 / 2,000 ml daily guide', { exact: true })).toBeVisible();
  await page.getByLabel('Previous day', { exact: true }).click();
  await expect(page.getByText('0 / 2,000 ml daily guide', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '+500 ml', exact: true }).click();
  await expect(page.getByText('500 / 2,000 ml daily guide', { exact: true })).toBeVisible();
  await page.getByLabel('Next day', { exact: true }).click();
  await expect(page.getByText('250 / 2,000 ml daily guide', { exact: true })).toBeVisible();
  await page.reload();
  const data = await page.evaluate(() => JSON.parse(localStorage.getItem('@reshape/guest/v1')!));
  expect(data.waterLogs).toHaveLength(2); expect(data.logs).toEqual(foodBefore);
  await expectFitsViewport(page); expect(errors).toEqual([]);
});

test('Sunday coaching applies once and acknowledges a persistent weekly update', async ({ page }) => {
  const errors = trackErrors(page);
  await page.clock.setFixedTime(new Date('2026-12-13T12:00:00Z'));
  const profile: Profile = { displayName: 'QA', age: 30, height: 180, weight: 80, targetWeight: 75, sex: 'male', activity: 1.45, goal: 'lose', weeklyRateKg: .5, onboardingCompleted: true };
  const goals = calculateMacrosForCalories(profile, 2700);
  const completedDays = Array.from({ length: 7 }, (_, i) => shiftDate('2026-12-13', i - 7));
  const data = { profile, goals, completedDays, savedFoods: [], foodHistory: [], waterLogs: [], coachCheckins: [],
    weights: Array.from({ length: 15 }, (_, i) => ({ id: 'coach-weight-' + i, date: shiftDate('2026-12-13', i - 14), weight: 80 })),
    logs: completedDays.map((date, i) => ({ id: 'coach-food-' + i, date, meal: 'lunch', name: 'Complete daily intake', serving: '1 day', source: 'manual', macros: goals, createdAt: date + 'T12:00:00Z' })) };
  await page.addInitScript(value => { if (!localStorage.getItem('@reshape/guest/v1')) localStorage.setItem('@reshape/guest/v1', JSON.stringify(value)); }, data);
  await page.goto('/'); await expect(page.getByText('Your targets have been updated', { exact: true })).toBeVisible();
  await expect(page.getByText('2550 kcal/day', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Got it', exact: true }).click();
  await page.reload(); await expect(page.getByRole('button', { name: 'Review weekly check-in', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Got it', exact: true })).toHaveCount(0);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('@reshape/guest/v1')!));
  expect(saved.goals.calories).toBe(2550); expect(saved.coachCheckins).toHaveLength(1);
  expect(saved.coachCheckins[0]).toMatchObject({ weekStart: '2026-12-13', adjustment: -150, status: 'adjusted' });
  await page.getByRole('button', { name: 'Review weekly check-in', exact: true }).click();
  await expect(page.getByText('Your targets have been updated', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Got it', exact: true }).click();
  await expectFitsViewport(page); expect(errors).toEqual([]);
});

test('Hinglish voice text requires a reviewed preview and explicit diary confirmation', async ({ page }) => {
  const errors = trackErrors(page); await seedCompletedDemo(page);
  const requests: unknown[] = [];
  await page.route('https://generativelanguage.googleapis.com/**', async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ json: { candidates: [{ content: { parts: [{ text: JSON.stringify({ food_name: 'QA Roti aur dal', serving_description: '2 roti, 1 katori dal', estimated_calories: 420, protein_g: 16, carbs_g: 65, fat_g: 11, fiber_g: 8, sugar_g: 2, confidence: 'medium', ingredients: [{ name: 'Roti', quantity: '2 roti', source: 'Typical recipe estimate', estimated_calories: 210, protein_g: 6, carbs_g: 36, fat_g: 2, fiber_g: 4, sugar_g: 1 }, { name: 'Dal', quantity: '1 katori', source: 'Typical recipe estimate', estimated_calories: 210, protein_g: 10, carbs_g: 29, fat_g: 9, fiber_g: 4, sugar_g: 1 }] }) }] } }] } });
  });
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Use my Gemini key', exact: true }).click();
  await page.getByLabel('Gemini API key', { exact: true }).fill('AIza' + 'A'.repeat(35));
  await page.getByRole('button', { name: 'Save scanner settings', exact: true }).click();
  await expect(page.getByText('Scanner settings saved.', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Log / Scan', exact: true }).click();
  await page.getByRole('tab', { name: 'Voice', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Check typed meal', exact: true })).toBeDisabled();
  await page.getByLabel('Meal description', { exact: true }).fill('2 roti aur ek katori dal');
  await page.getByRole('button', { name: 'Check typed meal', exact: true }).click();
  await expect(page.getByText('What AI heard', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Use this  →', exact: true }).click();
  await expect(page.getByText('Check ingredients', { exact: true })).toBeVisible();
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('@reshape/guest/v1')!).logs);
  expect(before.some((log: { name: string }) => log.name === 'QA Roti aur dal')).toBe(false);
  await page.getByRole('button', { name: 'Edit words', exact: true }).click();
  await page.getByRole('button', { name: 'Use this  →', exact: true }).click();
  await page.getByRole('button', { name: /Add to/, exact: false }).click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('@reshape/guest/v1')!));
  expect(saved.logs.filter((log: { name: string }) => log.name === 'QA Roti aur dal')).toHaveLength(1);
  expect(saved.logs.find((log: { name: string }) => log.name === 'QA Roti aur dal').macros).toEqual({ calories: 420, protein: 16, carbs: 65, fat: 11 });
  expect(requests).toHaveLength(2); await expectFitsViewport(page); expect(errors).toEqual([]);
});
