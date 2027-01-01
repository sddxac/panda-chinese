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
  await expect(page.getByRole('heading', { name: /PandaDuo/ })).toBeVisible();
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
  await expect(page.getByRole('heading', { name: /PandaDuo/ })).toBeVisible();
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

test('mock exam: enter from courses, answer, submit, see score', async ({ page }) => {
  await page.goto('/#/courses');
  await page.getByRole('link', { name: /Open mock exams/ }).click();
  await expect(page.getByRole('heading', { name: /HSK 1 Mock Exam/ })).toBeVisible();
  await expect(page.getByText(/not affiliated with CTI/)).toBeVisible();
  await shot(page, '07-mock-list.png');

  await page.getByRole('button', { name: 'Start Mock Exam 1' }).click();
  await expect(page.getByText(/before you start/)).toBeVisible();
  await page.getByRole('button', { name: 'Begin exam' }).click();

  // Listening Q1: play button shows the 2-play rule, transcript hidden.
  await expect(page.getByText(/Question 1\/40/)).toBeVisible();

  // Major 1: tab bar inert during the exam; hardware back opens the
  // quit confirmation instead of discarding the paper.
  await expect(page.locator('nav.tabs a.disabled')).toHaveCount(5);
  await page.locator('nav.tabs a[aria-label="Today"]').click({ force: true });
  await expect(page.getByText(/Question 1\/40/)).toBeVisible();
  await page.evaluate(() => (window as any).__back());
  await expect(page.getByText(/Quit without submitting/)).toBeVisible();
  await page.getByRole('button', { name: 'Stay' }).click();
  await expect(page.getByText(/Question 1\/40/)).toBeVisible();

  // v0.2.2 Minor 2 (web): browser back / back-gesture changes the
  // hash directly — it must be pulled back to the exam with the
  // quit confirmation, not discard the paper.
  await page.evaluate(() => { location.hash = '#/today'; });
  await expect(page.getByText(/Quit without submitting/)).toBeVisible();
  await expect(page.getByText(/Question 1\/40/)).toBeVisible();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/mock');
  await page.getByRole('button', { name: 'Stay' }).click();
  await expect(page.getByText(/Question 1\/40/)).toBeVisible();

  // Choosing Quit releases the guard: normal navigation works again.
  await page.evaluate(() => { location.hash = '#/today'; });
  await expect(page.getByText(/Quit without submitting/)).toBeVisible();
  await page.getByRole('button', { name: 'Quit exam' }).click();
  await expect(page.getByRole('heading', { name: /HSK 1 Mock Exam/ })).toBeVisible();
  await expect(page.locator('nav.tabs a.disabled')).toHaveCount(0);
  await page.locator('nav.tabs a[aria-label="Today"]').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/today');
  await page.goto('/#/courses');
  await page.getByRole('link', { name: /Open mock exams/ }).click();
  await page.getByRole('button', { name: 'Start Mock Exam 1' }).click();
  await page.getByRole('button', { name: 'Begin exam' }).click();
  await expect(page.getByText(/Question 1\/40/)).toBeVisible();

  await expect(page.getByRole('button', { name: /Play audio \(0\/2\)/ })).toBeVisible();
  await expect(page.locator('.exam-transcript')).toHaveCount(0);
  await shot(page, '08-mock-listening.png');

  const answerCurrent = async () => {
    await page.locator('button.mock-option').first().click();
  };
  // Listening 1-20 (flag one on the way), then finish the section.
  for (let q = 1; q <= 20; q++) {
    await expect(page.getByText(new RegExp(`Question ${q}/40`))).toBeVisible();
    if (q === 3) await page.getByRole('button', { name: 'Flag', exact: true }).click();
    await answerCurrent();
    if (q < 20) await page.getByRole('button', { name: 'Next →' }).click();
  }
  await page.getByRole('button', { name: /Finish listening/ }).click();
  await page.getByRole('button', { name: 'Start reading' }).click();

  // Reading 21-40 with pinyin over characters.
  await expect(page.getByText(/Question 21\/40/)).toBeVisible();
  await expect(page.locator('.exam-py').first()).toBeVisible();
  await shot(page, '09-mock-reading.png');
  for (let q = 21; q <= 40; q++) {
    await expect(page.getByText(new RegExp(`Question ${q}/40`))).toBeVisible();
    await answerCurrent();
    if (q < 40) await page.getByRole('button', { name: 'Next →' }).click();
  }
  await page.getByRole('button', { name: 'Submit exam' }).click();
  await page.getByRole('button', { name: 'Confirm submit' }).click();

  // Score report + per-question review with transcript now visible.
  await expect(page.getByRole('heading', { name: /Mock Exam 1 — \d+\/200/ })).toBeVisible();
  await expect(page.locator('nav.tabs a.disabled')).toHaveCount(0);
  await expect(page.getByText(/Listening \d+\/100/)).toBeVisible();
  await expect(page.locator('.exam-transcript').first()).toContainText('明天');
  await shot(page, '10-mock-result.png');

  // History persisted: back on the list, Mock Exam 1 shows an attempt.
  await page.getByRole('button', { name: 'All mock exams' }).click();
  await expect(page.getByText(/best \d+\/200 · latest \d+\/200 \(1 attempt\)/)).toBeVisible();
});

