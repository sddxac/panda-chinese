# M2 Batch 1: Lessons 4-12 (2026-12-29)

Content version: `2026-12-29-m2-batch1`. Authored via `tools/author-content.mjs`
(compact `m2Lesson` DSL expanding to the L1-L3 block structure; re-running it
plus `python3 tools/gen-audio.py --write-manifest` is idempotent and preserves
the 375 already-generated audio manifest entries).

## Lessons

| Lesson | Title | Scene | New words | Culture note | Bonus words (gloss only) |
|---|---|---|---|---|---|
| hsk1-04 | Where are you from? 你是哪国人？ | Office kitchen, origins | 10 | 汉语 vs 中文 | 英国 |
| hsk1-05 | Days & dates 今天星期几？ | Office calendar, Fri 5 Dec | 11 | 星期 → 周/礼拜 | 周末 |
| hsk1-06 | What time is it? 现在几点？ | Fixing an afternoon meeting | 11 | Time runs big to small | 咖啡 (reuse from L1) |
| hsk1-07 | Food & drink basics 来一杯茶 | Noodle place lunch | 11 | 做饭 / 点外卖 | 杯, 点外卖 |
| hsk1-08 | Restaurant & shopping 这个多少钱？ | Small shop, then lunch plans | 11 | 饭店 vs 餐厅/出去吃 | 出去吃, 餐厅 |
| hsk1-09 | Getting around 坐高铁去上海 | Shanghai day trip | 10 | 打车 / 网约车 | 高铁, 打车 |
| hsk1-10 | Places around town 学校和医院 | Anna's flat & neighbourhood | 8 | 厕所 vs 卫生间 | 厕所, 旁边 |
| hsk1-11 | People in your life 大家好 | Team dinner introductions | 11 | 老师 as respectful address | 称呼 （英国 reuse) |
| hsk1-12 | Work & study 上班和上课 | Work by day, Chinese by night | 10 | 学习 vs 学中文 | 加班 |

93 new words this batch; 133 of 300 introduced after L12. Every lesson:
dialogue (8 lines) + vocab + grammar (3 examples, 2 drills) + listening (3) +
speaking + roleplay (2 learner turns, humorous wrong choices) + writing +
quiz (5, strictly introduced words). Culture notes 27-33 words each.
Bonus words carry no dictId: they never enter the 300-word list, FSRS or
word audio. Anna speaks neutral non-儿化 Mandarin; Li Ming light northern
colloquial, consistently. Sandhi marked where it matters: 不是/不贵/不上班
(bú), 一个/一杯/一年 (yí/yì), 几点 (jí diǎn).

## Audio

No audio generated this batch. Manifest: 555 entries = 375 generated
(unchanged) + 180 planned placeholders for L4-L12 (20 per lesson), enriched
with voice/hash via `gen-audio.py --write-manifest`. Dry-run reports 162
unique clips / ~1,571 billable characters still to synthesize for this batch.
Note: `gen-audio.py`'s summary still labels lesson clips "hsk1 lessons 1-3"
and extrapolates x10 for the 30-lesson estimate, so that estimate now
over-counts; fix the grouping/extrapolation in the final audio phase.

## Verification (measured)

- `npm run validate` (partial): OK, 16 lessons, 300 dict entries, 246 characters.
- `npm test`: 94/94 passed (12 files). One expectation updated:
  `tests/m12.test.ts` dry-run entry count 375 → 555 (content growth only).
- L1-L3 and Stage 0 lesson files changed only in `contentVersion`.
- Dictionary `introducedIn` already matched the course plan for all 300
  words; no dictionary change was needed.
