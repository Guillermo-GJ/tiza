import { expect, test } from './helpers.mjs';

/** Stand in for the driver, which needs the tablet. */
async function mockTablet(page, answer) {
  const rotations = [];
  let on = false;
  await page.route('**/api/tablet', async (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      rotations.push(request.postDataJSON().rotation);
      if (answer) return route.fulfill({ status: 503, json: { error: answer } });
      on = true;
    }
    if (request.method() === 'DELETE') on = false;
    return route.fulfill({ json: { supported: true, on } });
  });
  return rotations;
}

test('turns the tablet on with one click', async ({ board, page }) => {
  const rotations = await mockTablet(page);
  await board.open();
  await board.button('Repaper tablet').click();
  await expect(page.getByText('The tablet is on')).toBeVisible();
  await expect(board.button('Repaper tablet')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('radio', { name: 'Right' }).click();
  await expect.poll(() => rotations).toEqual([270, 90]);

  // It is still on when going back, and the side of the cable is remembered.
  await page.keyboard.press('Escape');
  await board.button('Back to my boards').click();
  await expect(page.locator('.library')).toBeVisible();
  await board.button('Repaper tablet').click();
  await expect(page.getByRole('radio', { name: 'Right' })).toBeChecked();
  await board.button('Turn it off').click();
  await expect(page.getByText('The tablet is off.')).toBeVisible();
  expect(rotations).toHaveLength(2);
});

test('explains why the tablet cannot be turned on', async ({ board, page }) => {
  await mockTablet(page, 'unplugged');
  await board.open();
  await board.button('Repaper tablet').click();
  await expect(page.getByText('Is it plugged in')).toBeVisible();
  await expect(board.button('Turn the tablet on')).toBeEnabled();
});
