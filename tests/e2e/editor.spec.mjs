import { readFile } from 'node:fs/promises';
import { expect, test } from './helpers.mjs';

test('draws, undoes and redoes', async ({ board, page }) => {
  await board.open();
  await board.drag([300, 300], [600, 300]);
  await board.drag([300, 400], [400, 350], [600, 420]);
  expect(await board.items()).toHaveLength(2);
  await page.keyboard.press('Control+z');
  expect(await board.items()).toHaveLength(1);
  await page.keyboard.press('Control+Shift+Z');
  expect(await board.items()).toHaveLength(2);
});

test('undoing halfway through a stroke drops the stroke', async ({ board, page }) => {
  await board.open();
  await board.drag([300, 300], [600, 300]);
  await page.mouse.move(700, 300);
  await page.mouse.down();
  await page.mouse.move(800, 300, { steps: 4 });
  await page.keyboard.press('Control+z');
  await page.mouse.up();
  expect(await board.items()).toHaveLength(1);
});

test('the partial eraser splits a stroke and the other one removes it', async ({ board, page }) => {
  await board.open();
  await board.drag([300, 300], [600, 300]);
  await page.keyboard.press('Shift+E');
  await board.drag([450, 270], [450, 330]);
  expect(await board.items()).toHaveLength(2);
  await board.button('Eraser: removes whole strokes').click();
  await board.drag([500, 280], [500, 320]);
  expect(await board.items()).toHaveLength(1);
});

test('the partial eraser can be square', async ({ board, page }) => {
  await board.open();
  await board.drag([300, 300], [600, 300]);
  await page.keyboard.press('Shift+E');
  await board.button('Eraser: removes only what it touches').click();
  await page.getByRole('radio', { name: 'Square' }).click();
  await page.keyboard.press('Escape');
  await page.mouse.click(450, 288); // off the line, but a corner of the square reaches it
  const [left, right] = await board.items();
  expect(right.points[0] - left.points.at(-2)).toBeCloseTo(2 * 14 + 2.5, 0);
  await board.button('Eraser: removes only what it touches').click();
  await page.getByRole('radio', { name: 'Round' }).click();
});

test('F9 toggles the eraser, for the buttons of the tablet', async ({ board, page }) => {
  await board.open();
  const pen = page.locator('.pen').first();
  await expect(pen).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('F9');
  await expect(pen).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('F9');
  await expect(pen).toHaveAttribute('aria-pressed', 'true');
});

test('pens: color, width and reset', async ({ board, page }) => {
  await board.open();
  await page.keyboard.press('3');
  await page.locator('.pen').nth(2).click();
  const reset = board.button('Reset the width');
  await expect(reset).toBeDisabled();
  await board.button('Purple').click();
  await page.getByRole('slider', { name: 'Width' }).fill('60');
  await page.keyboard.press('Escape');
  await board.drag([700, 350], [800, 350]);
  let stroke = (await board.items()).at(-1);
  expect(stroke.color).toBe('#7b3fd1');
  expect(stroke.width).toBeGreaterThan(10);
  await page.locator('.pen').nth(2).click();
  await reset.click();
  await page.keyboard.press('Escape');
  await board.drag([700, 450], [800, 450]);
  stroke = (await board.items()).at(-1);
  expect(stroke.width).toBe(2.5);
});

test('adds and removes pens', async ({ board, page }) => {
  await board.open();
  const pens = page.locator('.pen');
  const count = await pens.count();
  await board.button('Add a pen').click();
  await expect(pens).toHaveCount(count + 1);
  await board.button('Remove this pen').click();
  await expect(pens).toHaveCount(count);
});

test('draws shapes and writes text', async ({ board, page }) => {
  await board.open();
  await board.button('Shapes').click();
  await page.getByRole('radio', { name: 'Rectangle' }).click();
  await board.drag([850, 200], [950, 280]);
  await page.keyboard.press('t');
  await page.mouse.click(850, 350);
  await page.keyboard.type('Pythagoras\na² + b² = c²');
  await page.keyboard.press('Escape');
  const [rectangle, text] = await board.items();
  expect(rectangle.points).toHaveLength(10);
  expect(text.text).toBe('Pythagoras\na² + b² = c²');
});

