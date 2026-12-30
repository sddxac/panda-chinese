# HSK 1 Mock Exam (v0.2.0, 2026-12-30)

Three original practice papers modelled on the HSK 3.0 Level 1 format:
listening 20 + reading 20 = 40 questions, listening ~12 min, reading
20 min, 5 points per question, 200 total, 120 to pass. Not an official
paper; not affiliated with CTI / the HSK programme (stated in-app).
Real-exam picture items are text options here (stated in-app).

## Content

- Source data: `tools/mock-data/paper{1,2,3}.mjs` (compact tuples).
- `node tools/author-mock-exams.mjs` tokenizes against the 300-word
  dictionary (greedy longest match) and writes `content/mock-exams.json`
  plus listening-audio placeholders in `content/audio/manifest.json`.
- Vocabulary closure is enforced twice: the authoring script throws on
  any out-of-list text, and `tools/validate-content.ts` re-checks every
  token (dictId in the 300 list, or whitelisted proper noun
  Anna / 李明 / 上海 / 英国）, answer keys, option uniqueness, kind order,
  focus-word uniqueness per paper, audio manifest text/speaker match,
  and no duplicate listening sentences across papers. Bonus colloquial
  words never appear in exam items.
- Question mix per paper — listening: 5 true/false, 5 choose-the-reply,
  5 short dialogue, 5 statement comprehension; reading: 5 fill-the-blank,
  5 Q&A matching, 5 true/false, 5 short-text comprehension. Reading
  shows pinyin over characters like the real paper.
- Audio: 75 new clips (dual voices, Anna female / 李明 male; dialogue
  questions play line-by-line in sequence). 74 unique syntheses via the
  existing Azure S0 pipeline, 1 hash-cache dedupe hit, 0 failures.
  Total bundled audio 990 clips (915 course + 75 mock).

## Behaviour / contracts

- Entry: card on Today and at the bottom of Courses (`#/mock`); the
  five-tab navigation is unchanged.
- Section timers lock listening once reading starts; timeouts advance /
  auto-submit. Flag, skip, question grid and next-unanswered work inside
  a section. No right/wrong feedback until submit. Listening audio is
  capped at 2 plays per question; transcripts appear only in review.
- History (best/latest/attempts per paper) is stored in the existing
  IndexedDB `meta` store under `mockExamHistory` (capped at 50). No new
  store and no backup-version bump: backups already carry `meta`, and
  `src/data/backup.ts` strictly validates that value when present.
  Pre-feature backups without the key import unchanged (existing
  meta-merge semantics keep current history).
- Wrong/unanswered questions feed the mistake book via `recordWrong`
  (kind `mock-exam-listening` / `mock-exam-reading`, one focus word per
  question, unique within a paper). FSRS cards are deliberately NOT
  rated Again and no cards are created, so an exam cannot consume the
  daily new-word quota or queue unstudied words.
- Lessons L1–L30 and the sealed lesson engine are untouched.

## Verification (2026-12-30)

- `npm run validate` + `npm run validate:full`: OK (3 mock papers).
- Unit tests 109/109 (15 new in `tests/mock-exam.test.ts`: scoring and
  120 pass boundary, 2-play rule, section clock, history parse/cap/
  best-latest, backup round-trip + malformed-history rejection,
  mistake-book integration without FSRS side effects).
- Playwright 390x844 E2E 2/2, including a full mock-exam run
  (enter → answer 40 → submit → score + transcript review → history).
- Direct APK 13,135,824 bytes, play AAB 11,687,010 bytes, both
  containing 990 mp3 (75 mock). Version 0.2.0 / versionCode 2.

## Post-v0.2.0 review fixes (v0.2.1, 2026-12-30)

External review of 7893d48→62d15eb (2 Major, 6 Minor; all verified
against the code before fixing):

- Major 1 — accidental exit discarded the paper: an exam-in-progress
  guard (`setExamGuard` in `src/engine/mock-exam.ts`) is registered
  only during the exam phase. Hardware back then opens the page's
  Quit-exam confirmation instead of navigating, and the bottom tab
  bar is disabled for the duration. List/intro/result navigation is
  unchanged. Session-storage resume was deliberately NOT added: the
  guard removes the accidental-loss path, and restoring a half-sat
  paper across process death would need careful timer/play-limit
  semantics to avoid becoming a way to reset either — revisit only
  if real users lose papers to process death.
- Major 2 — mistake-book flooding: submit now records only studied
  focus words (an FSRS card exists) that were actually answered;
  unanswered/unstudied stay in the results review only. Studied +
  correct calls `recordCorrect`, so exam success clears streaks.
  Still no FSRS Again rating and no card creation (quota-safe).
- Minor 1 — history overwrite: submit re-reads stored history and
  appends; malformed stored history is never overwritten.
- Minor 2 — KNOWN, DEFERRED: one malformed history entry rejects a
  whole backup import (`parseMockHistory` is all-or-nothing). Before
  adding HSK 2 papers, decide the `paperId` format and score limits
  for higher levels and whether bad entries are dropped or the
  backup is rejected. No design change in v0.2.1.
- Minor 3 — failed plays no longer consume the 2-play limit: the
  player reports actual start (`onStarted`: file play() resolved,
  native `__clipStarted` after `MediaPlayer.start()`, TTS `onstart`)
  and the exam counts from that.
- Minor 4 — `audio/manifest.json` joined the PWA precache SHELL so
  the player knows every clip offline. The 990 mp3s (~14MB) stay
  runtime-cached on first play; precaching all audio would make
  every first web visit download the whole library. Android is
  unaffected (audio is bundled).
- Minor 5 — CI now runs `npm run validate:full` (300-word closure
  enforced on every commit, not just locally).
- Minor 6 — exam-content load failure shows an error state with
  Retry instead of perpetual "Loading…"; a stopped listening line
  resolves as soon as the player generation changes instead of
  waiting out the 30s backstop. Deliberate choice, documented: if
  the listening timer expires while the app is backgrounded, the
  reading section starts with a fresh 20 minutes (the section clock
  is deadline-based, so backgrounding cannot extend listening; the
  fresh reading allowance is accepted leniency for a practice exam).

## Post-v0.2.1 review fixes (v0.2.2, 2026-12-30)

External re-review of the v0.2.1 fix commit confirmed all previous
items Fixed and raised 5 new Minors (none blocking release); all
fixed in v0.2.2:

- Minor 1 — audio started-callback leak: `startedCallbacks` entries
  for native clips stopped/superseded before starting were never
  removed. `play()` and `stop()` now clear the map (only the
  current clip's callback matters); onStarted counting semantics
  unchanged.
- Minor 2 — web browser back still discarded the exam: the guard
  covered hardware back and the tab bar, but browser back /
  Chrome back-gesture changes the URL directly. App's hashchange
  handler now pulls the URL back to `#/mock` and opens the Quit
  confirmation while an exam is in progress (no hashchange loop:
  the pulled-back hash falls through to normal handling; choosing
  Quit clears the guard first, so leaving then works).
- Minor 3 — Retry after a failed exam-content load: some browsers
  cache a failed dynamic `import()` and keep returning the same
  failure. A second Retry now falls back to `location.reload()`.
  Web-only; in the APK the file is local.
- Minor 4 — lucky guesses could clear mistakes: true/false items
  are 50/50, so two correct exam answers resolved an entry. Design
  change: the exam only records mistakes, never clears them
  (`recordCorrect` removed from `applyMockMistakes`; this
  supersedes the v0.2.1 "exam success clears streaks" behaviour).
  Clearing stays with review and in-lesson quizzes, where
  correctness is demonstrated repeatedly; exam-created entries
  clear through those paths like any other.
- Minor 5 — a skipped history save (malformed stored history) was
  silent: the results page now shows "This attempt couldn't be
  saved to history."
- Test hygiene: mock-submit test card IDs now use the real
  `dictId:skill` format (was `dictId-meaning`).
