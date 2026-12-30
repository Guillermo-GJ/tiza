import { expect, test } from './helpers.mjs';

const card = (page, name) => page.locator('.card', { hasText: name });
const folder = (page, name) => page.locator('.folder', { hasText: name });

async function createFolder(page, name) {
  await page.getByRole('button', { name: 'New folder', exact: true }).click();
  await page.getByLabel('Folder name').fill(name);
  await page.keyboard.press('Enter');
  await expect(folder(page, name)).toBeVisible();
}

test('creates a board, names it and finds it again', async ({ board, page }) => {
  void board;
  await page.goto('/');
  await page.getByRole('button', { name: 'New board' }).first().click();
  await expect(page.locator('.editor')).toBeVisible();
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await page.mouse.move(600, 400, { steps: 5 });
  await page.mouse.up();
  await page.getByLabel('Board name').fill('Ecuación de 2º grado');
  await page.getByRole('button', { name: 'Back to my boards' }).click();
  await expect(card(page, 'Ecuación').locator('img')).toBeVisible();
  await page.getByLabel('Search boards').fill('ecuacion'); // without the accent
  await expect(page.locator('.card')).toHaveCount(1);
});

test('organizes boards in folders', async ({ board, page }) => {
  await board.open();
  await page.request.patch(`/api/boards/${board.id}`, { data: { name: 'Vectors' } });
  await page.goto('/');
  await createFolder(page, 'Algebra');
  await expect(page.getByRole('heading', { name: 'Algebra' })).toBeVisible();
  await expect(page.locator('.card')).toHaveCount(0);

  // Drag a board onto the folder.
  await folder(page, 'All').click();
  await card(page, 'Vectors').dragTo(folder(page, 'Algebra'));
  await folder(page, 'Algebra').click();
  await expect(card(page, 'Vectors')).toBeVisible();

  // Rename it: its boards come along.
  await folder(page, 'Algebra').hover();
  await page.getByRole('button', { name: 'Options for the folder Algebra' }).click();
  await page.getByRole('button', { name: 'Rename folder' }).click();
  await page.getByLabel('Folder name').fill('Linear algebra');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Linear algebra' })).toBeVisible();
  await expect(card(page, 'Vectors')).toBeVisible();

  // Move it to a new folder from its menu.
  await page.getByRole('button', { name: 'Options for Vectors' }).click();
  await page.getByRole('button', { name: 'Move to a folder' }).click();
  await page.locator('.menu').getByRole('button', { name: 'New folder' }).click();
  await page.getByLabel('Folder name').fill('Physics');
  await page.keyboard.press('Enter');
  await folder(page, 'Physics').click();
  await expect(card(page, 'Vectors')).toBeVisible();

  // Deleting a folder keeps its boards.
  await folder(page, 'Physics').hover();
  await page.getByRole('button', { name: 'Options for the folder Physics' }).click();
  await page.getByRole('button', { name: 'Delete folder' }).click();
  await expect(folder(page, 'Physics')).toHaveCount(0);
  await expect(card(page, 'Vectors')).toBeVisible();
});