test('pastes a screenshot, and moves, stretches, rotates and crops it', async ({ board, page }) => {
  await board.open();
  await board.copyScreenshot();
  await page.keyboard.press('Control+v');
  await expect(page.locator('.selection-bar')).toBeVisible();
  const [pasted] = await board.items();
  expect([pasted.w, pasted.h]).toEqual([400, 240]);

  await board.drag([683, 384], [483, 424]);
  const [moved] = await board.items();
  expect(moved.x - pasted.x).toBeCloseTo(-200, 0);

  await board.drag([683, 424], [743, 424]);
  const [stretched] = await board.items();
  expect(stretched.w).toBeCloseTo(460, 0);
  expect(stretched.h).toBe(240);

  await board.drag([513, 278], [773, 294]);
  expect((await board.items())[0].angle).toBeGreaterThan(0.4);
  await page.keyboard.press('Control+z');

  await board.button('Crop').click();
  await board.drag([743, 424], [593, 424]);
  await page.keyboard.press('Enter');
  const [cropped] = await board.items();
  expect(cropped.crop[2]).toBeCloseTo(310 / 460, 1);
  expect(cropped.w).toBeCloseTo(310, -1);
});

test('crops from any point of a side, and by clicking outside', async ({ board, page }) => {
  await board.open();
  await board.copyScreenshot();
  await page.keyboard.press('Control+v');
  await expect(page.locator('.selection-bar')).toBeVisible();
  const [original] = await board.items();
  const bar = page.locator('.selection-bar');

  await page.mouse.dblclick(683, 384);
  await expect(bar).toContainText('Drag the edges');
  const whole = bar.getByRole('button', { name: 'Whole picture' });
  await expect(whole).toBeHidden(); // nothing has been cut off yet
  await board.drag([883, 320], [783, 330]); // the right side, away from its middle
  await whole.click();
  await expect(whole).toBeHidden();
  await board.drag([883, 320], [783, 330]);
  await bar.getByRole('button', { name: 'Cancel' }).click();
  expect(await board.items()).toEqual([original]);

  await page.mouse.dblclick(683, 384);
  await board.drag([883, 320], [783, 330]);
  await page.mouse.click(1100, 600);
  await expect(bar).not.toContainText('Drag the edges');
  const [cropped] = await board.items();
  expect(cropped.w).toBeCloseTo(300, 0);
  expect(cropped.h).toBe(240);
});

test('the bar stays under the pointer while its buttons are pressed', async ({ board, page }) => {
  await board.open();
  await board.copyScreenshot();
  await page.keyboard.press('Control+v');
  const rotate = page.locator('.selection-bar').getByRole('button', { name: 'Rotate' });
  const place = async () => {
    await page.waitForTimeout(400); // it glides
    const { x, y } = await rotate.boundingBox();
    return [Math.round(x), Math.round(y)];
  };
  const before = await place();
  for (let turn = 1; turn <= 3; turn++) {
    await rotate.click();
    expect(await place()).toEqual(before);
  }
  expect((await board.items())[0].angle).toBeCloseTo((3 * Math.PI) / 2, 5);
  await page.mouse.move(1200, 600);
  expect(await place()).not.toEqual(before);
});

test('a turn is animated, and ends up just like without animations', async ({ board, page }) => {
  await board.open();
  await board.copyScreenshot();
  await page.keyboard.press('Control+v');
  const rotate = page.locator('.selection-bar').getByRole('button', { name: 'Rotate' });
  const painted = async () => {
    await page.keyboard.press('Escape'); // without the frame
    await page.waitForTimeout(500);
    const picture = await page.evaluate(() =>
      [...document.querySelectorAll('.editor canvas')].map((canvas) => canvas.toDataURL()),
    );
    await page.mouse.click(683, 384);
    return picture;
  };
  await expect(rotate).toBeVisible();
  await rotate.click();
  const still = await painted();
  await page.keyboard.press('Control+z');
  await page.mouse.click(683, 384);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(rotate).toBeVisible();
  await rotate.click();
  await page.waitForTimeout(60);
  await page.keyboard.press('Control+z'); // halfway
  await rotate.click();
  expect(await painted()).toEqual(still);
  expect((await board.items())[0].angle).toBeCloseTo(Math.PI / 2, 5);
});

