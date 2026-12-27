import { test as base, expect } from '@playwright/test';

/** Drives a board the way a person does, and reads back what was really saved. */
export class BoardPage {
  constructor(page) {
    this.page = page;
  }

  async open(content = { version: 1, background: 'grid', pages: '', items: [] }) {
    const { page } = this;
    const response = await page.request.post('/api/boards', { data: { name: 'Test', content } });
    this.id = (await response.json()).id;
    await page.goto(`/#${this.id}`);
    await expect(page.locator('.editor')).toBeVisible();
  }

  async items() {
    await expect(this.page.locator('.status')).toHaveText('Saved');
    const response = await this.page.request.get(`/api/boards/${this.id}`);
    return (await response.json()).content.items;
  }

  /** Drag the pointer through several points. */
  async drag(start, ...points) {
    const { mouse } = this.page;
    await mouse.move(...start);
    await mouse.down();
    for (const point of points) await mouse.move(...point, { steps: 8 });
    await mouse.up();
  }

  button(name) {
    return this.page.getByRole('button', { name, exact: true });
  }

  /** Put a picture on the system clipboard, like a screenshot tool does. */
  copyScreenshot(width = 400, height = 240) {
    return this.page.evaluate(
      async ([w, h]) => {
        const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fdf3d0';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#223344';
        ctx.font = '26px sans-serif';
        ctx.fillText('x² − 5x + 6 = 0', 40, 80);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve));
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      },
      [width, height],
    );
  }
}

export const test = base.extend({
  board: async ({ page }, use) => {
    const errors = [];
    await page.request.put('/api/settings', { data: { language: 'en' } });
    page.on('pageerror', (error) => errors.push(error.stack));
    await use(new BoardPage(page));
    expect(errors).toEqual([]);
  },
});

export { expect };
