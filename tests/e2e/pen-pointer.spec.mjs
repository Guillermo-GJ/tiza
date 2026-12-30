import { expect, test } from './helpers.mjs';

/** Move a pen, like the one of a tablet. */
const movePen = (page, x, y, type = 'pointermove', pointerType = 'pen') =>
  page.evaluate(
    ([x, y, type, pointerType]) => {
      const init = { clientX: x, clientY: y, pointerType, pointerId: 5, bubbles: true };
      document.elementFromPoint(x, y).dispatchEvent(new PointerEvent(type, init));
    },
    [x, y, type, pointerType],
  );

test('draws a pointer for pens, also above dialogs', async ({ board, page }) => {
  await board.open();
  const pointer = page.locator('.pen-pointer');
  await expect(pointer).toHaveCount(0);
  await movePen(page, 400, 300);
  await expect(pointer).toHaveClass(/on-board/);
  expect(await pointer.evaluate((e) => e.getBoundingClientRect().x)).toBe(400);
  await expect(page.locator('.live')).toHaveCSS('cursor', 'none');

  // The eraser draws its own shape, so nothing else is shown over the board.
  await page.keyboard.press('e');
  await expect(pointer).toBeHidden();
  await page.keyboard.press('e');

  // When the pen is lifted it stays, dimmed.
  await page.evaluate(() =>
    document.documentElement.dispatchEvent(new PointerEvent('pointerleave')),
  );
  await expect(pointer).toHaveClass(/away/);

  await page.keyboard.press('?');
  await movePen(page, 683, 384);
  await expect(page.locator('dialog .pen-pointer')).not.toHaveClass(/away|on-board/);
  await page.keyboard.press('Escape');

  // The mouse brings the usual pointer back.
  await movePen(page, 500, 300, 'pointermove', 'mouse');
  await expect(pointer).toHaveCount(0);
  await expect(page.locator('.live')).not.toHaveCSS('cursor', 'none');
});
