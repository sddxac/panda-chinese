// Authoring script for the HSK 1 mock exams (3 papers x 40 questions).
// Source data: tools/mock-data/paper{1,2,3}.mjs (original questions).
// Generates content/mock-exams.json (tokenized, pinyin from the 300-word
// dictionary) and adds listening-audio entries to
// content/audio/manifest.json (placeholders until gen-audio.py runs).
// Vocabulary closure is enforced here AND in tools/validate-content.ts:
// every token must be a 300-list word, a whitelisted proper noun
// (Anna / 李明 / 上海 / 英国 / 中国), punctuation, or the ____ blank.
// Run: node tools/author-mock-exams.mjs  (then npm run validate)
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import paper1 from './mock-data/paper1.mjs';
import paper2 from './mock-data/paper2.mjs';
import paper3 from './mock-data/paper3.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dict = JSON.parse(readFileSync(join(root, 'content/dict/hsk1-dict.json'), 'utf8')).entries;
const byHanzi = new Map();
for (const e of dict) {
  if (!byHanzi.has(e.hanzi)) byHanzi.set(e.hanzi, []);
  byHanzi.get(e.hanzi).push(e);
}
// Same-hanzi entries are distinct words （点/店 etc. differ by hanzi, so the
// only real collisions are none in this list); fail loudly if that changes.
for (const [hz, hits] of byHanzi) {
  if (hits.length > 1) throw new Error(`ambiguous hanzi in dict: ${hz}`);
}
const PROPER = {
  Anna: { pinyin: 'Anna', gloss: 'Anna (name)' },
  '李明': { pinyin: 'Lǐ Míng', gloss: 'Li Ming (name)' },
  '上海': { pinyin: 'Shànghǎi', gloss: 'Shanghai' },
  '英国': { pinyin: 'Yīngguó', gloss: 'the UK' },
  '中国': null, // in the 300 list; handled as a dict word
};
const MAXLEN = Math.max(...[...byHanzi.keys()].map((s) => s.length), 4); // 'Anna'
const TONE_MARKS = { ā: 1, á: 2, ǎ: 3, à: 4, ē: 1, é: 2, ě: 3, è: 4, ī: 1, í: 2, ǐ: 3, ì: 4, ō: 1, ó: 2, ǒ: 3, ò: 4, ū: 1, ú: 2, ǔ: 3, ù: 4, ǖ: 1, ǘ: 2, ǚ: 3, ǜ: 4 };
function firstTone(pinyin) {
  for (const ch of pinyin) if (TONE_MARKS[ch]) return TONE_MARKS[ch];
  return 0;
}

/** Greedy longest-match tokenizer against the 300-word list. */
export function tokenize(zh, where) {
  const tokens = [];
  let i = 0;
  while (i < zh.length) {
    if (zh.startsWith('____', i)) {
      tokens.push({ t: '____', tone: [] });
      i += 4;
      continue;
    }
    const ch = zh[i];
    if ('，。？！、：；“”‘’·…'.includes(ch)) {
      tokens.push({ t: ch, tone: [] });
      i += 1;
      continue;
    }
    let matched = null;
    for (let len = Math.min(MAXLEN, zh.length - i); len >= 1; len--) {
      const cand = zh.slice(i, i + len);
      if (PROPER[cand]) { matched = { proper: cand }; break; }
      const hits = byHanzi.get(cand);
      if (hits) { matched = { entry: hits[0] }; break; }
    }
    if (!matched) {
      throw new Error(`${where}: "${zh}" contains out-of-list text at "${zh.slice(i)}"`);
    }
    if (matched.proper) {
      const p = PROPER[matched.proper];
      tokens.push({ t: matched.proper, pinyin: p.pinyin, gloss: p.gloss, tone: [firstTone(p.pinyin)] });
      i += matched.proper.length;
    } else {
      const e = matched.entry;
      tokens.push({
        t: e.hanzi, dictId: e.dictId, pinyin: e.pinyin,
        gloss: e.senses[0], tone: [firstTone(e.pinyin)],
      });
      i += e.hanzi.length;
    }
  }
  if (tokens.map((t) => t.t).join('') !== zh) throw new Error(`${where}: token concat mismatch for ${zh}`);
  return tokens;
}