test('copies, pastes, locks and picks writing on top of a picture', async ({ board, page }) => {
  await board.open();
  await board.copyScreenshot();
  await page.keyboard.press('Control+v');
  await page.keyboard.press('Control+c');
  await page.mouse.move(1000, 250);
  await page.keyboard.press('Control+v');
  await expect.poll(async () => (await board.items()).length).toBe(2);
  await page.keyboard.press('Delete');

  await page.mouse.click(683, 384);
  await board.button('Lock').click();
  await board.drag([620, 380], [740, 380]);
  await page.keyboard.press('v');
  await board.drag([600, 350], [760, 350], [760, 410], [600, 410], [600, 352]);
  await page.keyboard.press('Delete');
  const items = await board.items();
  expect(items).toHaveLength(1);
  expect(items[0].locked).toBe(1);
});

test('the home button goes to 100 % and the other one shows everything', async ({
  board,
  page,
}) => {
  await board.open();
  await board.drag([300, 300], [600, 300]);
  const zoom = page.locator('.zoom-value');
  await board.button('Zoom in').click();
  await expect(zoom).toHaveText('125 %');
  await board.button('Zoom to 100 %').click();
  await expect(zoom).toHaveText('100 %');
  await board.button('Show everything').click();
  await expect(zoom).toHaveText('150 %');
});

test('the view travels to its place, and writing stops it', async ({ board, page }) => {
  await board.open();
  await board.drag([300, 300], [600, 300]);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const zoom = page.locator('.zoom-value');
  const zoomsOf = (name) =>
    page.evaluate(async (label) => {
      const seen = new Set();
      document.querySelector(`button[aria-label="${label}"]`).click();
      for (const end = performance.now() + 700; performance.now() < end;) {
        await new Promise(requestAnimationFrame);
        seen.add(document.querySelector('.zoom-value').textContent);
      }
      return [...seen];
    }, name);
  const steps = await zoomsOf('Show everything');
  expect(steps.length).toBeGreaterThan(4);
  expect(steps.at(-1)).toBe('150 %');

  // Twice in a row: to 100 % and then to the start, without waiting.
  await page.keyboard.press('Control+1');
  await page.keyboard.press('Control+1');
  await expect(zoom).toHaveText('100 %');
  const x = () =>
    page.evaluate((id) => JSON.parse(localStorage.getItem(`tiza-view-${id}`)).x, board.id);
  await expect.poll(x).toBeLessThan(300);

  await page.keyboard.press('Control+0');
  await page.mouse.move(500, 500);
  await page.mouse.down();
  const still = await x();
  await page.waitForTimeout(500);
  expect(await x()).toBe(still);
  await page.mouse.up();
});

