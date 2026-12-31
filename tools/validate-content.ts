// Content validator: JSON Schema + cross-reference checks.
// Partial mode (M1): only checks lessons that exist (references, token
// concatenation, no above-level words in quiz/roleplay).
// Full mode (M2): additionally requires the union of newWordIds across
// all 30 HSK 1 lessons to equal the 300-word dictionary, no repeats.
import Ajv2020 from 'ajv/dist/2020.js';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ContentBundle {
  lessons: any[];
  dictEntries: any[];
  characters: any[];
  audioManifest: Record<string, unknown>;
  coursePlan?: any;
  mockExams?: any;
  bonusDialogues?: any;
  toneDrill?: any;
  wordAudioMale?: any;
}
export interface ValidateOptions { partial: boolean; expectedWordCount?: number }

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

function collectSentences(lesson: any): any[] {
  const out: any[] = [];
  for (const b of lesson.blocks ?? []) {
    out.push(...(b.sentences ?? []), ...(b.examples ?? []));
    for (const para of b.paragraphs ?? []) out.push(...para);
    for (const item of b.items ?? []) if (item.sentence) out.push(item.sentence);
    for (const node of b.nodes ?? []) {
      if (node.sentence) out.push(node.sentence);
      for (const c of node.choices ?? []) out.push(c.sentence);
    }
  }
  return out;
}

