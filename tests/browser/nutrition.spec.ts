import {seedCompletedDemo} from './fixtures';
import { test, expect, type Page } from '@playwright/test';

// Several reloads exercise persistence against Metro's development bundler.
test.setTimeout(120_000);

async function openFresh(page: Page, route = '/') {
  await seedCompletedDemo(page);
  // Playwright supplies a fresh storage-isolated browser context for every test.
  await page.goto(route, { waitUntil: 'domcontentloaded' });
}

test('quick add previews nutrition, persists across reloads, and can be deleted', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await openFresh(page, '/log');
  await page.getByRole('tab', { name: 'Quick Add' }).click();
  await page.getByRole('button', { name: 'Preview nutrition' }).click();
  await expect(page.getByText('Add a food name and valid nonnegative nutrition values.')).toBeVisible();
  for (const [label, value] of [['Food name', 'QA lentil soup'], ['Calories (kcal)', '300'], ['Protein (g)', '20'], ['Carbs (g)', '40'], ['Fat (g)', '7']]) {
    await page.getByLabel(label!, { exact: true }).fill(value!);
  }
  await page.getByRole('button', { name: 'Preview nutrition' }).click();
  await expect(page.getByText('A QUICK LOOK BEFORE YOU LOG')).toBeVisible();
  for (const invalid of ['Infinity', '101', '0']) {
    await page.getByLabel('Servings', { exact: true }).fill(invalid);
    await expect(page.getByRole('button', { name: 'Add to diary' })).toBeDisabled();
  }
  await page.getByLabel('Servings', { exact: true }).fill('2');
  await expect(page.getByText('600', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add to diary' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Added to your diary. A little progress, logged.' })).toBeVisible();
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('QA lentil soup', { exact: true })).toBeVisible();
  await expect(page.getByText('150', { exact: true })).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText('QA lentil soup', { exact: true })).toBeVisible();
  await page.getByLabel('Delete QA lentil soup', { exact: true }).click();
  await expect(page.getByText('QA lentil soup', { exact: true })).toHaveCount(0);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText('QA lentil soup', { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('weight entry validates and updates the trend, with working range controls', async ({ page }) => {
  await openFresh(page, '/progress');
  await page.getByRole('button', { name: /Log weight/ }).click();
  await page.getByLabel('Weight (kg)', { exact: true }).fill('0');
  await page.getByRole('button', { name: 'Save weight' }).click();
  await expect(page.getByText('Enter a weight between 30 and 400 kg.')).toBeVisible();
  await page.getByLabel('Weight (kg)', { exact: true }).fill('71.8');
  await page.getByRole('button', { name: 'Save weight' }).click();
  await expect(page.getByText('A moment to check in')).toHaveCount(0);
  await expect(page.getByText('71.8', { exact: false }).first()).toBeVisible();
  for (const days of [7, 90, 30]) await page.getByLabel(days + ' day trend').click();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText('71.8', { exact: false }).first()).toBeVisible();
});

test('date switching changes the selected diary and goals save from the calculator', async ({ page }) => {
  await openFresh(page);
  await expect(page.getByText('Your day, in balance.')).toBeVisible();
  await page.getByLabel('Previous day', { exact: true }).click();
  await expect(page.getByText('Salmon & roasted vegetables', { exact: true })).toBeVisible();
  await page.getByLabel('Next day', { exact: true }).click();
  await expect(page.getByText('Salmon & roasted vegetables', { exact: true })).toHaveCount(0);
  await page.goto('/profile', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Age', { exact: true }).fill('30');
  await page.getByLabel('Height (cm)', { exact: true }).fill('180');
  await page.getByLabel('Weight (kg)', { exact: true }).fill('80');
  await page.getByRole('button', { name: 'Calculate & save goals' }).click();
  await expect(page.getByText('Your goals are updated.')).toBeVisible();
  await expect(page.getByText('2410', { exact: false }).first()).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('Age', { exact: true })).toHaveValue('30');
  await expect(page.getByText('2410', { exact: false }).first()).toBeVisible();
});

test('all tabs render without page crashes or horizontal overflow', async ({ page }) => {
  await seedCompletedDemo(page);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && /Invalid DOM property|WebGL/i.test(message.text())) errors.push(message.text()); });
  for (const [route, heading] of [['/', 'Your day, in balance.'], ['/log', 'What’s on your plate?'], ['/progress', 'Small steps. Real progress.'], ['/profile', 'Your goals, your way.']]) {
    await page.goto(route!, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(heading!, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    if (route === '/') {
      // Capture the completed ring rather than its intentional entry animation.
      await page.waitForTimeout(1500);
      const offset = await page.locator('circle[r="106"]').last().evaluate(element => Number.parseFloat(getComputedStyle(element).strokeDashoffset));
      expect(offset).toBeGreaterThan(220);
      expect(offset).toBeLessThan(235);
      await page.screenshot({ path: 'tests/artifacts/today-' + test.info().project.name.replaceAll(' ', '-').toLowerCase() + '.png', fullPage: true });
    }
  }
  expect(errors).toEqual([]);
});

test('tab navigation and manual barcode lookup show normalized nutrition', async ({ page }) => {
  await page.route('https://world.openfoodfacts.org/api/v2/product/**', route => route.fulfill({ json: { status: 1, product: { code: '1234567890123', product_name: 'QA toasted oats', serving_size: '40 g', nutriments: { 'energy-kcal_serving': 156, proteins_serving: 5, carbohydrates_serving: 26, fat_serving: 4 } } } }));
  await openFresh(page);
  await page.getByRole('tab', { name: 'Log / Scan', exact: true }).click();
  await expect(page.getByText('What’s on your plate?', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Barcode', exact: true }).click();
  await page.getByLabel('Or enter barcode manually', { exact: true }).fill('bad-code');
  await page.getByRole('button', { name: 'Look up barcode' }).click();
  await expect(page.getByText('Enter a valid 8 to 14 digit product barcode.')).toBeVisible();
  await page.getByLabel('Or enter barcode manually', { exact: true }).fill('1234567890123');
  await page.getByRole('button', { name: 'Look up barcode' }).click();
  await expect(page.getByText('QA toasted oats', { exact: true })).toBeVisible();
  await expect(page.getByText('156', { exact: true })).toBeVisible();
  await expect(page.getByText('40 g', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('tab', { name: 'Progress', exact: true }).click();
  await expect(page.getByText('Small steps. Real progress.', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Profile & goals', exact: true }).click();
  await expect(page.getByText('Your goals, your way.', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Today', exact: true }).click();
  await expect(page.getByText('Your day, in balance.', { exact: true })).toBeVisible();
});

