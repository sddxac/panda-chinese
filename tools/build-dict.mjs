// Build content/dict/hsk1-dict.json + characters.json from the upstream
// hsk3-vocabulary dataset (itsyujay/hsk3-vocabulary, data CC BY 4.0).
// Usage: node tools/build-dict.mjs [wordsJson] [charsJson]
// Defaults read the downloaded upstream files from /tmp/hsk3/.
import { readFileSync, writeFileSync } from 'node:fs';

const wordsPath = process.argv[2] ?? '/tmp/hsk3/level1.json';
const charsPath = process.argv[3] ?? '/tmp/hsk3/chars.json';
const words = JSON.parse(readFileSync(wordsPath, 'utf8'));
const chars = JSON.parse(readFileSync(charsPath, 'utf8'));

const SOURCE = {
  dataset: 'hsk3-vocabulary by Yujay',
  url: 'github.com/itsyujay/hsk3-vocabulary',
  dataVersion: '2026.11.7',
  license: 'CC BY 4.0',
  credit: 'HSK 3.0 word data: hsk3-vocabulary by Yujay (hanzidrill.com/open-data), CC BY 4.0.',
  syllabus: 'HSK 3.0 exam syllabus (2025), Center for Language Education and Cooperation',
};

const slugBase = (w) => w.pinyin_numbered.replace(/[^a-z]/gi, '').toLowerCase();
const used = new Map();
function dictIdFor(w) {
  const base = `w-${slugBase(w)}`;
  const n = (used.get(base) ?? 0) + 1;
  used.set(base, n);
  return n === 1 ? base : `${base}-${n}`;
}

const entries = words.map((w) => ({
  dictId: dictIdFor(w),
  syllabusNo: w.no,
  hanzi: w.hanzi,
  pinyin: w.pinyin,
  pinyinPlain: slugBase(w),
  pos: (w.pos_en ?? []).join(', '),
  senses: w.en.split(';').map((s) => s.trim()).filter(Boolean),
  hskLevel: 1,
  hskStandard: 'HSK3.0-2025',
  characters: w.chars,
  exampleZh: w.example_zh ?? null,
  exampleEn: w.example_en ?? null,
  audioId: null,
  introducedIn: null, // assigned when lessons are authored (M1.1+)
}));

const singleCharSense = new Map(
  entries.filter((e) => e.characters.length === 1).map((e) => [e.hanzi, e.senses[0]]),
);
const characters = chars
  .filter((c) => c.char_level === '一级')
  .map((c) => ({
    char: c.char,
    pinyin: c.pinyin,
    radical: c.radical ?? null,
    components: c.components ?? [],
    meaningHint: singleCharSense.get(c.char) ?? null,
    strokeCount: c.stroke_count ?? null,
    // Merged stroke file, Unicode-hex key. ASCII only (no Chinese filenames).
    strokesRef: `hsk1-strokes.json#u${c.char.codePointAt(0).toString(16)}`,
    // Writing list: 100 chars shared by bands 1-2, filed under band 2 upstream.
    isWritingChar: c.writing_level === '二级',
    hskLevel: 1,
  }));

const stamp = { schemaVersion: 1, contentVersion: '2026-12-29', source: SOURCE };
writeFileSync(new URL('../content/dict/hsk1-dict.json', import.meta.url),
  JSON.stringify({ ...stamp, entries }, null, 1) + '\n');
writeFileSync(new URL('../content/dict/characters.json', import.meta.url),
  JSON.stringify({ ...stamp, characters }, null, 1) + '\n');
console.log(`dict entries: ${entries.length}, characters: ${characters.length}, ` +
  `writing chars in set: ${characters.filter((c) => c.isWritingChar).length}`);