export function validateContent(bundle: ContentBundle, opts: ValidateOptions): string[] {
  const errors: string[] = [];
  const ajv = new Ajv2020({ allErrors: true });
  const lessonSchema = readJson(join(root, 'schema/lesson.schema.json'));
  const dictSchema = readJson(join(root, 'schema/dict.schema.json'));
  const vLesson = ajv.compile(lessonSchema);
  const vDict = ajv.compile(dictSchema);

  const dictIds = new Set(bundle.dictEntries.map((e) => e.dictId));
  if (dictIds.size !== bundle.dictEntries.length) errors.push('dictionary: duplicate dictId');
  const charSet = new Set(bundle.characters.map((c) => c.char));

  // Lessons in order; track words introduced so far for the no-above-level rule.
  const lessons: any[] = [...bundle.lessons].sort((a: any, b: any) => a.order - b.order);
  const introduced = new Set<string>();
  const seenNew = new Map<string, string>();

  for (const rawLesson of lessons) {
    const lesson: any = rawLesson;
    if (!(vLesson as any)(lesson)) {
      for (const e of vLesson.errors ?? []) errors.push(`${lesson.lessonId}: schema ${e.instancePath} ${e.message}`);
      continue;
    }
    if (lesson.cultureNote !== undefined) {
      const words = String(lesson.cultureNote).trim().split(/\s+/).filter(Boolean).length;
      if (words < 20 || words > 40) {
        errors.push(`${lesson.lessonId}: cultureNote must be 20-40 words, got ${words}`);
      }
    }
    const dictById = new Map(bundle.dictEntries.map((e) => [e.dictId, e]));
    for (const id of lesson.newWordIds) {
      if (!dictIds.has(id)) errors.push(`${lesson.lessonId}: newWordId ${id} not in dictionary`);
      else if (dictById.get(id).introducedIn !== lesson.lessonId) {
        errors.push(`${lesson.lessonId}: word ${id} introducedIn=${dictById.get(id).introducedIn}, expected ${lesson.lessonId}`);
      }
      if (seenNew.has(id)) errors.push(`${lesson.lessonId}: word ${id} already introduced in ${seenNew.get(id)}`);
      seenNew.set(id, lesson.lessonId);
    }
    for (const ch of lesson.newCharIds) {
      if (!charSet.has(ch)) errors.push(`${lesson.lessonId}: newCharId ${ch} not in characters`);
    }
    const allowed = new Set([...introduced, ...lesson.newWordIds]);
    // Roleplay may reuse preview words that already appeared (glossed,
    // tap-to-define) in this lesson's dialogue/grammar examples.
    // Quiz items stay strict: only introduced + this lesson's new words.
    const dialogueWords = new Set<string>();
    for (const b of lesson.blocks ?? []) {
      if (b.type === 'dialogue' || b.type === 'grammar') {
        for (const sent of [...(b.sentences ?? []), ...(b.examples ?? [])]) {
          for (const t of sent.tokens ?? []) if (t.dictId) dialogueWords.add(t.dictId);
        }
      }
    }
    const roleplayAllowed = new Set([...allowed, ...dialogueWords]);

    for (const s of collectSentences(lesson)) {
      const joined = s.tokens.map((t: any) => t.t).join('');
      if (joined !== s.zh) {
        errors.push(`${lesson.lessonId}/${s.id}: token concatenation "${joined}" !== zh "${s.zh}"`);
      }
      for (const t of s.tokens) {
        if (t.dictId && !dictIds.has(t.dictId)) {
          errors.push(`${lesson.lessonId}/${s.id}: token dictId ${t.dictId} not in dictionary`);
        }
      }
      if (s.audioId && !(s.audioId in bundle.audioManifest)) {
        errors.push(`${lesson.lessonId}/${s.id}: audioId ${s.audioId} not in audio manifest`);
      }
    }

    for (const b of lesson.blocks) {
      for (const id of b.wordIds ?? []) {
        if (!dictIds.has(id)) errors.push(`${lesson.lessonId}/${b.id}: wordId ${id} not in dictionary`);
      }
      // Quiz / roleplay must not test words not yet introduced.
      if (b.type === 'quiz') {
        for (const item of b.items ?? []) {
          if (lesson.stage !== 'stage0' && item.dictId && !allowed.has(item.dictId)) {
            errors.push(`${lesson.lessonId}/${b.id}: quiz tests unintroduced word ${item.dictId}`);
          }
        }
      }
      if (b.type === 'roleplay') {
        const nodes = new Map((b.nodes ?? []).map((n: any) => [n.id, n]));
        if (!nodes.has(b.startNodeId)) errors.push(`${lesson.lessonId}/${b.id}: startNodeId missing`);
        const reachable = new Set<string>();
        const stack = [b.startNodeId];
        while (stack.length) {
          const id = stack.pop()!;
          if (reachable.has(id) || !nodes.has(id)) continue;
          reachable.add(id);
          const node: any = nodes.get(id);
          if (node.next) stack.push(node.next);
          for (const c of node.choices ?? []) stack.push(c.next);
        }
        for (const node of b.nodes ?? []) {
          if (!reachable.has(node.id)) errors.push(`${lesson.lessonId}/${b.id}: node ${node.id} unreachable`);
          const exits = [node.next, ...(node.choices ?? []).map((c: any) => c.next)].filter(Boolean);
          for (const nx of exits) {
            if (!nodes.has(nx)) errors.push(`${lesson.lessonId}/${b.id}: node ${node.id} -> missing node ${nx}`);
          }
          if (node.id !== 'end' && exits.length === 0) {
            errors.push(`${lesson.lessonId}/${b.id}: node ${node.id} is a dead end`);
          }
          if (node.speaker === 'learner' && !(node.choices ?? []).some((c: any) => c.correct)) {
            errors.push(`${lesson.lessonId}/${b.id}: learner node ${node.id} has no correct choice`);
          }
          for (const c of node.choices ?? []) {
            for (const t of c.sentence.tokens) {
              if (lesson.stage !== 'stage0' && t.dictId && !roleplayAllowed.has(t.dictId)) {
                errors.push(`${lesson.lessonId}/${b.id}: roleplay uses unintroduced word ${t.dictId}`);
              }
            }
          }
        }
      }
    }
    for (const id of lesson.newWordIds) introduced.add(id);
  }

  // Course-plan draft (30-lesson allocation) must cover all 300 words
  // exactly once, and authored lessons must match their plan entry.
  if (bundle.coursePlan?.lessons) {
    const planned = bundle.coursePlan.lessons.flatMap((l: any) => l.wordIds ?? []);
    if (planned.length !== dictIds.size || new Set(planned).size !== planned.length) {
      errors.push(`course-plan: covers ${planned.length} words (${new Set(planned).size} unique), expected ${dictIds.size} unique`);
    }
    for (const id of planned) if (!dictIds.has(id)) errors.push(`course-plan: unknown word ${id}`);
    for (const id of dictIds) if (!planned.includes(id)) errors.push(`course-plan: word ${id} not allocated`);
    const planByLesson = new Map(bundle.coursePlan.lessons.map((l: any) => [l.lessonId, l.wordIds ?? []]));
    for (const lesson of lessons) {
      const planWords = planByLesson.get(lesson.lessonId);
      if (planWords && JSON.stringify(planWords) !== JSON.stringify(lesson.newWordIds)) {
        errors.push(`${lesson.lessonId}: newWordIds do not match course-plan allocation`);
      }
    }
  }

  // ---- HSK 1 mock exams: 3 papers x (listening 20 + reading 20) ----
  if (bundle.mockExams) {
    const PROPER = new Set(['Anna', '李明', '上海', '英国']);
    const KIND_ORDER = [
      ...Array(5).fill('ltf'), ...Array(5).fill('lreply'),
      ...Array(5).fill('ldlg'), ...Array(5).fill('lstmt'),
      ...Array(5).fill('rfill'), ...Array(5).fill('rqa'),
      ...Array(5).fill('rtf'), ...Array(5).fill('rcomp'),
    ];
    const papers = bundle.mockExams.papers ?? [];
    if (papers.length !== 3) errors.push(`mock-exams: expected 3 papers, got ${papers.length}`);
    const seenAudioText = new Map<string, string>();
    const checkSentence = (at: string, sent: any) => {
      if (!sent || typeof sent.zh !== 'string' || !Array.isArray(sent.tokens)) {
        errors.push(`${at}: malformed sentence`); return;
      }
      const joined = sent.tokens.map((t: any) => t.t).join('');
      if (joined !== sent.zh) errors.push(`${at}: token concatenation "${joined}" !== zh "${sent.zh}"`);
      for (const t of sent.tokens) {
        if (t.dictId) {
          if (!dictIds.has(t.dictId)) errors.push(`${at}: token dictId ${t.dictId} not in 300-word dictionary`);
        } else if (!PROPER.has(t.t) && !/^[，。？！、：；____]+$/.test(t.t)) {
          // Vocabulary closure: no bonus/out-of-list words in exam items.
          errors.push(`${at}: out-of-list token "${t.t}" (no dictId, not a proper noun)`);
        }
        if (t.t !== '____' && !/^[，。？！、：；]+$/.test(t.t) && !t.pinyin) {
          errors.push(`${at}: token "${t.t}" missing pinyin`);
        }
      }
    };
    for (const paper of papers) {
      const qs = paper.questions ?? [];
      if (qs.length !== 40) errors.push(`${paper.paperId}: expected 40 questions, got ${qs.length}`);
      const focusSeen = new Set<string>();
      qs.forEach((q: any, i: number) => {
        const at = `${paper.paperId}/${q.id}`;
        if (q.number !== i + 1) errors.push(`${at}: number ${q.number} != ${i + 1}`);
        const wantSection = i < 20 ? 'listening' : 'reading';
        if (q.section !== wantSection) errors.push(`${at}: section ${q.section} != ${wantSection}`);
        if (q.kind !== KIND_ORDER[i]) errors.push(`${at}: kind ${q.kind} != ${KIND_ORDER[i]}`);
        if (!q.explainEn || typeof q.explainEn !== 'string') errors.push(`${at}: missing explainEn`);
        if (!dictIds.has(q.focusDictId)) errors.push(`${at}: focusDictId ${q.focusDictId} not in dictionary`);
        if (focusSeen.has(q.focusDictId)) errors.push(`${at}: duplicate focusDictId ${q.focusDictId} in paper`);
        focusSeen.add(q.focusDictId);
        const opts = q.options ?? [];
        const wantOpts = (q.kind === 'ltf' || q.kind === 'rtf') ? 2 : 3;
        if (opts.length !== wantOpts) errors.push(`${at}: expected ${wantOpts} options, got ${opts.length}`);
        const optZhs = opts.map((o: any) => o.zh);
        if (new Set(optZhs).size !== optZhs.length) errors.push(`${at}: duplicate options`);
        if (!Number.isInteger(q.answerIndex) || q.answerIndex < 0 || q.answerIndex >= opts.length) {
          errors.push(`${at}: answerIndex ${q.answerIndex} out of range`);
        }
        for (const o of opts) checkSentence(at, o);
        for (const key of ['shown', 'statement', 'question']) {
          if (q[key]) checkSentence(at, q[key]);
        }
        if (q.section === 'listening') {
          if (!Array.isArray(q.audio) || q.audio.length < 1 || q.audio.length > 2) {
            errors.push(`${at}: listening question needs 1-2 audio lines`);
          }
          for (const line of q.audio ?? []) {
            checkSentence(at, line);
            if (!['Anna', '李明'].includes(line.speaker)) {
              errors.push(`${at}: unknown speaker ${line.speaker}`);
            }
            const entry: any = bundle.audioManifest[line.audioId];
            if (!entry) errors.push(`${at}: audioId ${line.audioId} not in audio manifest`);
            else {
              if (entry.text !== line.zh) errors.push(`${at}: manifest text mismatch for ${line.audioId}`);
              if (entry.speaker !== line.speaker) errors.push(`${at}: manifest speaker mismatch for ${line.audioId}`);
            }
            if (seenAudioText.has(line.zh)) {
              errors.push(`${at}: duplicate listening sentence also in ${seenAudioText.get(line.zh)}`);
            }
            seenAudioText.set(line.zh, at);
          }
        } else if (q.audio) {
          errors.push(`${at}: reading question must not carry audio`);
        }
      });
    }
  }

  // ---- v0.3.0 bonus dialogues / tone drill / male word voice ----
  if (bundle.bonusDialogues) {
    const ds = bundle.bonusDialogues.dialogues ?? [];
    if (ds.length !== 18) errors.push(`bonus-dialogues: expected 18 dialogues, got ${ds.length}`);
    let lines = 0;
    for (const d of ds) {
      if (!d.titleEn || !d.titleZh) errors.push(`bonus-dialogues/${d.id}: missing title`);
      const fullEntry: any = bundle.audioManifest[d.fullAudioId];
      if (!fullEntry) {
        errors.push(`bonus-dialogues/${d.id}: fullAudioId ${d.fullAudioId} not in audio manifest`);
      } else if (!fullEntry.doNotRegenerate) {
        // Concatenated multi-voice read: without the marker gen-audio
        // --force would re-synthesize it in a single voice.
        errors.push(`bonus-dialogues/${d.id}: fullAudioId ${d.fullAudioId} lacks doNotRegenerate marker`);
      }
      for (const l of d.lines ?? []) {
        lines++;
        if (!l.zh || !l.pinyin || !l.en || !l.role) {
          errors.push(`bonus-dialogues/${d.id}: line missing zh/pinyin/en/role`);
        }
        const entry: any = bundle.audioManifest[l.audioId];
        if (!entry) errors.push(`bonus-dialogues/${d.id}: audioId ${l.audioId} not in audio manifest`);
        else if (entry.text !== l.zh) errors.push(`bonus-dialogues/${d.id}: manifest text mismatch for ${l.audioId}`);
      }
    }
    if (lines !== 92) errors.push(`bonus-dialogues: expected 92 lines, got ${lines}`);
  }
  if (bundle.toneDrill) {
    const items = bundle.toneDrill.items ?? [];
    if (items.length !== 77) errors.push(`tone-drill: expected 77 items, got ${items.length}`);
    const groups = new Set(['tones', 'initials-jqx', 'initials-zhchsh', 'initials-zcs']);
    for (const it of items) {
      if (!groups.has(it.group)) errors.push(`tone-drill: unknown group ${it.group}`);
      if (!it.hanzi || !it.pinyin || !it.en) {
        errors.push(`tone-drill/${it.hanzi ?? '?'}: missing hanzi/pinyin/en`);
      }
      for (const key of ['audioFemale', 'audioMale']) {
        const entry: any = bundle.audioManifest[it[key]];
        if (!entry) errors.push(`tone-drill/${it.hanzi}: ${key} ${it[key]} not in audio manifest`);
        else if (entry.text !== it.hanzi) errors.push(`tone-drill/${it.hanzi}: manifest text mismatch for ${it[key]}`);
      }
    }
  }
  if (bundle.wordAudioMale) {
    const entries = bundle.wordAudioMale.entries ?? {};
    if (Object.keys(entries).length !== dictIds.size) {
      errors.push(`word-audio-male: covers ${Object.keys(entries).length} words, expected ${dictIds.size}`);
    }
    for (const [dictId, audioId] of Object.entries(entries)) {
      if (!dictIds.has(dictId)) errors.push(`word-audio-male: unknown dictId ${dictId}`);
      const entry: any = bundle.audioManifest[audioId as string];
      if (!entry) errors.push(`word-audio-male/${dictId}: audioId ${audioId} not in audio manifest`);
      else if (entry.voice !== 'zh-CN-YunxiNeural' &&
               entry.voice !== 'avocado_v2:MAI_03_zh_cn_033d776d') {
        // Male word audio: Azure Yunxi, except single-char tone-3
        // clips re-synthesized with Muse (synthetic voice).
        errors.push(`word-audio-male/${dictId}: voice ${entry.voice} is not the male voice`);
      } else if (entry.provider === 'muse-tts' && !entry.doNotRegenerate) {
        errors.push(`word-audio-male/${dictId}: muse-tts clip lacks doNotRegenerate marker`);
      }
    }
  }

  if (!opts.partial) {
    const expected = opts.expectedWordCount ?? 300;
    if (seenNew.size !== expected) {
      errors.push(`full mode: union of newWordIds is ${seenNew.size}, expected ${expected}`);
    }
    for (const id of dictIds) {
      if (!seenNew.has(id)) errors.push(`full mode: dictionary word ${id} never introduced`);
    }
  }
  return errors;
}

