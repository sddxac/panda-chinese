# M2 Batch 3: Lessons 22-30 (2026-12-29)

Content version: `2026-12-29-m2-batch3`. Authored by extending
`tools/author-content.mjs` with the same `m2Lesson` DSL as batches 1-2;
re-running it plus `python3 tools/gen-audio.py --write-manifest` is
idempotent (verified zero diff) and preserves the 375 already-generated
audio manifest entries (verified byte-identical). This batch completes
the course: all 30 HSK 1 lessons are `authored` in `course.json` and
`course-plan.json`, and the union of `newWordIds` is the full 300 words.

## Lessons

| Lesson | Title | Scene | New words | Culture note (textbook-vs-native) | Bonus words (gloss only) |
|---|---|---|---|---|---|
| hsk1-22 | Position & direction 手机在哪里？ | Office, lost phone and coat | 8 | #61 外边 → 外面 (32 words) | 外面, 楼下 |
| hsk1-23 | Daily routine & meals 早上六点起床 | Monday morning routine chat | 9 | #26 早 greeting (29) | 早餐, 咖啡 (reuse) |
| hsk1-24 | School life 我学中文 | Family at school, characters | 11 | #51 读书 vs 看书 (28) | 图书馆, 作业 |
| hsk1-25 | He, she, they 他们是我的朋友 | University friends photo | 10 | #44 我们 vs 咱们 (29) | 咱们, 对象 |
| hsk1-26 | Supermarket & finding things 在超市买东西 | Supermarket run | 12 | #46 元 written vs 块 spoken (29) | 便利店, 打折 |
| hsk1-27 | And, also & giving 我和朋友去上海 | Office favour and trip plans | 7 | #56 和 vs 跟 (24) | 跟, 帮忙 |
| hsk1-28 | A little, some, half 我有点儿累 | After work, sharing dumplings | 7 | #57 有点儿 vs 一点儿 (26) | 累, 慢 |
| hsk1-29 | Time words & ordinals 你什么时候去？ | Weekend plans, live from desk | 8 | #59 日 written vs 号 spoken (28) | 下周 |
| hsk1-30 | Here, there & survival review 我在这里 | Anna travels alone to Shanghai, meets Li Ming, orders lunch | 7 | #60 这里/那里 vs 这儿/那儿 (26) | 高铁 (reuse), 谢啦 |

79 new words this batch; 300 of 300 introduced after L30. Every lesson:
dialogue (8 lines) + vocab + grammar (3 examples, 2 drills) + listening (3) +
speaking + roleplay (2 learner turns, humorous wrong choices) + writing +
quiz (5, strictly introduced words). Culture notes are the
textbook-vs-native table's suggested texts verbatim （确定/常见档）, 24-32
words each. Bonus words carry no dictId: they never enter the 300-word
list, FSRS or word audio. Anna speaks neutral non-儿化 Mandarin （这里/那里）;
Li Ming light northern colloquial, consistently （这儿/哪儿/咱们/谢啦 scene).
Sandhi marked where it matters: 不上班/不认识 (bú), 一百/一家/一千 (yì),
一个 (yí), 几点 (jí diǎn). No future-word previews were needed in this
batch: every dialogue/grammar token is introduced by its own lesson or
earlier (verified by script), and every new word appears in its lesson's
dialogue or grammar examples. L30 is the finale: Anna travels alone by
high-speed rail, finds Li Ming （哪儿/这里/这儿/那边/这边）, and orders
lunch — no new mechanics.

## Audio

No audio generated this batch. Manifest: 915 entries = 375 generated
(unchanged) + 540 planned placeholders (360 from batches 1-2 + 180 new for
L22-L30, 20 per lesson), enriched with voice/hash via
`gen-audio.py --write-manifest`. Dry-run reports 494 unique clips /
~4,895 billable characters still to synthesize across batches 1-3
(batch 3 alone: 166 unique / 1,696 characters). Known cosmetic issue
carried from batch 1: `gen-audio.py`'s summary still labels lesson clips
"hsk1 lessons 1-3" and extrapolates x10 for the 30-lesson estimate, so
that estimate now over-counts (6,252 clips); fix the
grouping/extrapolation in the final audio phase.

## Verification (measured)

- `npm run validate` (partial): OK, 34 lessons, 300 dict entries, 246 characters.
- `npm run validate:full`: OK — union of newWordIds across 30 lessons = 300,
  no repeats, every dictionary word introduced exactly once.
- `npm test`: 94/94 passed (12 files).
  Two expectations updated for content completion only:
  `tests/m12.test.ts` dry-run entry count 735 → 915;
  `tests/validate.test.ts` full mode now passes (was: fails while only
  lessons 1-3 exist).
- L1-L21 and Stage 0 lesson files changed only in `contentVersion`.
- Dictionary `introducedIn` already matched the course plan for all 300
  words; no dictionary change was needed.
- `course.json`: all 30 HSK 1 lessons `authored` with file/titleZh/canDoEn.