const sent = (zh, where) => ({ zh, tokens: tokenize(zh, where) });

function buildPaper(paperNo, rows) {
  if (rows.length !== 40) throw new Error(`paper${paperNo}: expected 40 questions, got ${rows.length}`);
  const usedFocus = new Set();
  const pickFocus = (candidateSentences, where) => {
    // Focus word for the mistake book: prefer a 2+ char content word that
    // is not already the focus of another question in this paper.
    const ids = [];
    for (const s of candidateSentences) {
      for (const t of s.tokens) if (t.dictId) ids.push(t);
    }
    const pick = ids.find((t) => t.t.length >= 2 && !usedFocus.has(t.dictId))
      ?? ids.find((t) => !usedFocus.has(t.dictId))
      ?? ids[0];
    if (!pick) throw new Error(`${where}: no focus word available`);
    usedFocus.add(pick.dictId);
    return pick.dictId;
  };

  const questions = rows.map((row, idx) => {
    const n = idx + 1;
    const section = n <= 20 ? 'listening' : 'reading';
    const id = `mock-p${paperNo}-q${String(n).padStart(2, '0')}`;
    const [kind] = row;
    const base = { id, number: n, section, kind };
    if (kind === 'ltf') {
      const [, speaker, audioZh, shownZh, answerBool, explainEn] = row;
      const audio = [{ speaker, audioId: `aud-mock-p${paperNo}-l${String(n).padStart(2, '0')}`, ...sent(audioZh, id) }];
      const shown = sent(shownZh, id);
      const options = [sent('对', id), sent('不对', id)];
      return {
        ...base, promptEn: 'Listen, then judge: is the sentence below true?',
        audio, shown, options, answerIndex: answerBool ? 0 : 1, explainEn,
        focusDictId: pickFocus([shown, ...audio], id),
      };
    }
    if (kind === 'lreply') {
      const [, speaker, audioZh, optionZhs, answerIndex, explainEn] = row;
      const audio = [{ speaker, audioId: `aud-mock-p${paperNo}-l${String(n).padStart(2, '0')}`, ...sent(audioZh, id) }];
      const options = optionZhs.map((z) => sent(z, id));
      return {
        ...base, promptEn: 'Listen to the question and choose the best reply.',
        audio, options, answerIndex, explainEn,
        focusDictId: pickFocus([options[answerIndex], ...audio], id),
      };
    }
    if (kind === 'ldlg' || kind === 'lstmt') {
      const [, lines, questionZh, optionZhs, answerIndex, explainEn] = row;
      const audio = lines.map(([speaker, zh], li) => ({
        speaker,
        audioId: `aud-mock-p${paperNo}-l${String(n).padStart(2, '0')}${lines.length > 1 ? String.fromCharCode(97 + li) : ''}`,
        ...sent(zh, id),
      }));
      const shown = sent(questionZh, id);
      const options = optionZhs.map((z) => sent(z, id));
      return {
        ...base,
        promptEn: kind === 'ldlg'
          ? 'Listen to the dialogue and answer the question.'
          : 'Listen and answer the question.',
        audio, shown, options, answerIndex, explainEn,
        focusDictId: pickFocus([options[answerIndex], shown, ...audio], id),
      };
    }
    if (kind === 'rfill') {
      const [, stemZh, optionZhs, answerIndex, explainEn] = row;
      const shown = sent(stemZh, id);
      const options = optionZhs.map((z) => sent(z, id));
      return {
        ...base, promptEn: 'Choose the word that completes the sentence.',
        shown, options, answerIndex, explainEn,
        focusDictId: pickFocus([options[answerIndex], shown], id),
      };
    }
    if (kind === 'rqa') {
      const [, questionZh, optionZhs, answerIndex, explainEn] = row;
      const shown = sent(questionZh, id);
      const options = optionZhs.map((z) => sent(z, id));
      return {
        ...base, promptEn: 'Choose the best answer to the question.',
        shown, options, answerIndex, explainEn,
        focusDictId: pickFocus([options[answerIndex], shown], id),
      };
    }
    if (kind === 'rtf') {
      const [, passageZh, statementZh, answerBool, explainEn] = row;
      const shown = sent(passageZh, id);
      const statement = sent(statementZh, id);
      const options = [sent('对', id), sent('不对', id)];
      return {
        ...base, promptEn: 'Read, then judge: is the second sentence true?',
        shown, statement, options, answerIndex: answerBool ? 0 : 1, explainEn,
        focusDictId: pickFocus([statement, shown], id),
      };
    }
    if (kind === 'rcomp') {
      const [, passageZh, questionZh, optionZhs, answerIndex, explainEn] = row;
      const shown = sent(passageZh, id);
      const question = sent(questionZh, id);
      const options = optionZhs.map((z) => sent(z, id));
      return {
        ...base, promptEn: 'Read the text and answer the question.',
        shown, question, options, answerIndex, explainEn,
        focusDictId: pickFocus([options[answerIndex], question, shown], id),
      };
    }
    throw new Error(`${id}: unknown kind ${kind}`);
  });

  return {
    paperId: `mock-${paperNo}`,
    titleEn: `Mock Exam ${paperNo}`,
    listeningMinutes: 12,
    readingMinutes: 20,
    questions,
  };
}

