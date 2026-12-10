// Live partner flow: two copies of the app (two separate browser profiles,
// like two laptops) connect with the invite and reply codes and flow together.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { APP_URL, openApp, startRound, watch } from './helpers';

// Two profiles in one browser on one computer: let WebRTC use plain local
// addresses (normally hidden behind mDNS names, which a test machine may not resolve).
test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'], ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}) } });

async function laptop(browser: Browser): Promise<{ page: Page; seen: ReturnType<typeof watch> }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const seen = watch(page);
  await openApp(page);
  await page.goto(`${APP_URL}#/settings/online`);
  await page.getByRole('checkbox', { name: 'Live partner flow' }).check();
  // No network in tests: connect over this computer only.
  await page.getByRole('checkbox', { name: /public STUN server/ }).uncheck();
  return { page, seen };
}

test('partners connect with two codes and see each other flow live', async ({ browser }) => {
  test.setTimeout(60_000);
  const a = await laptop(browser);
  const b = await laptop(browser);

  // Partner A has already started flowing; partner B's round is still empty.
  await startRound(a.page, 'Affirmative');
  await a.page.getByRole('button', { name: '+ DA' }).click();
  await a.page.getByRole('textbox', { name: 'Sheet name' }).fill('Econ DA');
  await a.page.keyboard.press('Enter');
  await a.page.getByRole('button', { name: 'New argument in the 1NC' }).click();
  await a.page.keyboard.type('Link: spending');
  await startRound(b.page, 'Affirmative');

  // A invites.
  await a.page.getByRole('button', { name: 'Partner flow' }).click();
  await a.page.getByRole('button', { name: 'Invite my partner' }).click();
  const invite = await a.page.getByRole('textbox', { name: 'Your invite code' }).inputValue();
  expect(invite).toMatch(/^PD1[zp]\./);

  // B joins and makes a reply.
  await b.page.getByRole('button', { name: 'Partner flow' }).click();
  await b.page.getByRole('button', { name: 'Join my partner' }).click();
  await b.page.getByRole('textbox', { name: 'Invite code' }).fill(invite);
  await b.page.getByRole('button', { name: 'Make my reply code' }).click();
  const reply = await b.page.getByRole('textbox', { name: 'Your reply code' }).inputValue();

  // A pastes the reply: both connect.
  await a.page.getByRole('textbox', { name: 'Reply code' }).fill(reply);
  await a.page.getByRole('button', { name: 'Connect' }).click();
  await expect(a.page.getByText('Connected.')).toBeVisible({ timeout: 20_000 });
  await expect(b.page.getByText('Connected.')).toBeVisible({ timeout: 20_000 });
  await a.page.getByRole('button', { name: 'Close' }).click();
  await b.page.getByRole('button', { name: 'Close' }).click();

  // B (empty round) now has A's flow, not two empty Case sheets.
  await expect(b.page.getByRole('tab', { name: /Econ DA/ })).toBeVisible();
  await expect(b.page.getByRole('tab')).toHaveCount(2);
  await b.page.getByRole('tab', { name: /Econ DA/ }).click();
  await expect(b.page.locator('.fc-text')).toHaveValue('Link: spending');

  // B answers it in the 2AC; A sees the answer appear.
  await b.page.getByRole('textbox', { name: /^1NC flow cell/ }).focus();
  await b.page.keyboard.press('End');
  await b.page.keyboard.press('Tab');
  await b.page.keyboard.type('No link: costs fall');
  await expect(a.page.locator('.fc-text')).toHaveCount(2, { timeout: 10_000 });
  await expect(a.page.getByRole('textbox', { name: /^2AC flow cell/ })).toHaveValue('No link: costs fall');

  // A keeps typing in its own cell; B sees it.
  await a.page.getByRole('textbox', { name: /^1NC flow cell/ }).focus();
  await a.page.keyboard.press('End');
  await a.page.keyboard.type(' 2T');
  await expect(b.page.getByRole('textbox', { name: /^1NC flow cell/ })).toHaveValue('Link: spending 2T', { timeout: 10_000 });

  // Undo on A cannot erase B's answer (A's history was cleared when B's change arrived).
  await a.page.keyboard.press('Alt+z');
  await a.page.waitForTimeout(500);
  await expect(a.page.getByRole('textbox', { name: /^2AC flow cell/ })).toHaveValue('No link: costs fall');
  await expect(b.page.getByRole('textbox', { name: /^2AC flow cell/ })).toHaveValue('No link: costs fall');

  await expect(a.page.getByRole('button', { name: 'Partner flow: connected' })).toBeVisible();

  // Nothing went to any web address, and nothing broke.
  for (const side of [a, b]) {
    expect(side.seen.errors).toEqual([]);
    expect(side.seen.requests).toEqual([]);
  }
});

test('partner flow is off by default: no Partner button in a round', async ({ page }) => {
  await openApp(page);
  await startRound(page);
  await expect(page.getByRole('button', { name: /Partner/ })).toHaveCount(0);
});
