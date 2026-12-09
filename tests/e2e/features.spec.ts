// The PrepSync-style additions: re-highlighting, weak spots, speed drills,
// tournament tools, the paradigm reader and the opt-in Tabroom switch.
import { expect, test, type Page } from '@playwright/test';
import { APP_URL, openApp, watch } from './helpers';

const ARTICLE = `Why coverage gaps persist
By Dr. Maria Okafor, professor of health policy at Example University
January 28, 2026 — The Example Review

Roughly 26 million Americans remain uninsured because subsidies expired. That number is not falling. However, some experts argue the effect may be small. A single-payer system would cut administrative spending by billions.`;

const BODY = 'Roughly 26 million Americans remain uninsured because subsidies expired. That number is not falling. However, some experts argue the effect may be small. A single-payer system would cut administrative spending by billions.';

async function cutCard(page: Page) {
  await page.goto(`${APP_URL}#/cutter`);
  await page.locator('textarea.source-text').fill(ARTICLE);
  await page.getByRole('textbox', { name: 'Author last name' }).fill('Okafor');
  await page.getByRole('textbox', { name: 'Year' }).fill('2026');
  await page.getByRole('textbox', { name: /^Tag/ }).fill('Uninsured numbers are not falling');
  await page.locator('textarea.source-text').evaluate((el, [a, b]) => {
    const t = el as HTMLTextAreaElement;
    const s = t.value.indexOf(a);
    t.focus();
    t.setSelectionRange(s, t.value.indexOf(b, s) + b.length);
  }, ['Roughly', 'by billions.']);
  await page.getByRole('button', { name: 'Cut the selected text by hand' }).click();
  const card = page.locator('.cardbox').first();
  await expect(card.locator('.ev-body-edit')).toHaveText(BODY);
  return card;
}

test('suggest highlighting changes only the marks, and Undo puts them back', async ({ page }) => {
  const seen = watch(page);
  await openApp(page);
  const card = await cutCard(page);
  await expect(card.locator('.lv2')).toHaveCount(0);

  await card.getByRole('button', { name: 'Suggest highlighting' }).click();
  await expect(card.locator('.lv2').first()).toBeVisible();
  // The words are exactly the same.
  await expect(card.locator('.ev-body-edit')).toHaveText(BODY);
  await expect(card.getByText('✓ Matches source')).toBeVisible();

  await card.getByRole('button', { name: 'Undo' }).click();
  await expect(card.locator('.lv2')).toHaveCount(0);

  await card.getByRole('button', { name: 'Weak spots' }).click();
  const weak = card.getByRole('region', { name: 'Weak spots' });
  await expect(weak).toContainText('However, some experts argue the effect may be small.');
  await expect(weak).toContainText('Not read');

  expect(seen.errors).toEqual([]);
  expect(seen.requests).toEqual([]);
});

test('speed drill times a read and logs words per minute', async ({ page }) => {
  const seen = watch(page);
  await openApp(page);
  await page.goto(`${APP_URL}#/speed`);
  await page.getByRole('textbox', { name: 'Text to read' }).fill('one two three four five six seven eight nine ten');
  await expect(page.getByText('10 words')).toBeVisible();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.waitForTimeout(2300);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'words a minute' })).toBeVisible();
  await expect(page.getByText(/1 drill · best clean read/)).toBeVisible();
  // It is saved with the settings, so it is still there after a reload.
  await page.reload();
  await page.goto(`${APP_URL}#/speed`);
  await expect(page.getByText(/1 drill · best clean read/)).toBeVisible();
  expect(seen.errors).toEqual([]);
  expect(seen.requests).toEqual([]);
});

test('tournament tools work offline, and Tabroom stays off until switched on', async ({ page }) => {
  const seen = watch(page);
  await openApp(page);
  await page.goto(`${APP_URL}#/tournament`);
  await expect(page.getByRole('heading', { name: 'Will my record break?' })).toBeVisible();
  await expect(page.getByRole('rowheader', { name: '6-0' })).toBeVisible();
  await expect(page.getByRole('row', { name: /^6-0/ })).toContainText('Clears');

  await page.getByRole('button', { name: 'Try an example' }).click();
  await expect(page.getByRole('heading', { name: 'Semifinals' })).toBeVisible();
  await expect(page.getByText('the top 2 seeds get byes')).toBeVisible();

  const upcoming = page.locator('section', { has: page.getByRole('heading', { name: 'Upcoming tournaments' }) });
  await expect(upcoming).toContainText('Off.');

  await page.goto(`${APP_URL}#/settings/online`);
  const box = page.getByRole('checkbox', { name: 'Tabroom: upcoming tournaments' });
  await expect(box).not.toBeChecked();
  await box.check();
  await page.goto(`${APP_URL}#/tournament`);
  // In a browser it cannot read other sites, and says so instead of trying.
  await expect(upcoming).toContainText('only works in the desktop app');

  expect(seen.errors).toEqual([]);
  expect(seen.requests).toEqual([]);
});

test('paradigm reader summarizes a pasted paradigm into the judge notes', async ({ page }) => {
  await openApp(page);
  await page.goto(`${APP_URL}#/scouting/judge`);
  await page.getByRole('button', { name: 'Add' }).click();
  await page.getByText('Read a paradigm').click();
  await page.getByRole('textbox', { name: 'Paradigm text' }).fill("Tech over truth. I don't mind kritiks. Not a fan of process counterplans.");
  await expect(page.getByText('Tech over truth: dropped arguments are true')).toBeVisible();
  await page.getByRole('button', { name: 'Add this summary to Preferences' }).click();
  await expect(page.getByRole('textbox', { name: 'Preferences' })).toHaveValue(/Kritiks: Open to it/);
});