const papers = [buildPaper(1, paper1), buildPaper(2, paper2), buildPaper(3, paper3)];

// No duplicate listening sentences anywhere (papers must feel distinct).
const seenAudio = new Map();
for (const p of papers) {
  for (const q of p.questions) {
    for (const line of q.audio ?? []) {
      if (seenAudio.has(line.zh)) {
        throw new Error(`duplicate listening sentence "${line.zh}" in ${q.id} and ${seenAudio.get(line.zh)}`);
      }
      seenAudio.set(line.zh, q.id);
    }
  }
}

const out = {
  schemaVersion: 1,
  contentVersion: '2026-12-30-mock-v1',
  formatNoteEn:
    'Modelled on the HSK 3.0 Level 1 format (listening 20 + reading 20, ' +
    '200 points, 120 to pass). Original practice questions; not an ' +
    'official paper. The real exam uses pictures for some listening ' +
    'items; here those are text options instead.',
  papers,
};
writeFileSync(join(root, 'content/mock-exams.json'), JSON.stringify(out, null, 1) + '\n', 'utf8');

// Listening audio placeholders in the manifest (gen-audio.py fills them).
const manifestPath = join(root, 'content/audio/manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
let added = 0;
for (const p of papers) {
  for (const q of p.questions) {
    for (const line of q.audio ?? []) {
      const existing = manifest.entries[line.audioId];
      if (!existing) {
        manifest.entries[line.audioId] = {
          text: line.zh, speaker: line.speaker, status: 'planned', file: null,
        };
        added += 1;
      } else if (existing.text !== line.zh || existing.speaker !== line.speaker) {
        // Text/speaker changed: reset so gen-audio regenerates this clip.
        manifest.entries[line.audioId] = {
          text: line.zh, speaker: line.speaker, status: 'planned', file: null,
        };
        added += 1;
      }
    }
  }
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n', 'utf8');
const clipCount = papers.flatMap((p) => p.questions).flatMap((q) => q.audio ?? []).length;
console.log(`mock-exams.json: ${papers.length} papers, ${papers.length * 40} questions, ${clipCount} listening clips (${added} manifest entries added/reset)`);
