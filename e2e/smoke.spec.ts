import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Screenshots land in SCREENSHOT_DIR if set, else e2e-screenshots/ (gitignored).
const SHOT_DIR = process.env.SCREENSHOT_DIR ?? 'e2e-screenshots';
mkdirSync(SHOT_DIR, { recursive: true });
const shot = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOT_DIR, name) });

/** Read user-data counts straight from IndexedDB (persistence proof). */
async function idbCounts(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('panda-chinese');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const count = (store: string) =>
      new Promise<number>((resolve, reject) => {
        const req = db.transaction(store).objectStore(store).count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const [cards, progress, reviewLog] = await Promise.all([
      count('cards'), count('progress'), count('reviewLog'),
    ]);
    db.close();
    return { cards, progress, reviewLog };
  });
}

test('mobile smoke: L1 -> tap-define favourite -> review rating -> reload persistence', async ({ page }) => {
  // Today
  await page.goto('/#/today');
  await expect(page.getByRole('heading', { name: /PandaChinese/ })).toBeVisible();
  await expect(page.locator('nav.tabs a')).toHaveCount(5);
  await shot(page, '01-today.png');

  // Courses list
  await page.locator('nav.tabs a', { hasText: 'Courses' }).click();
  const lesson1 = page.locator('a.lesson-row', { hasText: 'Hello, nice to meet you' });
  await expect(lesson1).toBeVisible();
  await expect(lesson1.locator('.lesson-zh')).toContainText('你好');
  await shot(page, '02-courses.png');

  // Enter L1, tap 你好 token
  await lesson1.click();
  const token = page.locator('button.token.word', { hasText: '你好' }).first();
  await expect(token).toBeVisible();
  await shot(page, '03-lesson1-dialogue.png');
  await token.click();

  // Dictionary popup -> save to review
  const sheet = page.locator('.sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.dict-hanzi')).toHaveText('你好');
  await shot(page, '04-dict-popup.png');
  await sheet.getByRole('button', { name: /Save to review/ }).click();
  await expect(sheet.getByRole('button', { name: /In your review queue/ })).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toBeHidden();

  // Advance one block so lesson progress is written
  await page.getByRole('button', { name: /Continue/ }).click();

  const before = await idbCounts(page);
  expect(before.cards).toBeGreaterThanOrEqual(3); // meaning/listening/pinyin-tone
  expect(before.progress).toBeGreaterThanOrEqual(1);

  // Review: complete one rating whatever card type comes first
  await page.locator('nav.tabs a', { hasText: 'Review' }).click();
  await expect(page.locator('.review-card')).toBeVisible();
  await shot(page, '05-review.png');
  const showAnswer = page.getByRole('button', { name: 'Show answer' });
  if (await showAnswer.isVisible().catch(() => false)) {
    await showAnswer.click();
  } else if (await page.locator('.review-card .option').first().isVisible().catch(() => false)) {
    await page.locator('.review-card .option').first().click();
  }
  const againContinue = page.getByRole('button', { name: /comes back soon/ });
  if (await againContinue.isVisible().catch(() => false)) {
    await againContinue.click();
  } else {
    await page.locator('.rating-btn', { hasText: 'Good' }).click();
  }
  await expect.poll(async () => (await idbCounts(page)).reviewLog).toBeGreaterThanOrEqual(1);

  // Me page screenshot
  await page.locator('nav.tabs a', { hasText: 'Me' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await shot(page, '06-me.png');

  // Reload: IndexedDB persistence (cards, progress, rating log survive)
  await page.reload();
  await expect(page.getByRole('heading', { name: /PandaChinese/ })).toBeVisible();
  const after = await idbCounts(page);
  expect(after.cards).toBeGreaterThanOrEqual(before.cards);
  expect(after.progress).toBeGreaterThanOrEqual(1);
  expect(after.reviewLog).toBeGreaterThanOrEqual(1);

  // Favourite state survives reload too: popup shows already-saved
  // (via dictionary search; lesson resume lands on block 2, not dialogue)
  await page.goto('/#/dictionary');
  await page.locator('input.search').fill('nihao');
  await page.locator('button.vocab-row', { hasText: '你好' }).first().click();
  await expect(page.locator('.sheet').getByRole('button', { name: /In your review queue/ }))
    .toBeVisible();
});
