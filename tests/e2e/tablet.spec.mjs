import { expect, test } from './helpers.mjs';

/** Stand in for the driver, which needs the tablet. */
async function mockTablet(page, { answer, plugged = false } = {}) {
  const requests = [];
  let on = false;
  await page.route('**/api/tablet', async (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      requests.push(request.postDataJSON());
      if (answer) return route.fulfill({ status: 503, json: { error: answer } });
      on = true;
    }
    if (request.method() === 'DELETE') on = false;
    return route.fulfill({ json: { supported: true, plugged, on } });
  });
  return requests;
}

test('turns the tablet on with one click', async ({ board, page }) => {
  const requests = await mockTablet(page);
  await board.open();
  await board.button('Repaper tablet').click();
  await expect(page.getByText('The tablet is on')).toBeVisible();
  await expect(board.button('Repaper tablet')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('radio', { name: 'Right' }).click();
  await expect(page.getByText('The tablet is on')).toBeVisible();
  await page.getByLabel('Button 1').selectOption('Redo');
  await expect
    .poll(() => requests)
    .toEqual([
      { rotation: 270, buttons: ['eraser', 'undo'] },
      { rotation: 90, buttons: ['eraser', 'undo'] },
      { rotation: 90, buttons: ['redo', 'undo'] },
    ]);

  // It is still on when going back, and the choices are remembered.
  await page.keyboard.press('Escape');
  await board.button('Back to my boards').click();
  await expect(page.locator('.library')).toBeVisible();
  await board.button('Repaper tablet').click();
  await expect(page.getByRole('radio', { name: 'Right' })).toBeChecked();
  await expect(page.getByLabel('Button 1')).toHaveValue('redo');
  await board.button('Turn it off').click();
  await expect(page.getByText('The tablet is off.')).toBeVisible();
  expect(requests).toHaveLength(3);
});

test('explains why the tablet cannot be turned on', async ({ board, page }) => {
  await mockTablet(page, { answer: 'unplugged' });
  await board.open();
  await board.button('Repaper tablet').click();
  await expect(page.getByText('Is it plugged in')).toBeVisible();
  await expect(board.button('Turn the tablet on')).toBeEnabled();
});

test('turns the tablet on by itself, unless told otherwise', async ({ board, page }) => {
  const requests = await mockTablet(page, { plugged: true });
  await board.open();
  const button = board.button('Repaper tablet');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await button.click();
  await page.getByLabel('Turn it on when Tiza opens').uncheck();
  await board.button('Turn it off').click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await page.reload();
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  expect(requests).toHaveLength(1);
});
