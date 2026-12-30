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