export function loadBundle(contentDir = join(root, 'content')): ContentBundle {
  const lessonsDir = join(contentDir, 'lessons');
  const lessons = existsSync(lessonsDir)
    ? readdirSync(lessonsDir).filter((f) => f.endsWith('.json')).map((f) => readJson(join(lessonsDir, f)))
    : [];
  return {
    lessons,
    dictEntries: readJson(join(contentDir, 'dict/hsk1-dict.json')).entries,
    characters: readJson(join(contentDir, 'dict/characters.json')).characters,
    audioManifest: readJson(join(contentDir, 'audio/manifest.json')).entries,
    coursePlan: existsSync(join(contentDir, 'course-plan.json'))
      ? readJson(join(contentDir, 'course-plan.json')) : undefined,
    mockExams: existsSync(join(contentDir, 'mock-exams.json'))
      ? readJson(join(contentDir, 'mock-exams.json')) : undefined,
    bonusDialogues: existsSync(join(contentDir, 'bonus-dialogues.json'))
      ? readJson(join(contentDir, 'bonus-dialogues.json')) : undefined,
    toneDrill: existsSync(join(contentDir, 'tone-drill.json'))
      ? readJson(join(contentDir, 'tone-drill.json')) : undefined,
    wordAudioMale: existsSync(join(contentDir, 'word-audio-male.json'))
      ? readJson(join(contentDir, 'word-audio-male.json')) : undefined,
  };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const partial = process.argv.includes('--partial');
  const bundle = loadBundle();
  // Schema-check dict/characters files too.
  const ajv = new Ajv2020({ allErrors: true });
  const vDict = ajv.compile(readJson(join(root, 'schema/dict.schema.json')));
  const fileErrors: string[] = [];
  for (const f of ['content/dict/hsk1-dict.json', 'content/dict/characters.json']) {
    if (!(vDict as any)(readJson(join(root, f)))) {
      for (const e of vDict.errors ?? []) fileErrors.push(`${f}: schema ${e.instancePath} ${e.message}`);
    }
  }
  // M1.3: stroke subset must cover all 246 characters with ASCII keys.
  const strokesPath = join(root, 'content/strokes/hsk1-strokes.json');
  if (!existsSync(strokesPath)) {
    fileErrors.push('content/strokes/hsk1-strokes.json missing (run node tools/build-strokes.mjs)');
  } else {
    const strokes = readJson(strokesPath);
    for (const c of bundle.characters) {
      const key = `u${c.char.codePointAt(0).toString(16).padStart(4, '0')}`;
      const entry = strokes.entries?.[key];
      if (!entry) fileErrors.push(`strokes: missing ${key} for character in characters.json`);
      else if (entry.strokes.length !== entry.medians.length) {
        fileErrors.push(`strokes: ${key} strokes/medians count mismatch`);
      }
    }
    for (const key of Object.keys(strokes.entries ?? {})) {
      if (!/^u[0-9a-f]{4,6}$/.test(key)) fileErrors.push(`strokes: non-ASCII key ${key}`);
    }
  }
  const errors = [...fileErrors, ...validateContent(bundle, { partial })];
  console.log(`validate-content (${partial ? 'partial' : 'full'}): ` +
    `${bundle.lessons.length} lesson(s), ${bundle.dictEntries.length} dict entries, ` +
    `${bundle.characters.length} characters, ` +
    `${bundle.mockExams?.papers?.length ?? 0} mock paper(s), ` +
    `${bundle.bonusDialogues?.dialogues?.length ?? 0} bonus dialogue(s), ` +
    `${bundle.toneDrill?.items?.length ?? 0} tone-drill item(s)`);
  if (errors.length) {
    for (const e of errors) console.error('ERROR', e);
    process.exit(1);
  }
  console.log('OK');
}
