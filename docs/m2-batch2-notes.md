# M2 Batch 2: Lessons 13-21 (2026-12-29)

Content version: `2026-12-29-m2-batch2`. Authored by extending
`tools/author-content.mjs` with the same `m2Lesson` DSL as batch 1;
re-running it plus `python3 tools/gen-audio.py --write-manifest` is
idempotent and preserves the 375 already-generated audio manifest entries
(verified byte-identical).

## Lessons

| Lesson | Title | Scene | New words | Culture note (textbook-vs-native) | Bonus words (gloss only) |
|---|---|---|---|---|---|
| hsk1-13 | Likes, wants & can-do 我想去上海玩 | Friday, Saturday trip plans | 10 | #35 喜欢 vs 爱 (28 words) | 没问题, 行 |
| hsk1-14 | Weather, health & rest 我生病了 | Cold rainy morning, fever | 10 | #38 看病 → 去医院/看医生 (28) | 发烧 |
| hsk1-15 | Home life 我家有猫 | At Li Ming's home, niece photo | 10 | #18 几岁 for children (30) | 小孩 |
| hsk1-16 | Asking questions 哪个是小王？ | Office, finding Teacher Wang | 9 | #42 不太清楚 softener (29) | 麻烦问一下, 清楚 |
| hsk1-17 | Saying no & small words 上海非常好 | Monday recap, bought nothing | 9 | #3 非常/太 → 超/挺 (28) | 挺, 超 |
| hsk1-18 | Describing things 我的新手机 | New phone, busy day, small cat | 9 | #11 漂亮 vs 好看 (28) | 开心 |
| hsk1-19 | Polite phrases & phone calls 喂，你好 | Phone call, dinner rescheduled | 9 | #54 不好意思 vs 对不起 (27) | 不好意思, 发微信 |
| hsk1-20 | Tech, film & music 你喜欢看电影吗？ | Evening films and songs | 12 | #47 听 vs 听见 (30) | 字幕 |
| hsk1-21 | This, that & measure words 这本书多少钱？ | Bookshop, then clothes | 10 | #45 measure words (31) | 怎么卖 |

88 new words this batch; 221 of 300 introduced after L21. Every lesson:
dialogue (8 lines) + vocab + grammar (3 examples, 2 drills) + listening (3) +
speaking + roleplay (2 learner turns, humorous wrong choices) + writing +
quiz (5, strictly introduced words). Culture notes are the
textbook-vs-native table's suggested texts verbatim （确定/常见档）, 27-31
words each. Bonus words carry no dictId: they never enter the 300-word
list, FSRS or word audio. Anna speaks neutral non-儿化 Mandarin; Li Ming
light northern colloquial, consistently. Sandhi marked where it matters:
一件 (yí jiàn), 一百/一些 (yì), 喂 answered wéi. Future words appearing in
dialogue/grammar are glossed previews marked in the English line
（两/见/学/了/看/她/漂亮/里/他/太/这个/和/书）, following the L1/batch-1
precedent; roleplay reuses only dialogue-glossed words. L19 scene note
covers 拜拜/先走了 as cognition (bonus cap kept at 2: 不好意思 + 发微信）.

## Audio

No audio generated this batch. Manifest: 735 entries = 375 generated
(unchanged) + 360 planned placeholders (180 from batch 1 + 180 new for
L13-L21, 20 per lesson), enriched with voice/hash via
`gen-audio.py --write-manifest`. Dry-run reports 328 unique clips /
~3,199 billable characters still to synthesize across batches 1-2.
Known cosmetic issue carried from batch 1: `gen-audio.py`'s summary still
labels lesson clips "hsk1 lessons 1-3" and extrapolates x10 for the
30-lesson estimate, so that estimate now over-counts; fix the
grouping/extrapolation in the final audio phase.

## Verification (measured)

- `npm run validate` (partial): OK, 25 lessons, 300 dict entries, 246 characters.
- `npm test`: 94/94 passed (12 files).
  One expectation updated: `tests/m12.test.ts` dry-run entry count
  555 → 735 (content growth only).
- L1-L12 and Stage 0 lesson files changed only in `contentVersion`.
- Dictionary `introducedIn` already matched the course plan for all 300
  words; no dictionary change was needed.