test('deletes a board and gets it back', async ({ board, page }) => {
  await board.open();
  await page.request.patch(`/api/boards/${board.id}`, { data: { name: 'To delete' } });
  await page.goto('/');
  await page.getByRole('button', { name: 'Options for To delete' }).click();
  await page.locator('.menu').getByRole('button', { name: 'Delete' }).click();
  await expect(card(page, 'To delete')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(card(page, 'To delete')).toBeVisible();
});

test('deletes boards of the trash forever, after asking', async ({ board, page }) => {
  void board;
  await page.request.delete('/api/trash');
  for (const name of ['One', 'Two', 'Three']) {
    const { id } = await (await page.request.post('/api/boards', { data: { name } })).json();
    await page.request.delete(`/api/boards/${id}`);
  }
  await page.goto('/');
  const empty = page.getByRole('button', { name: 'Empty the trash' });
  await expect(folder(page, 'Trash')).toBeVisible();
  await expect(empty).toBeHidden();
  await folder(page, 'Trash').click();
  await expect(page.locator('.card')).toHaveCount(3);

  const purge = async () => {
    await page.getByRole('button', { name: 'Options for Two' }).click();
    await page.locator('.menu').getByRole('button', { name: 'Delete forever' }).click();
    await expect(page.locator('dialog')).toContainText('“Two” will be deleted forever');
  };
  await purge();
  await page.keyboard.press('Enter'); // the safe answer
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(page.locator('.card')).toHaveCount(3);
  await purge();
  await page.locator('dialog').getByRole('button', { name: 'Delete forever' }).click();
  await expect(card(page, 'Two')).toHaveCount(0);
  await expect(page.locator('.card')).toHaveCount(2);

  await empty.click();
  await expect(page.locator('dialog')).toContainText('2 boards');
  await page.locator('dialog').getByRole('button', { name: 'Empty the trash' }).click();
  await expect(folder(page, 'Trash')).toHaveCount(0);
  await expect(empty).toBeHidden();
  expect(await (await page.request.get('/api/trash')).json()).toEqual([]);
});

test('boards fly to where they go, and nothing is left behind', async ({ board, page }) => {
  void board;
  await page.request.delete('/api/trash');
  for (const name of ['Alpha', 'Beta', 'Gamma']) {
    await page.request.post('/api/boards', { data: { name } });
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await expect(card(page, 'Gamma')).toBeVisible();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Options for Beta' }).click();
  await page.locator('.menu').getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('.flying')).toHaveCount(1);
  await expect(page.locator('.flying')).toHaveCount(0);
  await expect(card(page, 'Beta')).toHaveCount(0);

  await folder(page, 'Trash').click();
  await expect(card(page, 'Beta')).toBeVisible();
  await page.getByRole('button', { name: 'Empty the trash' }).click();
  await page.locator('dialog').getByRole('button', { name: 'Empty the trash' }).click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(folder(page, 'Trash')).toHaveCount(0);
  await expect(card(page, 'Alpha').first()).toBeVisible();
  await expect(page.locator('.flying')).toHaveCount(0);
});

test('changes the language and the theme, and remembers them', async ({ board, page }) => {
  void board;
  await page.goto('/');
  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/api/settings') && r.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Cambiar a español' }).click();
  await expect(page.getByRole('button', { name: 'Nueva pizarra' }).first()).toBeVisible();
  const theme = await page.locator('html').getAttribute('data-theme');
  await page.getByRole('button', { name: 'Tema claro u oscuro' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', theme);
  await saved;
  await page.reload();
  await expect(page.getByRole('button', { name: 'Nueva pizarra' }).first()).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', theme);
  await page.request.put('/api/settings', { data: { language: 'en' } });
});

test('goes back with the browser button', async ({ board, page }) => {
  await page.goto('/');
  await board.open();
  await page.goBack();
  await expect(page.locator('.library')).toBeVisible();
});

test('a board grows out of its card, and can be closed at any time', async ({ board, page }) => {
  await board.open();
  await page.request.patch(`/api/boards/${board.id}`, { data: { name: 'Growing' } });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const open = card(page, 'Growing').locator('.open');
  await open.click();
  await expect(page.locator('.editor')).toBeVisible();
  await expect(page.locator('.library')).toHaveCount(1); // still behind
  await page.keyboard.press('t'); // it can already be used
  await expect(board.button('Text')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.library')).toHaveCount(0);

  await page.getByRole('button', { name: 'Back to my boards' }).click();
  await open.click();
  await expect(page.locator('.editor')).toBeVisible();
  await page.goBack(); // without waiting
  await expect(page.locator('.editor')).toHaveCount(0);
  await expect(page.locator('.library')).toHaveCount(1);
});
