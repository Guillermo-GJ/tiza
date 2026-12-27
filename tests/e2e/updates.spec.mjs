import { expect, test } from './helpers.mjs';

/** Stand in for the desktop window, which is the one that can update itself. */
async function mockUpdates(page, { available, status = 200 }) {
  const calls = [];
  await page.route('**/api/update', (route) => {
    calls.push(route.request().method());
    return route.fulfill({ status, json: { supported: true, available } });
  });
  return calls;
}

test('installs an update and restarts', async ({ board, page }) => {
  void board;
  const calls = await mockUpdates(page, { available: true });
  await page.route('**/restart', (route) => route.fulfill({ body: 'restarting' }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Update', exact: true }).click();
  await page.waitForURL('**/restart');
  expect(calls).toEqual(['GET', 'POST']);
  await page.goto('/');
  await expect(page.getByText('Tiza has been updated.')).toBeVisible();
});

test('says when there is nothing new or no connection', async ({ board, page }) => {
  void board;
  await mockUpdates(page, { available: false });
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Look for updates' });
  await button.click();
  await expect(page.getByText('Tiza is up to date.')).toBeVisible();
  await page.unroute('**/api/update');
  await mockUpdates(page, { status: 502 });
  await button.click();
  await expect(page.getByText('Updates could not be checked')).toBeVisible();
});

test('is not offered from a browser', async ({ board, page }) => {
  void board;
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'New board' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Look for updates' })).toBeHidden();
});