test('v0.3.0 bonus dialogues, tone drill and word voice setting', async ({ page }) => {
  await page.goto('/#/courses');
  await expect(page.getByRole('heading', { name: /Bonus Dialogues/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Tone Drill/ })).toBeVisible();

  await page.getByRole('link', { name: /Open bonus dialogues/ }).click();
  await expect(page.locator('a.lesson-row')).toHaveCount(18);
  await page.locator('a.lesson-row', { hasText: 'Ordering at a restaurant' }).click();
  await expect(page.getByText('你好，我们两个人，有位子吗？')).toBeVisible();
  await expect(page.getByText(/Play the whole conversation/)).toBeVisible();
  await expect(page.locator('.bonus-line .play-btn').first()).toBeVisible();
  await shot(page, '11-bonus-dialogue.png');

  // Regression: list/detail reuse one component instance, so leaving
  // the detail must stop playback (not just unmounting). Play the
  // ~20s full read, go back to the list, re-enter: the button must
  // be back to ▶ / "Play audio", not still ■ / "Playing".
  const fullPlay = page.locator('.bonus-full .play-btn');
  await fullPlay.click();
  await expect(fullPlay).toHaveAttribute('aria-label', 'Playing');
  await page.getByRole('link', { name: /All dialogues/ }).click();
  await expect(page.locator('a.lesson-row')).toHaveCount(18);
  await page.locator('a.lesson-row', { hasText: 'Ordering at a restaurant' }).click();
  await expect(page.locator('.bonus-full .play-btn'))
    .toHaveAttribute('aria-label', 'Play audio');
  await expect(page.locator('.bonus-full .play-btn')).toHaveText('▶');

  await page.goto('/#/drill');
  await expect(page.getByRole('heading', { name: /Four tones/ })).toBeVisible();
  await expect(page.locator('.drill-row')).toHaveCount(77);
  await expect(page.locator('.drill-row .play-btn').first()).toBeVisible();
  // Female/male buttons carry distinct accessible names.
  await expect(page.getByRole('button', { name: 'Play female voice for 妈' }))
    .toBeVisible();
  await expect(page.getByRole('button', { name: 'Play male voice for 妈' }))
    .toBeVisible();
  await expect(page.getByRole('button', { name: 'Play audio', exact: true }))
    .toHaveCount(0);
  await shot(page, '12-tone-drill.png');

  await page.goto('/#/me');
  const voice = page.locator('select').first();
  await expect(voice).toHaveValue('female');
  await voice.selectOption('male');
  await page.reload();
  await expect(page.locator('select').first()).toHaveValue('male');
});

test('native inset vars lift the tab bar clear of the system nav bar', async ({ page }) => {
  // Regression: on the Realme GT6 (3-button nav) the fixed tab bar slid
  // under the system navigation bar because env() is 0 in Android
  // WebView and the shell only listened for insets on targetSdk>=35.
  // The shell now injects --native-inset-bottom; simulate that here.
  await page.goto('/#/today');
  const nav = page.locator('nav.tabs');
  await expect(nav).toBeVisible();
  const before = await nav.evaluate((el) => el.getBoundingClientRect().height);
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--native-inset-bottom', '48px');
    document.documentElement.style.setProperty('--native-inset-top', '24px');
  });
  const after = await nav.evaluate((el) => ({
    height: el.getBoundingClientRect().height,
    paddingBottom: getComputedStyle(el).paddingBottom,
  }));
  expect(after.paddingBottom).toBe('48px');
  expect(after.height).toBeCloseTo(before + 48, 0);
  // Tab labels must end at least 48px above the viewport bottom.
  const labelBottom = await page.locator('nav.tabs a .tab-label').first()
    .evaluate((el) => el.getBoundingClientRect().bottom);
  const viewportH = page.viewportSize()!.height;
  expect(viewportH - labelBottom).toBeGreaterThanOrEqual(48);
  // Header gains the top inset too.
  const headerPad = await page.locator('header')
    .evaluate((el) => getComputedStyle(el).paddingTop);
  expect(headerPad).toBe('52px'); // 28 base + 24 injected
});

test('roleplay NPC auto-play is owned by its visible controls (review7 #4)', async ({ page }) => {
  // Hold mp3 responses briefly so the auto-play clip stays in the
  // playing state while we assert on the controls.
  await page.route('**/audio/*.mp3', async (route) => {
    await new Promise((r) => setTimeout(r, 2500));
    await route.continue().catch(() => {});
  });
  await page.goto('/#/courses');
  await page.locator('a.lesson-row', { hasText: 'Hello, nice to meet you' }).click();
  // dialogue -> vocab -> grammar -> listening -> speaking -> roleplay
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: /Continue/ }).click();
  }
  await expect(page.getByRole('button', { name: /Your turn/ })).toBeVisible();
  // Auto-play started on entering the NPC turn: the visible control
  // must show Stop (aria-label Playing), not Play.
  const playBtn = page.locator('.bubble .play-btn').first();
  await expect(playBtn).toHaveAttribute('aria-label', 'Playing');
  await expect(playBtn).toHaveText('■');
  // Slow toggle retunes the ongoing auto-play clip.
  const slow = page.getByRole('button', { name: 'Toggle slow playback' }).first();
  await slow.click();
  await expect(slow).toHaveText('0.75x ✓');
  await expect(playBtn).toHaveAttribute('aria-label', 'Playing');
  // Stop actually stops it.
  await playBtn.click();
  await expect(playBtn).toHaveAttribute('aria-label', 'Play audio');
  await expect(playBtn).toHaveText('▶');
});