test('the dock can be moved, turns vertical on a side and goes back', async ({ board, page }) => {
  await board.open();
  const dock = page.locator('.dock');
  const grip = page.locator('.grip');
  const center = async () => {
    const { x, y, width, height } = await grip.boundingBox();
    return [x + width / 2, y + height / 2];
  };
  const before = await dock.boundingBox();
  await board.drag(await center(), [400, 300]);
  await expect.poll(async () => (await dock.boundingBox()).y).toBeLessThan(400);

  await board.drag(await center(), [10, 400]);
  await expect(dock).toHaveClass(/vertical/);
  await page.locator('.pen').nth(1).click();
  await page.locator('.pen').nth(1).click();
  await expect(page.locator('.popover')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await board.drag([300, 300], [600, 300]);
  expect((await board.items())[0].color).toBe('#1d4fd7');

  await grip.dblclick();
  await expect(dock).not.toHaveClass(/vertical/);
  await expect
    .poll(async () => Math.round((await dock.boundingBox()).y))
    .toBe(Math.round(before.y));
});

for (const format of ['PDF', 'PNG', 'SVG']) {
  test(`exports to ${format}`, async ({ board, page }) => {
    await board.open();
    await board.drag([300, 300], [600, 300]);
    await page.keyboard.press('s'); // the next one has an uneven width
    await board.drag([300, 340], [600, 340]);
    await page.keyboard.press('s');
    await board.copyScreenshot();
    await page.keyboard.press('Control+v');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+e');
    await page.getByRole('radio', { name: format }).click();
    const downloading = page.waitForEvent('download');
    await page.getByRole('dialog').getByRole('button', { name: 'Export' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe(`Test.${format.toLowerCase()}`);
    const data = await readFile(await download.path());
    const start = { PDF: '%PDF-1.4', PNG: '\x89PNG', SVG: '<svg ' }[format];
    expect(data.toString('latin1').startsWith(start)).toBe(true);
  });
}

test('the help dialog lists the shortcuts', async ({ board, page }) => {
  await board.open();
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Shortcuts' });
  await expect(dialog).toContainText('Ctrl+Shift+Z');
  await expect(dialog).not.toContainText('[object');
  const overflows = await dialog.evaluate((element) => element.scrollWidth > element.clientWidth);
  expect(overflows).toBe(false);
});

test('teaching mode hides every button', async ({ board, page }) => {
  await board.open();
  await page.keyboard.press('f');
  await expect(page.locator('.dock')).toBeHidden();
  await page.keyboard.press('f');
  await expect(page.locator('.dock')).toBeVisible();
});

test('keeps what is written while the server is down', async ({ board, page }) => {
  await board.open();
  const isSave = (route) => route.request().method() === 'PUT';
  await page.route('**/api/boards/*', (route) =>
    isSave(route) ? route.abort() : route.continue(),
  );
  await board.drag([300, 300], [600, 300]);
  await expect(page.locator('.status')).toContainText('Not saved');
  await board.drag([300, 400], [600, 400]);
  await page.unroute('**/api/boards/*');
  expect(await board.items()).toHaveLength(2);
});

test('two windows never overwrite each other', async ({ board, page, context }) => {
  await board.open();
  const other = await context.newPage();
  await other.goto(`/#${board.id}`);
  await expect(other.locator('.editor')).toBeVisible();
  await board.drag([300, 300], [600, 300]);
  await board.items();

  await other.mouse.move(300, 500);
  await other.mouse.down();
  await other.mouse.move(500, 500, { steps: 4 });
  await other.mouse.up();
  await other.getByRole('button', { name: 'Save mine as a copy' }).click();
  await expect(other.getByLabel('Board name')).toHaveValue('Test (copy)');
  expect(await board.items()).toHaveLength(1);
});

test('stays fast with 20,000 strokes', async ({ board, page }) => {
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const items = Array.from({ length: 20_000 }, (_, i) => {
    let x = (i % 60) * 26 + Math.floor(i / 2700) * 1700;
    let y = (Math.floor(i / 60) % 45) * 48;
    const points = [];
    for (let k = 0; k < 30; k++) {
      x += (random() - 0.42) * 4;
      y += (random() - 0.5) * 7;
      points.push(Math.round(x), Math.round(y));
    }
    const widths = Array.from({ length: 30 }, () => 60 + Math.round(random() * 40));
    const stroke = { id: `s${i}`, type: 'stroke', color: '#1b1f24', width: 2.5, points };
    return i % 2 ? stroke : { ...stroke, widths };
  });
  await board.open({ version: 1, background: 'grid', pages: '', items });
  const saving = page.waitForRequest((r) => r.method() === 'PUT' && /boards\/\w+$/.test(r.url()));
  await page.evaluate(() => {
    window.frames_ = [];
    let last = performance.now();
    const tick = (now) => {
      window.frames_.push(now - last);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await board.drag([300, 300], [600, 340], [900, 300]);
  for (let i = 0; i < 20; i++) await page.mouse.wheel(20, 30);
  const frames = (await page.evaluate(() => window.frames_)).sort((a, b) => a - b);
  expect(frames[Math.floor(frames.length / 2)]).toBeLessThan(34);
  expect((await saving).postData().length).toBeLessThan(5000); // only the new stroke is sent
});

test('improves the handwriting while writing', async ({ board, page }) => {
  await board.open();
  const zigzag = Array.from({ length: 40 }, (_, i) => [300 + i * 8, 300 + (i % 2 ? 3 : -3)]);
  const roughness = ({ points }) => {
    const ys = points.filter((_, i) => i % 2).slice(4, -4);
    return Math.max(...ys) - Math.min(...ys);
  };
  const write = async (offset) => {
    await page.mouse.move(300, 300 + offset);
    await page.mouse.down();
    for (const [x, y] of zigzag) await page.mouse.move(x, y + offset);
    await page.mouse.up();
  };
  await write(0);
  await board.button('Improve my handwriting').click();
  await expect(board.button('Improve my handwriting')).toHaveAttribute('aria-pressed', 'true');
  await write(120);
  const [plain, improved] = await board.items();
  expect(roughness(improved)).toBeLessThan(roughness(plain) / 2);
  expect(plain.widths).toBeUndefined();
  expect(improved.widths).toHaveLength(improved.points.length / 2);
  await page.keyboard.press('s');
  await expect(board.button('Improve my handwriting')).toHaveAttribute('aria-pressed', 'false');
});

test('chooses the width of a pen with one click', async ({ board, page }) => {
  await board.open();
  await board.button('Pen 1').click(); // already in use: it opens its menu
  await board.button('Width 5 of 5').click();
  await expect(board.button('Width 5 of 5')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await board.drag([300, 300], [600, 300]);
  const [stroke] = await board.items();
  expect(stroke.width).toBe(14);
  await board.button('Pen 1').click();
  await board.button('Reset the width').click();
  await expect(board.button('Width 2 of 5')).toHaveAttribute('aria-pressed', 'true');
});

test('records how the pen moves, as it is', async ({ board, page }) => {
  const recorded = [];
  await page.route('**/api/recording', (route) => {
    recorded.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto('/?record');
  await expect(page.getByText('Recording how you write')).toBeVisible();
  await page.getByRole('button', { name: 'New board' }).first().click();
  await expect(page.locator('.editor')).toBeVisible();
  await board.drag([300, 300], [600, 300]);
  await expect.poll(() => recorded.length).toBe(1);
  const [{ pointer, tool, samples }] = recorded;
  expect([pointer, tool, samples[0].slice(0, 2)]).toEqual(['mouse', 'Pen 1', [300, 300]]);
  expect(samples.at(-1)[2]).toBeGreaterThan(samples[0][2]);
});

test('screenshots adapt to the theme, unless told otherwise', async ({ board, page }) => {
  /** Lightness of the board at a point of the screen, from 0 to 255. */
  const lightnessAt = (x, y) =>
    page.evaluate(
      ([x, y]) => {
        const canvas = document.querySelector('.editor canvas');
        const [r, g, b] = canvas.getContext('2d').getImageData(x, y, 1, 1).data;
        return (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
      },
      [x, y],
    );
  const corner = [500, 280]; // of the picture, away from its text
  await board.open();
  await board.copyScreenshot();
  await page.keyboard.press('Control+v');
  await expect(page.locator('.selection-bar')).toBeVisible();
  expect((await board.items())[0].tone).toBe('light');
  expect(await lightnessAt(...corner)).toBeGreaterThan(200);

  await board.button('Light or dark theme').click();
  await expect.poll(() => lightnessAt(...corner)).toBeLessThan(70);
  await board.button('Adapt its colors to the theme').click();
  await expect.poll(() => lightnessAt(...corner)).toBeGreaterThan(200);
  expect((await board.items())[0].tone).toBeUndefined();
  await page.keyboard.press('Control+z');
  await expect.poll(() => lightnessAt(...corner)).toBeLessThan(70);
  await board.button('Light or dark theme').click();
  await expect.poll(() => lightnessAt(...corner)).toBeGreaterThan(200);
});
