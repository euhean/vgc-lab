import { expect, test } from '@playwright/test';
import { signUp } from './helpers';
import { totp } from './totp';

test('turn on two-factor authentication, log in with a code and reset the password', async ({ page }) => {
  const username = await signUp(page, 'secure');
  let codes: string[] = [];

  await test.step('turn on two-factor authentication', async () => {
    await page.getByRole('link', { name: username }).click();
    await page.getByRole('button', { name: 'Set up' }).click();
    await page.getByLabel('Confirm with your password').fill('pikachu123');
    await page.getByRole('button', { name: 'Set up' }).click();
    const secret = (await page.locator('code.secret').innerText()).replace(/\s/g, '');
    await page.getByLabel('Code from the app').fill(totp(secret));
    await page.getByRole('button', { name: 'Turn on' }).click();

    await expect(page.getByText('Save your recovery codes')).toBeVisible();
    codes = await page.locator('.recovery-codes code').allInnerTexts();
    expect(codes).toHaveLength(10);
    await page.getByRole('button', { name: 'I saved them' }).click();
    await expect(page.getByText('On', { exact: true })).toBeVisible();

    // Log out and back in: the password alone is no longer enough.
    await page.getByRole('button', { name: 'Log out' }).click();
    await page.goto('/login');
    await page.getByLabel('Username or email').fill(username);
    await page.getByLabel('Password').fill('pikachu123');
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.getByRole('heading', { name: 'Two-factor authentication' })).toBeVisible();
    // The current window's code was used to turn it on, and each code works once: use the next one.
    await page.getByLabel('Code').fill(totp(secret, 1));
    await page.getByRole('button', { name: 'Verify' }).click();
    await expect(page.getByRole('heading', { name: 'Your teams' })).toBeVisible();
    await page.getByRole('button', { name: 'Log out' }).click();
  });

  await test.step('reset a forgotten password with a recovery code', async () => {
    await page.goto('/login');
    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    await page.getByLabel('Username or email').fill(username);
    await page.getByLabel('Recovery code').fill(codes[0]);
    await page.getByLabel('New password').fill('charizard99');
    await page.getByRole('button', { name: 'Reset password' }).click();
    await expect(page.getByRole('heading', { name: 'Password changed' })).toBeVisible();

    // No phone at hand: another recovery code gets past the two-factor step.
    await page.getByRole('main').getByRole('link', { name: 'Log in' }).click();
    await page.getByLabel('Username or email').fill(username);
    await page.getByLabel('Password').fill('charizard99');
    await page.getByRole('button', { name: 'Log in' }).click();
    await page.getByLabel('Code').fill(codes[1]);
    await page.getByRole('button', { name: 'Verify' }).click();
    await expect(page.getByRole('heading', { name: 'Your teams' })).toBeVisible();
  });
});

test('logging out takes effect at once, even if the server is slow', async ({ page }) => {
  const username = await signUp(page, 'logout');
  await page.route('**/auth/logout', () => { /* Never answers. */ });
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
  await expect(page.getByRole('link', { name: username })).toBeHidden();
});

test('a sleeping server delays the page but does not log the user out', async ({ page }) => {
  const username = await signUp(page, 'sleep');
  const api = 'http://localhost:8000/**';
  await page.route(api, (route) => route.abort());
  await page.reload();
  await expect(page.getByText('Waking up the server')).toBeVisible();
  await page.unroute(api);
  await expect(page.getByRole('link', { name: username })).toBeVisible();
  await expect(page.getByText('Waking up the server')).toBeHidden();
});
