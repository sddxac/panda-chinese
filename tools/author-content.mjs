// Authoring script for M1.1 + M2 content (batch 1: L4-L12, batch 2: L13-L21, batch 3: L22-L30). Generates lesson JSON, course.json,
// course-plan.json (30-lesson allocation draft), audio manifest placeholders,
// and backfills dictionary introducedIn/audioId. Content itself is original;
// word list from hsk1-dict.json (itsyujay, CC BY 4.0).
// Run: node tools/author-content.mjs  (then npm run validate)
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT_VERSION = '2026-12-29-m2-batch3';
const dictFile = JSON.parse(readFileSync(join(root, 'content/dict/hsk1-dict.json'), 'utf8'));
const dict = dictFile.entries;
const byId = new Map(dict.map((e) => [e.dictId, e]));
const byHanzi = new Map();
for (const e of dict) { if (!byHanzi.has(e.hanzi)) byHanzi.set(e.hanzi, []); byHanzi.get(e.hanzi).push(e); }
const chars = new Set(JSON.parse(readFileSync(join(root, 'content/dict/characters.json'), 'utf8')).characters.map((c) => c.char));

function idOf(spec) {
  if (spec.includes('#')) return spec.split('#')[1];
  const hits = byHanzi.get(spec);
  if (!hits) throw new Error(`word not in 300 list: ${spec}`);
  if (hits.length > 1) throw new Error(`ambiguous ${spec}: ${hits.map((h) => h.dictId)}`);
  return hits[0].dictId;
}
const W = (s) => s.trim().split(/\s+/).map(idOf);

// ---- 30-lesson allocation draft (300 words, thematic) ----
const PLAN = [
  ['Hello, nice to meet you', '你好 我 你 叫 名字 什么 认识 高兴 很 也 谢谢'],
  ['Numbers, age & phone', '零 一 二 三 四 五 六 七 八 九 十 岁 多少 电话 手机'],
  ['My family', '家 家人 爸爸 妈妈 哥哥 姐姐 弟弟 妹妹 的 有 个 几 口 人'],
  ['Where are you from?', '中国 中文 汉语 国 哪 哪里 这 那 在 是'],
  ['Days & dates', '今天 明天 昨天 今年 明年 去年 天 年 星期 号#w-hao-2 月'],
  ['What time is it?', '点 分 分钟 小时 时间 现在 早上 上午 中午 下午 晚上'],
  ['Food & drink basics', '吃 喝 茶 水 饭 米饭 面条儿 面包 饺子 包子 做饭'],
  ['Restaurant & shopping', '菜 好吃 饭店 商店 买 卖 钱 块 贵 便宜 东西'],
  ['Getting around', '去 来 回 坐 车 出租车 火车 飞机 开车 到'],
  ['Places around town', '房间 桌子 椅子 杯子 书店 学校 医院 大学'],
  ['People in your life', '朋友 同学 老师 学生 先生 女士 男朋友 女朋友 大家 您 你们'],
  ['Work & study', '工作 公司 上班 下班 上学 上课 下课 学习 课 写'],
  ['Likes, wants & can-do', '喜欢 想 要 不要 会 能 可以 觉得 爱 玩'],
  ['Weather, health & rest', '天气 冷 热 下雨 雨 雪 病 生病 看病 医生'],
  ['Home life', '儿子 女儿 孩子 小朋友 猫 狗 衣服 穿 住 做'],
  ['Asking questions', '谁 哪个 哪些 怎么 怎么样 问题 问 请问 知道'],
  ['Saying no & small words', '不 没有 吗 呢 吧#w-ba-2 了 真 非常 太'],
  ['Describing things', '大 小 新 好 忙 少 多 漂亮 好玩儿'],
  ['Polite phrases & phone calls', '请 喂 打电话 对不起 不客气 没关系 没事 再 再见'],
  ['Tech, film & music', '电脑 电视 电影 电影院 歌 唱 听 听见 说 说话 好看 好听'],
  ['This, that & measure words', '这个 那个 这些 那些 本 件 只 两 些 百'],
  ['Position & direction', '上 下 前 后 里 外 外边 边'],
  ['Daily routine & meals', '早 早饭 午饭 晚饭 晚 起床 睡 睡觉 休息'],
  ['School life', '小学 小学生 中学 中学生 大学生 学 读书 读 书 汉字 字'],
  ['He, she, they', '他 她 它 他们 她们 它们 我们 男 女 们'],
  ['Supermarket & finding things', '超市 牛奶 水果 元 千 找 开 看 看见 鸡蛋 苹果 店#w-dian-2'],
  ['And, also & giving', '和 对 事 见 给 还 都'],
  ['A little, some, half', '一半 有的 有点儿 有些 一些 一点儿 一下'],
  ['Time words & ordinals', '时候 日 星期日 星期天 第 正在 半 白天'],
  ['Here, there & survival review', '哪儿 这儿 那儿 这边 那边 这里 那里'],
];
const planIds = PLAN.map(([titleEn, words]) => ({ titleEn, wordIds: W(words) }));
const allPlanned = planIds.flatMap((p) => p.wordIds);
if (allPlanned.length !== 300 || new Set(allPlanned).size !== 300) {
  const seen = new Set(); const dup = [];
  for (const id of allPlanned) { if (seen.has(id)) dup.push(id); seen.add(id); }
  const missing = dict.filter((e) => !seen.has(e.dictId)).map((e) => e.hanzi);
  throw new Error(`plan must cover 300 unique words: total=${allPlanned.length} dup=${dup} missing=${missing}`);
}

// ---- token helpers ----
const TONE_MARKS = { ā:1,á:2,ǎ:3,à:4, ē:1,é:2,ě:3,è:4, ī:1,í:2,ǐ:3,ì:4, ō:1,ó:2,ǒ:3,ò:4, ū:1,ú:2,ǔ:3,ù:4, ǖ:1,ǘ:2,ǚ:3,ǜ:4 };
function tonesOf(pinyin, charCount) {
  const marks = [...pinyin].filter((c) => TONE_MARKS[c]).map((c) => TONE_MARKS[c]);
  while (marks.length < charCount) marks.push(0);
  return marks.slice(0, charCount);
}
const SANDHI = {
  'w-nihao': { spokenPinyin: 'ní hǎo', sandhiNote: 'Two 3rd tones in a row: the first is spoken as a 2nd tone. You will hear ní hǎo.' },
};
function T(spec, extra = {}) {
  const e = byId.get(idOf(spec));
  return {
    t: e.hanzi, dictId: e.dictId, pinyin: e.pinyin,
    gloss: extra.gloss ?? e.senses[0], tone: tonesOf(e.pinyin, [...e.hanzi].length),
    ...(SANDHI[e.dictId] ?? {}), ...extra.overrides,
  };
}
const B = (t, pinyin, gloss, extra = {}) => ({ t, pinyin, gloss, tone: tonesOf(pinyin, [...t].length), ...extra });
const P = (t) => ({ t, tone: [] });
// Preserve already-generated audio manifest entries (M1.4): re-authoring
// must never reset a generated clip to planned unless its text changed.
const existingManifest = existsSync(join(root, 'content/audio/manifest.json'))
  ? JSON.parse(readFileSync(join(root, 'content/audio/manifest.json'), 'utf8')) : null;
const audioEntries = { ...(existingManifest?.entries ?? {}) };
function S(id, speaker, tokens, en) {
  const zh = tokens.map((t) => t.t).join('');
  const audioId = `aud-${id}`;
  const prev = audioEntries[audioId];
  if (prev?.status === 'generated' && prev.text === zh) {
    return { id, zh, tokens, en, audioId, ...(speaker ? { speaker } : {}) };
  }
  audioEntries[audioId] = {
    file: null, status: 'planned', provider: 'azure-ai-speech',
    voice: null, speaker: speaker ?? null, text: zh,
    spokenPinyin: tokens.map((t) => t.spokenPinyin ?? t.pinyin ?? '').filter(Boolean).join(' '),
    format: 'mp3 mono 40kbps VBR 24kHz',
  };
  return { id, zh, tokens, en, audioId, ...(speaker ? { speaker } : {}) };
}
function lessonBase(lessonId, stage, order, titleEn, titleZh, canDoEn, newWordIds, grammarPointIds, cultureNote) {
  const newCharIds = [...new Set(newWordIds.flatMap((id) => [...byId.get(id).hanzi]))].filter((c) => chars.has(c));
  const base = { schemaVersion: 1, contentVersion: CONTENT_VERSION, lessonId, stage, order, titleEn, titleZh, canDoEn, newWordIds, newCharIds, grammarPointIds };
  // M2 spec: optional 20-40 word English culture note per lesson.
  if (cultureNote) base.cultureNote = cultureNote;
  return base;
}
const item = (id, kind, promptEn, options, answer, extra = {}) => ({ id, kind, promptEn, options, answer, ...extra });

// ================= Stage 0 =================
const stage0 = [
  {
    ...lessonBase('stage0-01', 'stage0', 1, 'The four tones (they change the word)', '四声', 'Hear and tell apart the four tones in real words like mǎi (buy) vs mài (sell).', [], []),
    blocks: [
      { id: 'stage0-01-blk-tones', type: 'grammar', titleEn: 'Tone is part of the word', grammarPointId: 'g-tones',
        explainEn: 'Chinese has four main tones plus a light neutral tone. Same syllable, different tone = a different word. Think of tone as spelling: mǎi and mài are as different as "buy" and "by" spelled differently. 1st tone: high and flat, like a held musical note (mā). 2nd: rising, like asking "what?" (má). 3rd: dip down then up, like a thoughtful "well…" (mǎ). 4th: sharp fall, like a firm "no!" (mà). Neutral: short and light (ma).',
        pattern: 'mā má mǎ mà ma',
        rows: [
          { label: '1st — high flat', cells: ['妈 mā (mother)', '八 bā (eight)', '三 sān (three)'] },
          { label: '2nd — rising', cells: ['麻 má (hemp)', '人 rén (person)', '来 lái (come)'] },
          { label: '3rd — dip', cells: ['马 mǎ (horse)', '买 mǎi (buy)', '好 hǎo (good)'] },
          { label: '4th — falling', cells: ['骂 mà (scold)', '卖 mài (sell)', '去 qù (go)'] },
          { label: 'Neutral — light', cells: ['吗 ma (question)', '妈妈 māma', '谢谢 xièxie'] },
        ],
        examples: [
          S('stage0-01-ex-01', null, [T('我'), T('买'), T('水'), P('。')], 'I buy water. (mǎi, 3rd tone = buy)'),
          S('stage0-01-ex-02', null, [T('他'), T('卖'), T('水'), P('。')], 'He sells water. (mài, 4th tone = sell)'),
        ] },
      { id: 'stage0-01-blk-listen', type: 'listening', titleEn: 'Listen: buy or sell?', items: [
        item('stage0-01-l1', 'tone-choice', 'You hear mǎi. What does it mean?', ['buy', 'sell'], 'buy', { dictId: 'w-mai', sentence: S('stage0-01-ls-01', null, [T('买')], 'buy'), explainEn: '3rd tone (dip) = buy. 4th tone mài = sell.' }),
        item('stage0-01-l2', 'tone-choice', 'You hear mài. What does it mean?', ['buy', 'sell'], 'sell', { dictId: 'w-mai-2', sentence: S('stage0-01-ls-02', null, [T('卖')], 'sell'), explainEn: '4th tone (sharp fall) = sell.' }),
        item('stage0-01-l3', 'tone-choice', 'Which tone is in 好 hǎo?', ['1st (flat)', '2nd (rising)', '3rd (dip)', '4th (falling)'], '3rd (dip)', { dictId: 'w-hao', sentence: S('stage0-01-ls-03', null, [T('好')], 'good') }),
      ] },
      { id: 'stage0-01-blk-quiz', type: 'quiz', titleEn: 'Quick check', items: [
        item('stage0-01-q1', 'choose-pinyin', 'Which pinyin means "sell"?', ['mǎi', 'mài', 'māi'], 'mài', { dictId: 'w-mai-2' }),
        item('stage0-01-q2', 'tone-choice', '谢谢 xièxie: the second syllable is…', ['4th tone', 'neutral (light)', '1st tone'], 'neutral (light)', { dictId: 'w-xiexie', explainEn: 'Many second syllables go neutral: short, light, no tone mark.' }),
      ] },
    ],
  },
  {
    ...lessonBase('stage0-02', 'stage0', 2, 'Tricky initials: j/q/x, zh/ch/sh, z/c/s', '声母', 'Pronounce the initials English speakers mix up, using words you will actually say.', [], []),
    blocks: [
      { id: 'stage0-02-blk-initials', type: 'grammar', titleEn: 'Three families English does not have', grammarPointId: 'g-initials',
        explainEn: 'Pinyin letters do not sound like English. The three families that trip up English speakers: (1) j/q/x — tongue tip down behind your lower teeth, smile wide. j ≈ "j" in "jeep" but softer; q ≈ "ch" in "cheese" with a puff of air; x ≈ "sh" in "sheep" but hissier, tongue low. (2) zh/ch/sh — curl your tongue tip back. zh ≈ "j" in "jump" (tongue curled); ch ≈ "ch" in "church" curled + puff; sh ≈ "sh" in "shirt" curled. (3) z/c/s — tongue tip at your teeth, buzzing. z ≈ "ds" in "kids"; c ≈ "ts" in "cats" + puff; s ≈ "s" in "sun". The puff of air is the only difference between j/zh/z (no puff) and q/ch/c (puff) — hold a hand in front of your mouth to feel it.',
        pattern: 'j q x · zh ch sh · z c s',
        rows: [
          { label: 'j / q / x (smile, tongue down)', cells: ['叫 jiào (be called)', '请 qǐng (please)', '谢谢 xièxie (thanks)'] },
          { label: 'zh / ch / sh (tongue curled back)', cells: ['中国 Zhōngguó (China)', '吃 chī (eat)', '是 shì (to be)'] },
          { label: 'z / c / s (buzz at teeth)', cells: ['怎么 zěnme (how)', '菜 cài (dish)', '三 sān (three)'] },
          { label: 'Watch out', cells: ['c is NOT English c', 'x is NOT English x', 'q has no "kw" sound'] },
        ],
        examples: [
          S('stage0-02-ex-01', null, [T('请问'), P('，'), T('你'), T('叫'), T('什么'), T('名字'), P('？')], 'Excuse me, what is your name?'),
          S('stage0-02-ex-02', null, [T('我'), T('吃'), T('菜'), P('。')], 'I eat vegetables / a dish.'),
        ] },
      { id: 'stage0-02-blk-listen', type: 'listening', titleEn: 'Listen and pick the pinyin', items: [
        item('stage0-02-l1', 'choose-pinyin', 'You hear the word for "please". Which is it?', ['jǐng', 'qǐng', 'xǐng'], 'qǐng', { dictId: 'w-qing', sentence: S('stage0-02-ls-01', null, [T('请')], 'please'), explainEn: 'q = ch-like sound with a puff of air.' }),
        item('stage0-02-l2', 'choose-pinyin', 'You hear the word for "China". Which is it?', ['Zōngguó', 'Zhōngguó', 'Jōngguó'], 'Zhōngguó', { dictId: 'w-zhongguo', sentence: S('stage0-02-ls-02', null, [T('中国')], 'China'), explainEn: 'zh = tongue curled back.' }),
        item('stage0-02-l3', 'choose-pinyin', 'You hear the word for "dish/vegetable". Which is it?', ['zài', 'cài', 'sài'], 'cài', { dictId: 'w-cai', sentence: S('stage0-02-ls-03', null, [T('菜')], 'dish'), explainEn: 'c = "ts" with a puff, never English c.' }),
      ] },
      { id: 'stage0-02-blk-quiz', type: 'quiz', titleEn: 'Quick check', items: [
        item('stage0-02-q1', 'choose-pinyin', '谢谢 (thank you) starts with…', ['x', 'sh', 's'], 'x', { dictId: 'w-xiexie' }),
        item('stage0-02-q2', 'choose-meaning', 'The puff of air distinguishes…', ['j from q', 'a from o', '1st from 2nd tone'], 'j from q', { explainEn: 'j/q, zh/ch, z/c pairs differ only by the puff of air.' }),
      ] },
    ],
  },
  {
    ...lessonBase('stage0-03', 'stage0', 3, 'Finals & putting syllables together', '韵母', 'Read any pinyin syllable by blending initial + final + tone.', [], []),
    blocks: [
      { id: 'stage0-03-blk-finals', type: 'grammar', titleEn: 'Finals: the vowel part', grammarPointId: 'g-finals',
        explainEn: 'Every syllable = initial (optional) + final + tone. Learn the finals in groups and you can read any pinyin you meet. Two spelling traps: ü is written u after j/q/x (去 qù is really qǜ), and -i after zh/ch/sh/z/c/s is a buzz, not English "ee" (是 shì, 吃 chī). Also: e ≈ "uh" (什么 shénme), ou ≈ "oh" (朋友 péngyou), ui = "way" (水 shuǐ), iu = "yo" (六 liù).',
        pattern: 'initial + final + tone → syllable',
        rows: [
          { label: 'Simple', cells: ['a', 'o', 'e (uh)', 'i (ee)', 'u (oo)', 'ü (say ee, round lips)'] },
          { label: 'Diphthongs', cells: ['ai (eye)', 'ei (ay)', 'ao (ow)', 'ou (oh)', 'ia', 'ie', 'iao', 'iu (yo)'] },
          { label: 'With -n / -ng', cells: ['an', 'en', 'ang', 'eng', 'ong', 'ian', 'in', 'iang', 'ing', 'iong'] },
          { label: 'u- and ü- groups', cells: ['ua', 'uo', 'uai', 'ui (way)', 'uan', 'un', 'uang', 'üe', 'üan', 'ün'] },
        ],
        examples: [
          S('stage0-03-ex-01', null, [T('你好'), P('！')], 'Hello! (nǐ + hǎo)'),
          S('stage0-03-ex-02', null, [T('我'), T('学习'), T('中文'), P('。')], 'I study Chinese.'),
          S('stage0-03-ex-03', null, [T('我'), T('去'), T('中国'), P('。')], 'I am going to China. (qù = q + ü, written u)'),
        ] },
      { id: 'stage0-03-blk-listen', type: 'listening', titleEn: 'Blend it', items: [
        item('stage0-03-l1', 'choose-pinyin', 'x + iè = ?', ['xiè (thanks, in 谢谢)', 'xīe', 'shè'], 'xiè (thanks, in 谢谢)', { dictId: 'w-xiexie', sentence: S('stage0-03-ls-01', null, [T('谢谢')], 'thank you') }),
        item('stage0-03-l2', 'choose-pinyin', 'sh + uǐ = ?', ['shuǐ (water)', 'shī', 'suǐ'], 'shuǐ (water)', { dictId: 'w-shui', sentence: S('stage0-03-ls-02', null, [T('水')], 'water'), explainEn: 'ui sounds like "way": sh-way.' }),
        item('stage0-03-l3', 'choose-pinyin', 'l + iù = ?', ['liù (six)', 'lù', 'niù'], 'liù (six)', { dictId: 'w-liu', sentence: S('stage0-03-ls-03', null, [T('六')], 'six'), explainEn: 'iu sounds like "yo": l-yo.' }),
      ] },
      { id: 'stage0-03-blk-quiz', type: 'quiz', titleEn: 'Quick check', items: [
        item('stage0-03-q1', 'choose-pinyin', 'In 去 qù, the u is really…', ['ü', 'English "oo"', 'silent'], 'ü', { dictId: 'w-qu' }),
        item('stage0-03-q2', 'choose-pinyin', '是 shì: the -i sounds like…', ['English "ee"', 'a buzz after sh', 'silent'], 'a buzz after sh', { dictId: 'w-shi-3' }),
      ] },
    ],
  },
  {
    ...lessonBase('stage0-04', 'stage0', 4, 'Minimal pairs: hear the difference', '听辨', 'Tell apart the word pairs that change meaning with one tone or sound.', [], []),
    blocks: [
      { id: 'stage0-04-blk-pairs', type: 'grammar', titleEn: 'Pairs that matter in real life', grammarPointId: 'g-minimal-pairs',
        explainEn: 'These pairs cause real misunderstandings. Say each pair out loud, exaggerating the tone, then listen and pick. Bonus word: 吻 wěn (kiss) is not in your 300-word list — it is here only because 问 wèn (ask) vs 吻 wěn (kiss) is the classic mix-up.',
        pattern: 'mǎi/mài · wèn/wěn · shuǐ/shuì · shí/shì',
        rows: [
          { label: 'Tone pairs', cells: ['买 mǎi buy / 卖 mài sell', '水 shuǐ water / 睡 shuì sleep', '十 shí ten / 是 shì to be', '找 zhǎo look for / 早 zǎo early'] },
          { label: 'Sound pairs', cells: ['问 wèn ask / 吻 wěn kiss (bonus)', '喝 hē drink / 和 hé and', '四 sì four / 十 shí ten'] },
        ],
        examples: [
          S('stage0-04-ex-01', null, [T('请问'), P('，'), T('水'), T('多少'), T('钱'), P('？')], 'Excuse me, how much is the water?'),
          S('stage0-04-ex-02', null, [T('我'), T('想'), T('睡觉'), P('。')], 'I want to sleep.'),
        ] },
      { id: 'stage0-04-blk-listen', type: 'listening', titleEn: 'Which word did you hear?', items: [
        item('stage0-04-l1', 'choose-meaning', 'You hear shuǐ. It means…', ['water', 'sleep'], 'water', { dictId: 'w-shui', sentence: S('stage0-04-ls-01', null, [T('水')], 'water') }),
        item('stage0-04-l2', 'choose-meaning', 'You hear shuì. It means…', ['water', 'sleep'], 'sleep', { dictId: 'w-shui-2', sentence: S('stage0-04-ls-02', null, [T('睡')], 'sleep') }),
        item('stage0-04-l3', 'choose-meaning', 'You hear shí. It means…', ['ten', 'to be'], 'ten', { dictId: 'w-shi', sentence: S('stage0-04-ls-03', null, [T('十')], 'ten') }),
        item('stage0-04-l4', 'choose-meaning', 'You hear wèn. It means…', ['ask', 'kiss'], 'ask', { dictId: 'w-wen', sentence: S('stage0-04-ls-04', null, [T('问')], 'ask'), explainEn: '问 wèn (4th tone) = ask. 吻 wěn (3rd) = kiss. Tone saves you.' }),
      ] },
      { id: 'stage0-04-blk-quiz', type: 'quiz', titleEn: 'Quick check', items: [
        item('stage0-04-q1', 'choose-pinyin', '"I want to sleep" — 睡觉 is…', ['shuǐjiào', 'shuìjiào', 'suìjiào'], 'shuìjiào', { dictId: 'w-shuijiao' }),
        item('stage0-04-q2', 'choose-meaning', '四 sì and 十 shí differ by…', ['initial (s vs sh) and tone', 'only the tone', 'nothing, same word'], 'initial (s vs sh) and tone', { dictId: 'w-si' }),
      ] },
    ],
  },
];

// ================= Lessons 1-3 =================
const L1 = {
  ...lessonBase('hsk1-01', 'hsk1', 101, 'Hello, nice to meet you', '你好，认识你很高兴',
    'Introduce yourself to a new colleague and order a coffee together.', planIds[0].wordIds, ['g-jiao-name'],
    "In China, colleagues often greet each other by asking if you have eaten — 你吃了吗？ — rather than saying hello. It is friendly small talk, not a real invitation to lunch, so a smile and 吃了 works."),
  blocks: [
    { id: 'hsk1-01-blk-dialogue', type: 'dialogue', titleEn: 'Dialogue: coffee with a new colleague',
      sceneEn: 'Anna just joined a company in Beijing. She meets her new colleague Li Ming at the coffee machine. Bonus word: 咖啡 kāfēi = coffee (not in your 300 list yet — tap it anyway).',
      sentences: [
        S('hsk1-01-dlg-01', 'Anna', [T('你好'), P('！'), T('我'), T('叫'), B('Anna', 'Anna', 'Anna (name)'), P('。'), T('你'), T('叫'), T('什么'), T('名字'), P('？')], 'Hello! My name is Anna. What is your name?'),
        S('hsk1-01-dlg-02', '李明', [T('你好'), P('，'), T('我'), T('叫'), B('李明', 'Lǐ Míng', 'Li Ming (name)'), P('。'), T('认识'), T('你'), T('很'), T('高兴'), P('。')], 'Hello, I am Li Ming. Nice to meet you.'),
        S('hsk1-01-dlg-03', 'Anna', [T('我'), T('也'), T('很'), T('高兴'), P('。'), T('你'), T('喝'), B('咖啡', 'kāfēi', 'coffee (bonus word)'), T('吗'), P('？')], 'Nice to meet you too. Would you like a coffee? (lit. Do you drink coffee?)'),
        S('hsk1-01-dlg-04', '李明', [T('好'), P('，'), T('谢谢'), P('。'), T('你'), T('呢'), P('？')], 'Sure, thanks. And you?'),
        S('hsk1-01-dlg-05', 'Anna', [T('我'), T('也'), T('喝'), B('咖啡', 'kāfēi', 'coffee (bonus word)'), P('。')], 'I will have a coffee too.'),
      ] },
    { id: 'hsk1-01-blk-vocab', type: 'vocab', titleEn: 'New words', wordIds: planIds[0].wordIds },
    { id: 'hsk1-01-blk-grammar', type: 'grammar', titleEn: 'Grammar: saying your name', grammarPointId: 'g-jiao-name',
      explainEn: '叫 jiào means "to be called". 我叫 Anna = "I am called Anna" — that is how you say your name. To ask: 你叫什么名字？ literally "You are called what name?" Two useful chunks: 认识你很高兴 (nice to meet you — say it as one block), and 也 yě (also/too) which goes before the verb: 我也很高兴 = me too. 很 hěn (very) sits before adjectives like 高兴. Note 你好 is written nǐ hǎo but spoken ní hǎo — two 3rd tones, the first rises.',
      pattern: '我叫 + name · 你叫什么名字？ · 认识你很高兴',
      examples: [
        S('hsk1-01-gr-01', null, [T('我'), T('叫'), B('大卫', 'Dàwèi', 'David (name)'), P('。')], 'My name is David.'),
        S('hsk1-01-gr-02', null, [T('你'), T('叫'), T('什么'), T('名字'), P('？')], 'What is your name?'),
        S('hsk1-01-gr-03', null, [T('认识'), T('你'), T('我'), T('也'), T('很'), T('高兴'), P('。')], 'Nice to meet you too.'),
      ],
      items: [
        item('hsk1-01-gr-d1', 'fill-blank', '我 ___ Anna。(My name is Anna.)', ['叫', '认识', '什么'], '叫', { dictId: 'w-jiao' }),
        item('hsk1-01-gr-d2', 'sentence-order', 'Put in order: 名字 / 什么 / 你 / 叫', ['你叫什么名字', '名字你叫什么', '什么你叫名字'], '你叫什么名字', { dictId: 'w-mingzi' }),
      ] },
    { id: 'hsk1-01-blk-listening', type: 'listening', titleEn: 'Listening', items: [
      item('hsk1-01-l1', 'choose-meaning', 'What did she say?', ['Hello! My name is Anna.', 'Thank you very much.', 'What is your name?'], 'Hello! My name is Anna.',
        { dictId: 'w-nihao', sentence: S('hsk1-01-ls-01', 'Anna', [T('你好'), P('！'), T('我'), T('叫'), B('Anna', 'Anna', 'Anna (name)'), P('。')], 'Hello! My name is Anna.') }),
      item('hsk1-01-l2', 'choose-meaning', 'What did he say?', ['Nice to meet you.', 'I drink coffee.', 'My name is Li Ming.'], 'Nice to meet you.',
        { dictId: 'w-renshi', sentence: S('hsk1-01-ls-02', '李明', [T('认识'), T('你'), T('很'), T('高兴'), P('。')], 'Nice to meet you.') }),
      item('hsk1-01-l3', 'choose-word', 'Which word means "also / too"?', ['也', '很', '叫'], '也', { dictId: 'w-ye', sentence: S('hsk1-01-ls-03', null, [T('我'), T('也'), T('很'), T('高兴'), P('。')], 'Me too.') }),
    ] },
    { id: 'hsk1-01-blk-speaking', type: 'speaking', titleEn: 'Speaking: shadow and compare', sentenceIds: ['hsk1-01-dlg-01', 'hsk1-01-dlg-02'] },
    { id: 'hsk1-01-blk-roleplay', type: 'roleplay', titleEn: 'Roleplay: meet a colleague', sceneEn: 'You are Anna. A new colleague greets you at the coffee machine.',
      startNodeId: 'n1', nodes: [
        { id: 'n1', speaker: 'npc', sentence: S('hsk1-01-rp-01', '李明', [T('你好'), P('！'), T('我'), T('叫'), B('李明', 'Lǐ Míng', 'Li Ming (name)'), P('。'), T('你'), T('叫'), T('什么'), T('名字'), P('？')], 'Hello! I am Li Ming. What is your name?'), next: 'n2' },
        { id: 'n2', speaker: 'learner', promptEn: 'Introduce yourself and say it is nice to meet him.', speakMode: 'choice-then-record', choices: [
          { id: 'c1', correct: true, feedbackEn: 'Natural and friendly.', next: 'n3', sentence: S('hsk1-01-rp-02', 'Anna', [T('你好'), P('，'), T('我'), T('叫'), B('Anna', 'Anna', 'Anna (name)'), P('。'), T('认识'), T('你'), T('很'), T('高兴'), P('。')], 'Hello, I am Anna. Nice to meet you.') },
          { id: 'c2', correct: false, feedbackEn: '名字我叫 Anna — all the right words, just sitting in the wrong seats. Chinese wants 我叫 first, name last.', next: 'n2', sentence: S('hsk1-01-rp-03', 'Anna', [T('名字'), T('我'), T('叫'), B('Anna', 'Anna', 'Anna (name)'), P('。')], '(word order error)') },
        ] },
        { id: 'n3', speaker: 'npc', sentence: S('hsk1-01-rp-04', '李明', [T('我'), T('也'), T('很'), T('高兴'), P('。'), T('你'), T('喝'), B('咖啡', 'kāfēi', 'coffee (bonus word)'), T('吗'), P('？')], 'Nice to meet you too. Coffee?'), next: 'n4' },
        { id: 'n4', speaker: 'learner', promptEn: 'Say yes please, and thank him.', speakMode: 'choice-then-record', choices: [
          { id: 'c1', correct: true, feedbackEn: '好，谢谢 — short and polite, exactly how people say it.', next: 'end', sentence: S('hsk1-01-rp-05', 'Anna', [T('好'), P('，'), T('谢谢'), P('。')], 'Sure, thanks.') },
          { id: 'c2', correct: false, feedbackEn: '什么咖啡？ asks "what coffee?" — Li Ming may start reading you the menu. A simple 好，谢谢 says yes to the offer.', next: 'n4', sentence: S('hsk1-01-rp-06', 'Anna', [T('什么'), B('咖啡', 'kāfēi', 'coffee (bonus word)'), P('？')], 'What coffee?') },
        ] },
        { id: 'end', speaker: 'system', summaryEn: 'You introduced yourself to a new colleague and accepted a coffee — in Chinese.' },
      ] },
    { id: 'hsk1-01-blk-writing', type: 'writing', titleEn: 'Writing: stroke order (optional)', charIds: ['你', '好', '我', '也'], mode: 'trace' },
    { id: 'hsk1-01-blk-quiz', type: 'quiz', titleEn: 'Lesson check', items: [
      item('hsk1-01-q1', 'choose-meaning', '认识你很高兴 means…', ['Nice to meet you', 'What is your name?', 'Thank you'], 'Nice to meet you', { dictId: 'w-renshi' }),
      item('hsk1-01-q2', 'choose-pinyin', '谢谢 is pronounced…', ['xièxie', 'xīexie', 'shèshie'], 'xièxie', { dictId: 'w-xiexie' }),
      item('hsk1-01-q3', 'fill-blank', '你叫 ___ 名字？', ['什么', '也', '很'], '什么', { dictId: 'w-shenme' }),
      item('hsk1-01-q4', 'tone-choice', '你好 written nǐ hǎo is spoken…', ['ní hǎo', 'nǐ hǎo (both dip)', 'nì hào'], 'ní hǎo', { dictId: 'w-nihao', explainEn: '3rd + 3rd tone: the first becomes 2nd tone when spoken.' }),
      item('hsk1-01-q5', 'choose-meaning', '我也很高兴 means…', ['Me too / I am happy too', 'I am very tall', 'I know you'], 'Me too / I am happy too', { dictId: 'w-ye' }),
    ] },
  ],
};

const digitTokens = (digits) => [...digits].map((d) => {
  const hanzi = '零一二三四五六七八九'[Number(d)];
  const tok = T(hanzi);
  if (d === '1') { tok.spokenPinyin = 'yāo'; tok.sandhiNote = 'In phone numbers, 一 is read yāo so it is not confused with 七 qī.'; }
  return tok;
});
const L2 = {
  ...lessonBase('hsk1-02', 'hsk1', 102, 'Numbers, age & exchanging contacts', '电话和年龄',
    'Say numbers, give your phone number digit by digit, and talk about age.', planIds[1].wordIds, ['g-duoshao'],
    "WeChat is China's everyday super-app: messaging, payments and contacts live in one place. Exchanging WeChat is often more useful than a phone number, and scanning a QR code beats typing digits in a noisy room."),
  blocks: [
    { id: 'hsk1-02-blk-dialogue', type: 'dialogue', titleEn: 'Dialogue: let us stay in touch',
      sceneEn: 'After coffee, Anna and Li Ming swap contact details. Bonus word: 微信 Wēixìn = WeChat (not in your 300 list — in China, this is the number that matters).',
      sentences: [
        S('hsk1-02-dlg-01', '李明', [T('你'), T('的'), T('电话'), T('是'), T('多少'), P('？')], 'What is your phone number?'),
        S('hsk1-02-dlg-02', 'Anna', [T('我'), T('的'), T('电话'), T('是'), ...digitTokens('13820774561'), P('。')], 'My number is 138 2077 4561.'),
        S('hsk1-02-dlg-03', '李明', [T('你'), T('有'), B('微信', 'Wēixìn', 'WeChat (bonus word)'), T('吗'), P('？')], 'Do you have WeChat?'),
        S('hsk1-02-dlg-04', 'Anna', [T('有'), P('。'), T('我'), T('的'), B('微信', 'Wēixìn', 'WeChat (bonus word)'), T('也'), T('是'), T('这个'), T('电话'), P('。')], 'Yes — my WeChat is this same number.'),
        S('hsk1-02-dlg-05', '李明', [T('好'), P('，'), T('谢谢'), P('。'), T('你'), T('今年'), T('多少'), T('岁'), P('？')], 'Great, thanks. How old are you this year?'),
        S('hsk1-02-dlg-06', 'Anna', [T('我'), T('三'), T('十'), T('岁'), P('。'), T('你'), T('呢'), P('？')], 'I am thirty. And you?'),
        S('hsk1-02-dlg-07', '李明', [T('我'), T('也'), T('三'), T('十'), T('岁'), P('。')], 'I am thirty too.'),
      ] },
    { id: 'hsk1-02-blk-vocab', type: 'vocab', titleEn: 'New words: numbers first', wordIds: planIds[1].wordIds },
    { id: 'hsk1-02-blk-grammar', type: 'grammar', titleEn: 'Grammar: 多少 asks "how much / what number"', grammarPointId: 'g-duoshao',
      explainEn: '多少 duōshao asks for a number: 你的电话是多少？ (what is your number), 你多少岁？ (how old). Age is number + 岁: 三十岁 = thirty years old — no verb "am" needed, 我三十岁 is a complete sentence. Phone numbers are read digit by digit, and 一 is read yāo (not yī) so nobody hears 七 qī. Big numbers: 十 shí = 10, 二十 = 20, 一百 yìbǎi = 100 (一 becomes yì before a 3rd/4th tone — you will hear it, do not stress about producing it yet).',
      pattern: '多少 + noun · number + 岁 · digits one by one',
      examples: [
        S('hsk1-02-gr-01', null, [T('你'), T('多少'), T('岁'), P('？')], 'How old are you?'),
        S('hsk1-02-gr-02', null, [T('我'), T('二'), T('十'), T('五'), T('岁'), P('。')], 'I am twenty-five.'),
        S('hsk1-02-gr-03', null, [T('一'), T('百'), T('块'), T('钱'), P('。')], 'One hundred yuan. (preview: 块/钱 come in lesson 8)'),
      ],
      items: [
        item('hsk1-02-gr-d1', 'fill-blank', '你的电话是 ___？', ['多少', '什么', '几岁'], '多少', { dictId: 'w-duoshao' }),
        item('hsk1-02-gr-d2', 'choose-meaning', '我三十岁 means…', ['I am thirty years old', 'I have thirty phones', 'I am number thirty'], 'I am thirty years old', { dictId: 'w-sui' }),
      ] },
    { id: 'hsk1-02-blk-listening', type: 'listening', titleEn: 'Listening: catch the digits', items: [
      item('hsk1-02-l1', 'dictation', 'Which number did you hear?', ['138', '183', '318'], '138',
        { dictId: 'w-san', sentence: S('hsk1-02-ls-01', null, digitTokens('138'), '138') }),
      item('hsk1-02-l2', 'choose-meaning', 'How old is she?', ['25', '52', '20'], '25',
        { dictId: 'w-sui', sentence: S('hsk1-02-ls-02', 'Anna', [T('我'), T('二'), T('十'), T('五'), T('岁'), P('。')], 'I am twenty-five.') }),
      item('hsk1-02-l3', 'choose-meaning', 'What is he asking?', ['What is your phone number?', 'How old are you?', 'Do you have WeChat?'], 'What is your phone number?',
        { dictId: 'w-dianhua', sentence: S('hsk1-02-ls-03', '李明', [T('你'), T('的'), T('电话'), T('是'), T('多少'), P('？')], 'What is your phone number?') }),
    ] },
    { id: 'hsk1-02-blk-speaking', type: 'speaking', titleEn: 'Speaking: shadow and compare', sentenceIds: ['hsk1-02-dlg-02', 'hsk1-02-dlg-06'] },
    { id: 'hsk1-02-blk-roleplay', type: 'roleplay', titleEn: 'Roleplay: swap contacts', sceneEn: 'Li Ming asks for your number so he can add you on WeChat.',
      startNodeId: 'n1', nodes: [
        { id: 'n1', speaker: 'npc', sentence: S('hsk1-02-rp-01', '李明', [T('你'), T('有'), B('微信', 'Wēixìn', 'WeChat (bonus word)'), T('吗'), P('？'), T('你'), T('的'), T('电话'), T('是'), T('多少'), P('？')], 'Do you have WeChat? What is your number?'), next: 'n2' },
        { id: 'n2', speaker: 'learner', promptEn: 'Say yes, and give your number: 138 2077 4561.', speakMode: 'choice-then-record', choices: [
          { id: 'c1', correct: true, feedbackEn: 'Digits one by one, 一 read as yāo. Perfect.', next: 'n3', sentence: S('hsk1-02-rp-02', 'Anna', [T('有'), P('。'), T('我'), T('的'), T('电话'), T('是'), ...digitTokens('13820774561'), P('。')], 'Yes. My number is 138 2077 4561.') },
          { id: 'c2', correct: false, feedbackEn: '一千三百八… congratulations, you just read your phone number as a maths problem. Numbers go digit by digit: 一三八…', next: 'n2', sentence: S('hsk1-02-rp-03', 'Anna', [T('我'), T('的'), T('电话'), T('是'), T('一'), T('百'), T('三'), T('十'), T('八'), P('。')], '(reads 138 as one hundred thirty-eight)') },
        ] },
        { id: 'n3', speaker: 'npc', sentence: S('hsk1-02-rp-04', '李明', [T('好'), P('，'), T('谢谢'), P('！')], 'Great, thanks!'), next: 'end' },
        { id: 'end', speaker: 'system', summaryEn: 'You exchanged contact details — the most useful survival skill in China.' },
      ] },
    { id: 'hsk1-02-blk-writing', type: 'writing', titleEn: 'Writing: stroke order (optional)', charIds: ['一', '二', '三', '五', '六'], mode: 'trace' },
    { id: 'hsk1-02-blk-quiz', type: 'quiz', titleEn: 'Lesson check', items: [
      item('hsk1-02-q1', 'choose-meaning', '七 means…', ['seven', 'one', 'ten'], 'seven', { dictId: 'w-qi' }),
      item('hsk1-02-q2', 'choose-pinyin', '手机 (mobile phone) is…', ['shǒujī', 'shōujī', 'sǒujī'], 'shǒujī', { dictId: 'w-shouji' }),
      item('hsk1-02-q3', 'fill-blank', '你今年多少 ___？', ['岁', '电话', '十'], '岁', { dictId: 'w-sui' }),
      item('hsk1-02-q4', 'tone-choice', 'In a phone number, 一 is read…', ['yāo', 'yī', 'yì'], 'yāo', { dictId: 'w-yi', explainEn: 'yāo avoids confusion with 七 qī on a bad line.' }),
      item('hsk1-02-q5', 'choose-meaning', '零 means…', ['zero', 'six', 'nine'], 'zero', { dictId: 'w-ling' }),
    ] },
  ],
};

const L3 = {
  ...lessonBase('hsk1-03', 'hsk1', 103, 'Talking about family', '我的家人',
    'Say how many people are in your family and who they are.', planIds[2].wordIds, ['g-de-you'],
    "Chinese family words are precise: older and younger brothers and sisters have different names, so 哥哥 and 弟弟 are not interchangeable. Asking about family is normal friendly small talk, not prying, in everyday conversation."),
  blocks: [
    { id: 'hsk1-03-blk-dialogue', type: 'dialogue', titleEn: 'Dialogue: family chat over lunch',
      sceneEn: 'At lunch, Anna and Li Ming talk about their families — a favourite topic with new friends in China.',
      sentences: [
        S('hsk1-03-dlg-01', 'Anna', [T('你'), T('家'), T('有'), T('几'), T('口'), T('人'), P('？')], 'How many people are in your family?'),
        S('hsk1-03-dlg-02', '李明', [T('我'), T('家'), T('有'), T('四'), T('口'), T('人'), P('：'), T('爸爸'), P('、'), T('妈妈'), P('、'), T('妹妹'), T('和'), T('我'), P('。')], 'Four: my dad, my mum, my younger sister and me.'),
        S('hsk1-03-dlg-03', 'Anna', [T('你'), T('妹妹'), T('多少'), T('岁'), P('？')], 'How old is your sister?'),
        S('hsk1-03-dlg-04', '李明', [T('她'), T('十'), T('五'), T('岁'), P('。'), T('你'), T('家'), T('呢'), P('？')], 'She is fifteen. What about your family?'),
        S('hsk1-03-dlg-05', 'Anna', [T('我'), T('家'), T('有'), T('三'), T('口'), T('人'), P('。'), T('我'), T('有'), T('一'), T('个'), T('哥哥'), P('。')], 'There are three of us. I have an older brother.'),
        S('hsk1-03-dlg-06', '李明', [T('你'), T('哥哥'), T('有'), T('孩子'), T('吗'), P('？')], 'Does your brother have children?'),
        S('hsk1-03-dlg-07', 'Anna', [T('有'), P('，'), T('他'), T('有'), T('一'), T('个'), T('女儿'), P('。')], 'Yes, he has a daughter.'),
      ] },
    { id: 'hsk1-03-blk-vocab', type: 'vocab', titleEn: 'New words: family', wordIds: planIds[2].wordIds },
    { id: 'hsk1-03-blk-grammar', type: 'grammar', titleEn: 'Grammar: 的 (mine/yours) and 有 (have)', grammarPointId: 'g-de-you',
      explainEn: '的 de links an owner to a thing: 我的电话 (my phone), 你的名字 (your name), 哥哥的女儿 (my brother\'s daughter). With family, 的 often drops: 我家 (my family/home), 你妹妹 (your sister) — it sounds warmer. 有 yǒu means "have": 我有一个哥哥 (I have an older brother). Counting people in a family uses 口 kǒu: 四口人 = four people in the family. 几 jǐ asks "how many" for small numbers you expect to count on fingers: 几口人？',
      pattern: '我的 / 你的 + noun · 有 + number + 个/口 + person',
      examples: [
        S('hsk1-03-gr-01', null, [T('我'), T('的'), T('手机'), P('。')], 'My mobile phone.'),
        S('hsk1-03-gr-02', null, [T('我'), T('有'), T('两'), T('个'), T('姐姐'), P('。')], 'I have two older sisters. (preview: 两 comes in lesson 21 — for quantities, two is 两 liǎng, not 二)'),
        S('hsk1-03-gr-03', null, [T('你'), T('家'), T('有'), T('几'), T('口'), T('人'), P('？')], 'How many people are in your family?'),
      ],
      items: [
        item('hsk1-03-gr-d1', 'fill-blank', '我 ___ 一个哥哥。', ['有', '是', '叫'], '有', { dictId: 'w-you' }),
        item('hsk1-03-gr-d2', 'fill-blank', '你家有几 ___ 人？', ['口', '个', '岁'], '口', { dictId: 'w-kou', explainEn: 'Family members are counted with 口.' }),
      ] },
    { id: 'hsk1-03-blk-listening', type: 'listening', titleEn: 'Listening', items: [
      item('hsk1-03-l1', 'choose-meaning', 'How many people in his family?', ['four', 'three', 'five'], 'four',
        { dictId: 'w-kou', sentence: S('hsk1-03-ls-01', '李明', [T('我'), T('家'), T('有'), T('四'), T('口'), T('人'), P('。')], 'Four people in my family.') }),
      item('hsk1-03-l2', 'choose-meaning', 'Who does she have?', ['an older brother', 'a younger sister', 'a daughter'], 'an older brother',
        { dictId: 'w-gege', sentence: S('hsk1-03-ls-02', 'Anna', [T('我'), T('有'), T('一'), T('个'), T('哥哥'), P('。')], 'I have an older brother.') }),
      item('hsk1-03-l3', 'choose-word', 'Which word means "younger sister"?', ['妹妹', '姐姐', '妈妈'], '妹妹', { dictId: 'w-meimei', sentence: S('hsk1-03-ls-03', null, [T('妹妹')], 'younger sister') }),
    ] },
    { id: 'hsk1-03-blk-speaking', type: 'speaking', titleEn: 'Speaking: shadow and compare', sentenceIds: ['hsk1-03-dlg-01', 'hsk1-03-dlg-05'] },
    { id: 'hsk1-03-blk-roleplay', type: 'roleplay', titleEn: 'Roleplay: family small talk', sceneEn: 'A colleague asks about your family over lunch. You have three people at home and an older brother.',
      startNodeId: 'n1', nodes: [
        { id: 'n1', speaker: 'npc', sentence: S('hsk1-03-rp-01', '李明', [T('你'), T('家'), T('有'), T('几'), T('口'), T('人'), P('？')], 'How many people are in your family?'), next: 'n2' },
        { id: 'n2', speaker: 'learner', promptEn: 'Say three people, and that you have an older brother.', speakMode: 'choice-then-record', choices: [
          { id: 'c1', correct: true, feedbackEn: '三口人 with 口, 一个哥哥 with 个. Exactly right.', next: 'n3', sentence: S('hsk1-03-rp-02', 'Anna', [T('我'), T('家'), T('有'), T('三'), T('口'), T('人'), P('。'), T('我'), T('有'), T('一'), T('个'), T('哥哥'), P('。')], 'Three of us. I have an older brother.') },
          { id: 'c2', correct: false, feedbackEn: '三个 人 sounds like counting chairs. Family members get 口, the measure word for mouths at the table: 三口人.', next: 'n2', sentence: S('hsk1-03-rp-03', 'Anna', [T('我'), T('家'), T('有'), T('三'), T('个'), T('人'), P('。')], '(wrong measure word for family)') },
        ] },
        { id: 'n3', speaker: 'npc', sentence: S('hsk1-03-rp-04', '李明', [T('你'), T('哥哥'), T('有'), T('孩子'), T('吗'), P('？')], 'Does your brother have children?'), next: 'n4' },
        { id: 'n4', speaker: 'learner', promptEn: 'Say yes, he has a daughter.', speakMode: 'choice-then-record', choices: [
          { id: 'c1', correct: true, feedbackEn: '有，他有一个女儿. Natural.', next: 'end', sentence: S('hsk1-03-rp-05', 'Anna', [T('有'), P('，'), T('他'), T('有'), T('一'), T('个'), T('女儿'), P('。')], 'Yes, he has a daughter.') },
          { id: 'c2', correct: false, feedbackEn: '有女儿他 — the daughter arrived before her dad did. Subject first: 他有一个女儿.', next: 'n4', sentence: S('hsk1-03-rp-06', 'Anna', [T('有'), T('女儿'), T('他'), P('。')], '(word order error)') },
        ] },
        { id: 'end', speaker: 'system', summaryEn: 'You held a family conversation — the classic Chinese small-talk topic.' },
      ] },
    { id: 'hsk1-03-blk-writing', type: 'writing', titleEn: 'Writing: stroke order (optional)', charIds: ['人', '口', '个', '有'], mode: 'trace' },
    { id: 'hsk1-03-blk-quiz', type: 'quiz', titleEn: 'Lesson check', items: [
      item('hsk1-03-q1', 'choose-meaning', '家人 means…', ['family members', 'homework', 'everyone'], 'family members', { dictId: 'w-jiaren' }),
      item('hsk1-03-q2', 'choose-pinyin', '妈妈 is pronounced…', ['māma', 'mámā', 'mǎma'], 'māma', { dictId: 'w-mama' }),
      item('hsk1-03-q3', 'fill-blank', '我 ___ 电话是138…', ['的', '有', '个'], '的', { dictId: 'w-de' }),
      item('hsk1-03-q4', 'choose-meaning', '弟弟 means…', ['younger brother', 'older brother', 'son'], 'younger brother', { dictId: 'w-didi' }),
      item('hsk1-03-q5', 'sentence-order', 'Put in order: 人 / 几 / 你家 / 有 / 口', ['你家有几口人', '几口人你家有', '你家几口人有'], '你家有几口人', { dictId: 'w-ji' }),
    ] },
  ],
};

// ================= M2 batch 1: L4-L12 =================
// Compact authoring DSL expanding to the exact L1-L3 block structure.
// Token spec: 'word word 。' strings (dict words / punctuation),
// { b: [text, pinyin, gloss] } bonus or name token (never a dictId, so it
// can never enter the 300-word list, FSRS or word audio),
// { w: '不', spokenPinyin, sandhiNote, gloss } dict word with overrides.
// Anna speaks neutral non-儿化 Mandarin; Li Ming light northern colloquial,
// consistently. Bonus words: at most 2 per lesson, glossed (bonus word).
const PUNCT = new Set([...'，。？！：、']);
function tok(spec) {
  if (typeof spec === 'string') {
    return spec.split(/\s+/).filter(Boolean).flatMap((el) =>
      PUNCT.has(el) ? [P(el)] : [T(el)]);
  }
  if (spec.b) return [B(spec.b[0], spec.b[1], spec.b[2])];
  if (spec.w) {
    const { w, gloss, ...overrides } = spec;
    return [T(w, { gloss, overrides })];
  }
  throw new Error(`bad token spec: ${JSON.stringify(spec)}`);
}
const toks = (arr) => arr.flatMap(tok);
const BU4 = { w: '不', spokenPinyin: 'bú', sandhiNote: '不 is bù, but before a 4th tone it is spoken bú.' };
const name = (t, p) => ({ b: [t, p, `${t} (name)`] });
const bonus = (t, p, g) => ({ b: [t, p, `${g} (bonus word)`] });

function m2Lesson(cfg) {
  const nn = String(cfg.n).padStart(2, '0');
  const lid = `hsk1-${nn}`;
  const sent = (kind, i, speaker, tokens, en) =>
    S(`${lid}-${kind}-${String(i).padStart(2, '0')}`, speaker, toks(tokens), en);
  const dialogue = cfg.dialogue.map(([sp, tokens, en], i) => sent('dlg', i + 1, sp, tokens, en));
  let rpSeq = 0;
  const rpSent = (speaker, tokens, en) => sent('rp', ++rpSeq, speaker, tokens, en);
  const nodes = [];
  cfg.roleplay.turns.forEach((turn, ti) => {
    const npcId = `n${ti * 2 + 1}`;
    const learnerId = `n${ti * 2 + 2}`;
    const afterId = ti === cfg.roleplay.turns.length - 1 ? 'end' : `n${ti * 2 + 3}`;
    nodes.push({ id: npcId, speaker: 'npc', sentence: rpSent('李明', turn.npc[0], turn.npc[1]), next: learnerId });
    nodes.push({
      id: learnerId, speaker: 'learner', promptEn: turn.prompt, speakMode: 'choice-then-record',
      choices: turn.choices.map(([correct, tokens, en, feedbackEn], ci) => ({
        id: `c${ci + 1}`, correct, feedbackEn, next: correct ? afterId : learnerId,
        sentence: rpSent('Anna', tokens, en),
      })),
    });
  });
  nodes.push({ id: 'end', speaker: 'system', summaryEn: cfg.roleplay.summary });
  return {
    ...lessonBase(lid, 'hsk1', 100 + cfg.n, planIds[cfg.n - 1].titleEn, cfg.titleZh, cfg.canDo,
      planIds[cfg.n - 1].wordIds, [cfg.grammarId], cfg.culture),
    blocks: [
      { id: `${lid}-blk-dialogue`, type: 'dialogue', titleEn: cfg.dialogueTitle, sceneEn: cfg.scene, sentences: dialogue },
      { id: `${lid}-blk-vocab`, type: 'vocab', titleEn: 'New words', wordIds: planIds[cfg.n - 1].wordIds },
      { id: `${lid}-blk-grammar`, type: 'grammar', titleEn: cfg.grammar.title, grammarPointId: cfg.grammarId,
        explainEn: cfg.grammar.explain, pattern: cfg.grammar.pattern,
        examples: cfg.grammar.examples.map(([tokens, en], i) => sent('gr', i + 1, null, tokens, en)),
        items: cfg.grammar.drills.map(([kind, prompt, options, answer, extra], i) =>
          item(`${lid}-gr-d${i + 1}`, kind, prompt, options, answer, extra)) },
      { id: `${lid}-blk-listening`, type: 'listening', titleEn: 'Listening',
        items: cfg.listening.map(([kind, prompt, options, answer, dictId, speaker, tokens, en, explainEn], i) =>
          item(`${lid}-l${i + 1}`, kind, prompt, options, answer,
            { dictId, sentence: sent('ls', i + 1, speaker, tokens, en), ...(explainEn ? { explainEn } : {}) })) },
      { id: `${lid}-blk-speaking`, type: 'speaking', titleEn: 'Speaking: shadow and compare',
        sentenceIds: cfg.speaking.map((i) => dialogue[i].id) },
      { id: `${lid}-blk-roleplay`, type: 'roleplay', titleEn: cfg.roleplay.title, sceneEn: cfg.roleplay.scene,
        startNodeId: 'n1', nodes },
      { id: `${lid}-blk-writing`, type: 'writing', titleEn: 'Writing: stroke order (optional)', charIds: cfg.writing, mode: 'trace' },
      { id: `${lid}-blk-quiz`, type: 'quiz', titleEn: 'Lesson check',
        items: cfg.quiz.map(([kind, prompt, options, answer, dictId, explainEn], i) =>
          item(`${lid}-q${i + 1}`, kind, prompt, options, answer,
            { dictId, ...(explainEn ? { explainEn } : {}) })) },
    ],
  };
}

const L4 = m2Lesson({
  n: 4, titleZh: '你是哪国人？', canDo: 'Say where you are from, and where people and things are.',
  grammarId: 'g-shi-zai',
  culture: '汉语 is the formal, exam-style name for the language. In conversation, compliments and daily talk use 中文: 你的中文很好. Use 汉语 in class names, tests and official contexts.',
  dialogueTitle: 'Dialogue: where are you from?',
  scene: 'In the office kitchen, Li Ming asks Anna where she is from. Bonus word: 英国 Yīngguó = the UK (not in your 300 list — tap it anyway).',
  dialogue: [
    ['李明', [name('Anna', 'Anna'), '， 你 是 哪 国 人 ？'], 'Anna, where are you from? (lit. You are which-country person?)'],
    ['Anna', ['我 是', bonus('英国', 'Yīngguó', 'the UK'), '人 。 你 呢 ？'], 'I am British. And you?'],
    ['李明', ['我 是 中国 人 。'], 'I am Chinese.'],
    ['Anna', ['你 家 在 哪里 ？'], 'Where is your family home?'],
    ['李明', ['我 家 在', name('北京', 'Běijīng'), '。 你 的 中文 很 好 ！'], 'My family is in Beijing. Your Chinese is very good!'],
    ['Anna', ['谢谢 ！ 我 的 中文 不 好 。'], 'Thanks! My Chinese is not good. (The humble reply — very common.)'],
    ['李明', ['这 是 你 的 手机 吗 ？'], 'Is this your phone?'],
    ['Anna', [BU4, '是 。 那 是 我 的 手机 。'], 'No. That is my phone.'],
  ],
  grammar: {
    title: 'Grammar: 是 (identity) vs 在 (location)',
    explain: '是 shì links who/what something is: 我是中国人 (I am Chinese), 这是我的手机 (this is my phone). 在 zài says where something is: 我家在北京 (my family home is in Beijing). Mixing them up is the classic beginner tell — a person 是 a nationality, but 在 a place. 哪国人 asks nationality: 你是哪国人？ Answer 我是 + country + 人. 这 zhè (this, near you) and 那 nà (that, over there) point at things. And say 中文 in conversation; 汉语 is the formal/exam name for the language — same language, different outfit.',
    pattern: '我是 + country + 人 · place/person + 在 + place · 这是 / 那是',
    examples: [
      [['我 是', bonus('英国', 'Yīngguó', 'the UK'), '人 。'], 'I am British.'],
      [['我 的 家人 在 中国 。'], 'My family is in China.'],
      [['我 学习 汉语 。'], 'I study Chinese. (preview: 学习 comes in lesson 12; 汉语 is the formal name)'],
    ],
    drills: [
      ['fill-blank', '我家 ___ 北京。(My family home is in Beijing.)', ['在', '是', '哪'], '在', { dictId: 'w-zai-2', explainEn: 'Location takes 在, identity takes 是.' }],
      ['choose-meaning', '你是哪国人？ asks…', ['Where are you from?', 'Where is your home?', 'What is your name?'], 'Where are you from?', { dictId: 'w-na' }],
    ],
  },
  listening: [
    ['choose-meaning', 'What did he say?', ['I am Chinese.', 'I am in China.', 'My family is in Beijing.'], 'I am Chinese.', 'w-zhongguo', '李明', ['我 是 中国 人 。'], 'I am Chinese.'],
    ['choose-meaning', 'What is she asking?', ['Where is your family home?', 'How many people in your family?', 'Is this your phone?'], 'Where is your family home?', 'w-nali', 'Anna', ['你 家 在 哪里 ？'], 'Where is your family home?'],
    ['choose-meaning', 'What did she say?', ['That is my phone.', 'This is your phone.', 'My phone is in Beijing.'], 'That is my phone.', 'w-na-2', 'Anna', ['那 是 我 的 手机 。'], 'That is my phone.'],
  ],
  speaking: [0, 7],
  roleplay: {
    title: 'Roleplay: where are you from?', scene: 'A colleague is making small talk. You are Anna, from the UK; your family is in the UK.',
    turns: [
      { npc: [[name('Anna', 'Anna'), '， 你 是 哪 国 人 ？'], 'Anna, where are you from?'],
        prompt: 'Say you are British.',
        choices: [
          [true, ['我 是', bonus('英国', 'Yīngguó', 'the UK'), '人 。'], 'I am British.', '我是英国人 — identity with 是, exactly right.'],
          [false, ['我 在', bonus('英国', 'Yīngguó', 'the UK'), '人 。'], '(wrong verb)', '我在英国人 puts you inside a British person. Location takes 在, identity takes 是: 我是英国人.'],
        ] },
      { npc: [['你 家 在 哪里 ？'], 'Where is your family home?'],
        prompt: 'Say your family home is in the UK.',
        choices: [
          [true, ['我 家 在', bonus('英国', 'Yīngguó', 'the UK'), '。'], 'My family home is in the UK.', '我家在英国 — place with 在. Perfect.'],
          [false, ['我 家 是', bonus('英国', 'Yīngguó', 'the UK'), '。'], '(wrong verb)', '我家是英国 claims your home IS the entire United Kingdom. Ambitious, but 在 is the word you want.'],
        ] },
    ],
    summary: 'You said where you are from and where your family lives — 是 for identity, 在 for place.',
  },
  writing: ['中', '国', '哪', '这'],
  quiz: [
    ['choose-meaning', '哪国人 asks about…', ['nationality', 'age', 'family size'], 'nationality', 'w-na'],
    ['choose-pinyin', '汉语 (Chinese, formal name) is pronounced…', ['Hànyǔ', 'Hányǔ', 'Hànyù'], 'Hànyǔ', 'w-hanyu'],
    ['fill-blank', '我 ___ 中国人。', ['是', '在', '哪'], '是', 'w-shi-3'],
    ['choose-meaning', '我家在北京 means…', ['My family home is in Beijing', 'I am from Beijing', 'My family is Beijing'], 'My family home is in Beijing', 'w-zai-2'],
    ['choose-meaning', '中文 means…', ['the Chinese language', 'China', 'a Chinese person'], 'the Chinese language', 'w-zhongwen'],
  ],
});

const L5 = m2Lesson({
  n: 5, titleZh: '今天星期几？', canDo: 'Talk about days, dates and years, and say when things happen.',
  grammarId: 'g-date-order',
  culture: '星期 is clear and safe, but daily speech often shortens it to 周: 下周见, see you next week. 礼拜 also appears, especially in older or northern speech. All three mean week.',
  dialogueTitle: 'Dialogue: checking the calendar',
  scene: 'Anna and Li Ming look at the office calendar on Friday 5 December. Bonus word: 周末 zhōumò = weekend.',
  dialogue: [
    ['李明', ['今天 是 几 月 几 号 ？'], 'What is the date today?'],
    ['Anna', ['今天 是 十 二 月 五 号 ， 星期 五 。'], 'Today is 5 December, Friday.'],
    ['李明', ['明天 呢 ？ 明天 星期 几 ？'], 'And tomorrow? What day is tomorrow?'],
    ['Anna', ['明天 星期 六 。 昨天 星期 四 。'], 'Tomorrow is Saturday. Yesterday was Thursday.'],
    ['李明', ['你 今年 三 十 岁 吗 ？'], 'Are you thirty this year?'],
    ['Anna', ['是 。 我 去年 二 十 九 岁 ， 明年 三 十 一 岁 。'], 'Yes. I was twenty-nine last year, and I will be thirty-one next year.'],
    ['李明', ['你 在 中国 有 几 年 ？'], 'How many years have you been in China?'],
    ['Anna', [{ w: '一', spokenPinyin: 'yì', sandhiNote: '一 is yī alone, but before a 1st/2nd/3rd tone it is spoken yì: 一年 yì nián.' }, '年 。 明天 是', bonus('周末', 'zhōumò', 'weekend'), '， 我 很 高兴 。'], 'One year. Tomorrow is the weekend — I am very happy.'],
  ],
  grammar: {
    title: 'Grammar: dates run big to small',
    explain: 'Chinese dates go year → month → day, biggest first: 二零二六年十二月五号 (2026, December, 5th). Months are number + 月: 十二月 = December. Spoken dates use 号 for the day: 五号 = the 5th — 日 is for writing and 星期日. Weekdays are 星期 + number: 星期一 Monday … 星期 六 Saturday, and Sunday is 星期天 or 星期日 (both come in lesson 29). Ask with 几: 今天星期几？ (what day is it today), 几月几号？ (what date). 今年/明年/去年 slot in front of a sentence like a time stamp.',
    pattern: 'year 年 + month 月 + day 号 · 星期 + number · 今天星期几？',
    examples: [
      [['今天 是 二 零 二 六 年 十 二 月 五 号 。'], 'Today is 5 December 2026. (years are read digit by digit)'],
      [['明天 星期 六 。'], 'Tomorrow is Saturday.'],
      [[{ w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 2nd tone is spoken yì.' }, '年 有 十 二 个 月 。'], 'A year has twelve months.'],
    ],
    drills: [
      ['fill-blank', '今天是十二月五 ___。', ['号', '月', '年'], '号', { dictId: 'w-hao-2', explainEn: 'Spoken dates: number + 号 for the day of the month.' }],
      ['fill-blank', '明天 ___ 六。(Tomorrow is Saturday.)', ['星期', '今天', '号'], '星期', { dictId: 'w-xingqi' }],
    ],
  },
  listening: [
    ['choose-meaning', 'What day is it today?', ['Friday', 'Saturday', 'Thursday'], 'Friday', 'w-jintian', 'Anna', ['今天 星期 五 。'], 'Today is Friday.'],
    ['choose-meaning', 'What is the date tomorrow?', ['6 December', '12 June', '5 December'], '6 December', 'w-mingtian', 'Anna', ['明天 是 十 二 月 六 号 。'], 'Tomorrow is 6 December.'],
    ['choose-meaning', 'How old was she last year?', ['twenty-nine', 'thirty', 'thirty-one'], 'twenty-nine', 'w-qunian', 'Anna', ['我 去年 二 十 九 岁 。'], 'I was twenty-nine last year.'],
  ],
  speaking: [0, 1],
  roleplay: {
    title: 'Roleplay: what day is it?', scene: 'Li Ming is checking the calendar with you. Today is Friday 5 December; tomorrow is Saturday 6 December.',
    turns: [
      { npc: [['今天 星期 几 ？'], 'What day is it today?'],
        prompt: 'Say today is Friday.',
        choices: [
          [true, ['今天 星期 五 。'], 'Today is Friday.', '今天星期 五 — weekday in one chunk.'],
          [false, ['今天 星期 五 号 。'], '(extra 号)', '星期 五号 mixes the weekday with the date word 号. Weekdays end at the number: 星期 五.'],
        ] },
      { npc: [['明天 是 几 月 几 号 ？'], 'What is the date tomorrow?'],
        prompt: 'Say tomorrow is 6 December.',
        choices: [
          [true, ['明天 是 十 二 月 六 号 。'], 'Tomorrow is 6 December.', 'Month first, then day: 十二月六号. Big to small, always.'],
          [false, ['明天 是 六 月 十 二 号 。'], '(reversed date)', '六月十二号 is 12 June — you just moved tomorrow by six months. Chinese dates run month, then day.'],
        ] },
    ],
    summary: 'You handled weekdays and dates — month before day, 号 for the spoken date.',
  },
  writing: ['今', '明', '昨', '月'],
  quiz: [
    ['choose-meaning', '星期 means…', ['week', 'month', 'year'], 'week', 'w-xingqi'],
    ['choose-meaning', 'In 五号, 号 means…', ['day of the month (the 5th)', 'five o\'clock', 'number five phone'], 'day of the month (the 5th)', 'w-hao-2'],
    ['fill-blank', '今天 ___ 几？(What day is it today?)', ['星期', '号', '月'], '星期', 'w-xingqi'],
    ['choose-meaning', '明年 means…', ['next year', 'last year', 'this year'], 'next year', 'w-mingnian'],
    ['choose-pinyin', '昨天 (yesterday) is pronounced…', ['zuótiān', 'zuòtiān', 'zhuótiān'], 'zuótiān', 'w-zuotian'],
  ],
});

const L6 = m2Lesson({
  n: 6, titleZh: '现在几点？', canDo: 'Tell the time, and say when in the day things happen.',
  grammarId: 'g-tell-time',
  culture: 'Chinese time runs big to small: 上午九点, morning nine o\'clock, never nine in the morning. Say the part of day first, then the hour, and schedules, trains and meetings all follow that order.',
  dialogueTitle: 'Dialogue: fixing a meeting time',
  scene: 'Monday morning in the office. Anna and Li Ming fix a time to talk in the afternoon.',
  dialogue: [
    ['Anna', ['现在', { w: '几', spokenPinyin: 'jí', sandhiNote: 'Two 3rd tones in a row: the first is spoken as a 2nd tone — 几点 jí diǎn.' }, '点 ？'], 'What time is it now?'],
    ['李明', ['现在 上午 九 点 十 分 。'], 'It is 9:10 in the morning.'],
    ['Anna', ['你 上午 有 时间 吗 ？'], 'Do you have time this morning?'],
    ['李明', ['我 上午 没有 时间 。 下午 三 点 有 时间 ， 我们 有 三 十 分钟 。'], 'I have no time this morning. I have time at 3 p.m. — we have thirty minutes.'],
    ['Anna', ['好 ， 下午 三 点 。 你 早上 喝', bonus('咖啡', 'kāfēi', 'coffee'), '吗 ？'], 'OK, 3 p.m. Do you drink coffee in the morning?'],
    ['李明', ['喝 。 我 早上 七 点 喝', bonus('咖啡', 'kāfēi', 'coffee'), '， 中午 十 二 点 吃 饭 。'], 'I do. I drink coffee at seven in the morning, and eat at twelve noon.'],
    ['Anna', ['我 中午 也 喝', bonus('咖啡', 'kāfēi', 'coffee'), '， 晚上 不 喝 。'], 'I drink coffee at noon too, but not in the evening.'],
    ['李明', ['好 。 现在 九 点 十 分 ， 我们 下午 三 点 见 。'], 'Good. It is 9:10 now — see you at three this afternoon.'],
  ],
  grammar: {
    title: 'Grammar: telling the time',
    explain: 'Clock time is number + 点 (o\'clock), then number + 分 for minutes: 九点十分 = 9:10. Ask 现在几点？ (what time is it now). The part of day comes first: 上午九点 (9 a.m.), 下午三点 (3 p.m.), 晚上八点 (8 p.m.) — never after the hour like English. Duration uses 分钟 (minutes) and 小时 (hours): 三十分钟 = thirty minutes, 一个小时 = one hour. 时间 is time in general: 你有时间吗？ = do you have time?',
    pattern: '上午/中午/下午/晚上 + number 点 + number 分 · 现在几点？',
    examples: [
      [['现在 是 晚上 八 点 。'], 'It is eight in the evening now.'],
      [['我 有 三 十 分钟 。'], 'I have thirty minutes.'],
      [[{ w: '一', spokenPinyin: 'yí', sandhiNote: '一 before a 4th tone is spoken yí: 一个 yí gè.' }, '个 小时 是 六 十 分钟 。'], 'One hour is sixty minutes.'],
    ],
    drills: [
      ['fill-blank', '现在几 ___？(What time is it?)', ['点', '分', '号'], '点', { dictId: 'w-dian' }],
      ['sentence-order', 'Put in order: 三点 / 下午 / 我们 / 有时间', ['我们下午三点有时间', '三点下午我们有时间', '有时间我们三点下午'], '我们下午三点有时间', { dictId: 'w-xiawu', explainEn: 'Part of day before the hour: 下午三点.' }],
    ],
  },
  listening: [
    ['choose-meaning', 'What time is it?', ['9:10 in the morning', '10:09 in the morning', '9:10 in the evening'], '9:10 in the morning', 'w-xianzai', '李明', ['现在 上午 九 点 十 分 。'], 'It is 9:10 in the morning.'],
    ['choose-meaning', 'When does he have time?', ['3 p.m.', '3 a.m.', '30 minutes'], '3 p.m.', 'w-xiawu', '李明', ['下午 三 点 有 时间 。'], 'I have time at 3 p.m.'],
    ['choose-meaning', 'When does he drink coffee?', ['seven in the morning', 'twelve noon', 'in the evening'], 'seven in the morning', 'w-zaoshang', '李明', ['我 早上 七 点 喝', bonus('咖啡', 'kāfēi', 'coffee'), '。'], 'I drink coffee at seven in the morning.'],
  ],
  speaking: [0, 1],
  roleplay: {
    title: 'Roleplay: fix a time', scene: 'Li Ming asks the time, then whether you are free in the afternoon. It is 9:10 a.m.; you are free at 3 p.m.',
    turns: [
      { npc: [['现在 几 点 ？'], 'What time is it now?'],
        prompt: 'Say it is 9:10 in the morning.',
        choices: [
          [true, ['现在 上午 九 点 十 分 。'], 'It is 9:10 in the morning.', '上午九点十分 — part of day first, then hour, then minutes.'],
          [false, ['现在 九 点 十 分 上午 。'], '(part of day last)', '九点十分上午 puts the morning at the end, English-style. Chinese runs big to small: 上午九点十分.'],
        ] },
      { npc: [['你 下午 有 时间 吗 ？'], 'Do you have time this afternoon?'],
        prompt: 'Say yes, at three.',
        choices: [
          [true, ['有 ， 下午 三 点 有 时间 。'], 'Yes, I have time at 3 p.m.', 'Short and clear.'],
          [false, ['我 下午 三 点 时间 有 。'], '(word order error)', '时间有 at the end sounds like the time is having you. 有时间 is the chunk: 下午三点有时间.'],
        ] },
    ],
    summary: 'You told the time and fixed a meeting — part of day first, then the hour.',
  },
  writing: ['点', '分', '时', '晚'],
  quiz: [
    ['choose-meaning', 'In 九点, 点 means…', ['o\'clock', 'minute', 'a little'], 'o\'clock', 'w-dian'],
    ['fill-blank', '现在几 ___？', ['点', '号', '月'], '点', 'w-dian'],
    ['choose-meaning', '中午 means…', ['noon / midday', 'morning', 'evening'], 'noon / midday', 'w-zhongwu'],
    ['choose-pinyin', '小时 (hour) is pronounced…', ['xiǎoshí', 'xiǎoshì', 'xiāoshí'], 'xiǎoshí', 'w-xiaoshi'],
    ['choose-meaning', '晚上 means…', ['evening / night', 'early morning', 'afternoon'], 'evening / night', 'w-wanshang'],
  ],
});

const L7 = m2Lesson({
  n: 7, titleZh: '来一杯茶', canDo: 'Order food and drink, and talk about what you eat at home.',
  grammarId: 'g-chi-he',
  culture: '做饭 is cooking at home. 做菜 focuses on dishes, while busy city evenings often end with 点外卖, ordering delivery. Knowing all three matches how dinner decisions actually happen.',
  dialogueTitle: 'Dialogue: lunch at a noodle place',
  scene: 'At lunch, Anna and Li Ming order at a small noodle place. Bonus words: 杯 bēi = cup/glass (for ordering drinks), 点外卖 diǎn wàimài = order delivery.',
  dialogue: [
    ['李明', ['中午 我们 吃 面条儿 ， 好 吗 ？'], 'Shall we eat noodles at noon?'],
    ['Anna', ['好 。 我 吃 饺子 ， 你 吃 面条儿 。'], 'OK. I will have dumplings, you have noodles.'],
    ['李明', ['你 喝 茶 吗 ？ 来', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 1st tone is spoken yì: 一杯 yì bēi.' }, bonus('杯', 'bēi', 'cup (measure word for drinks)'), '茶 。'], 'Tea? A cup of tea, please. (来一杯茶 is how you order)'],
    ['Anna', ['谢谢 。 我 也 喝 水 。'], 'Thanks. I will drink water too.'],
    ['李明', ['这 家 的 包子 很 好吃 。'], 'This place\'s steamed buns are very tasty. (preview: 好吃 comes next lesson)'],
    ['Anna', ['好 ， 我 吃', { w: '一', spokenPinyin: 'yí', sandhiNote: '一 before a 4th tone is spoken yí: 一个 yí gè.' }, '个 包子 ， 不 吃 米饭 。'], 'OK, I will have a bun, not rice.'],
    ['李明', ['你 在 家 做饭 吗 ？'], 'Do you cook at home?'],
    ['Anna', ['我 不 做饭 ， 我 吃 面包 。 晚上 我', bonus('点外卖', 'diǎn wàimài', 'order delivery food'), '。'], 'I do not cook; I eat bread. In the evening I order delivery.'],
  ],
  grammar: {
    title: 'Grammar: 吃 food, 喝 drinks, 来一杯 to order',
    explain: '吃 chī is for solid food （吃饺子， 吃米饭， 吃饭 = have a meal), 喝 hē is for drinks （喝茶， 喝水）. Swapping them — 喝饺子 — gets you a smile and no dumplings. Ordering in a restaurant, 我要 (I want) can sound demanding; the everyday pattern is 来 + number + measure + item: 来一杯茶 (a cup of tea, please), 来一个包子. 饭 fàn alone means a meal or cooked rice; 米饭 is specifically cooked rice, and 做饭 is to cook.',
    pattern: '吃 + food · 喝 + drink · 来一杯/一个 + item (ordering)',
    examples: [
      [['我 吃 饭 。'], 'I am having a meal / eating.'],
      [['来', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 1st tone is spoken yì.' }, bonus('杯', 'bēi', 'cup (measure word for drinks)'), '水 ， 谢谢 。'], 'A glass of water, please.'],
      [['我 在 家 做饭 。'], 'I cook at home.'],
    ],
    drills: [
      ['fill-blank', '我 ___ 茶。(I drink tea.)', ['喝', '吃', '做饭'], '喝', { dictId: 'w-he', explainEn: 'Drinks take 喝, solid food takes 吃.' }],
      ['fill-blank', '我 ___ 饺子。(I eat dumplings.)', ['吃', '喝', '来'], '吃', { dictId: 'w-chi' }],
    ],
  },
  listening: [
    ['choose-meaning', 'What will she eat?', ['dumplings', 'noodles', 'bread'], 'dumplings', 'w-jiaozi', 'Anna', ['我 吃 饺子 。'], 'I will have dumplings.'],
    ['choose-meaning', 'What did he order?', ['a cup of tea', 'a glass of water', 'a bun'], 'a cup of tea', 'w-cha', '李明', ['来', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 1st tone is spoken yì.' }, bonus('杯', 'bēi', 'cup (measure word for drinks)'), '茶 。'], 'A cup of tea, please.'],
    ['choose-meaning', 'What does she do at home?', ['cooks', 'orders delivery', 'eats bread'], 'cooks', 'w-zuofan', 'Anna', [name('Anna', 'Anna'), '在 家 做饭 。'], 'Anna cooks at home.'],
  ],
  speaking: [2, 7],
  roleplay: {
    title: 'Roleplay: order lunch', scene: 'You are Anna at a noodle place. You want dumplings and a cup of tea; in the evening you order delivery.',
    turns: [
      { npc: [['你 吃 什么 ？'], 'What would you like to eat?'],
        prompt: 'Say dumplings, and a cup of tea.',
        choices: [
          [true, ['我 吃 饺子 ， 来', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 1st tone is spoken yì.' }, bonus('杯', 'bēi', 'cup (measure word for drinks)'), '茶 。'], 'Dumplings for me, and a cup of tea please.', '吃饺子， 来一杯茶 — ordering like a regular.'],
          [false, ['我 喝 饺子 ， 吃 茶 。'], '(吃/喝 swapped)', '喝饺子 means drinking the dumplings, and 吃茶 is eating the tea. The waiter is impressed but confused: 吃 food, 喝 drinks.'],
        ] },
      { npc: [['你 在 家 做饭 吗 ？'], 'Do you cook at home?'],
        prompt: 'Say you do not cook; in the evening you order delivery.',
        choices: [
          [true, ['我 不 做饭 ， 晚上 我', bonus('点外卖', 'diǎn wàimài', 'order delivery food'), '。'], 'I do not cook; in the evening I order delivery.', 'Honest and very city-life. 点外卖 is the phrase you will use weekly.'],
          [false, ['我 吃 做饭 。'], '(word order error)', '我吃做饭 sounds like eating the act of cooking. 做饭 is the verb: 我不做饭.'],
        ] },
    ],
    summary: 'You ordered food and drink — 吃 for food, 喝 for drinks, 来一杯 to order.',
  },
  writing: ['吃', '喝', '茶', '饭'],
  quiz: [
    ['choose-meaning', '面条儿 means…', ['noodles', 'bread', 'dumplings'], 'noodles', 'w-miantiaor'],
    ['choose-pinyin', '饺子 (dumplings) is pronounced…', ['jiǎozi', 'jiāozi', 'qiǎozi'], 'jiǎozi', 'w-jiaozi'],
    ['fill-blank', '我 ___ 茶。', ['喝', '吃', '做'], '喝', 'w-he'],
    ['choose-meaning', '包子 means…', ['steamed stuffed bun', 'cooked rice', 'tea'], 'steamed stuffed bun', 'w-baozi'],
    ['choose-meaning', '面包 means…', ['bread', 'noodles', 'a meal'], 'bread', 'w-mianbao'],
  ],
});

const L8 = m2Lesson({
  n: 8, titleZh: '这个多少钱？', canDo: 'Ask prices, bargain politely, and talk about eating out.',
  grammarId: 'g-price',
  culture: 'Textbooks say 饭馆, but friends usually suggest 出去吃, let\'s eat out, or name a 餐厅. 饭店 can also mean a hotel, so context matters when booking or meeting someone.',
  dialogueTitle: 'Dialogue: shopping, then lunch plans',
  scene: 'Anna is buying small things at a shop with Li Ming, then they plan lunch. Bonus words: 出去吃 chūqù chī = eat out, 餐厅 cāntīng = restaurant (the everyday word).',
  dialogue: [
    ['Anna', ['这个 东西 多少 钱 ？'], 'How much is this thing? (preview: 这个 comes in lesson 21)'],
    ['李明', ['五 块 五 。'], 'Five yuan fifty. (spoken prices use 块, not 元)'],
    ['Anna', ['五 块 五 ？', { w: '不', spokenPinyin: 'bú', sandhiNote: '不 before a 4th tone is spoken bú: 不贵 bú guì.' }, '贵 ， 很 便宜 。'], 'Five fifty? That is not expensive — very cheap.'],
    ['李明', ['这 家 商店 卖 的 东西 很 便宜 。'], 'The things this shop sells are very cheap.'],
    ['Anna', ['我 买 两 个 ， 十 一 块 钱 。'], 'I will buy two — eleven yuan. (preview: 两 for quantities, lesson 21)'],
    ['李明', ['中午 我们', bonus('出去吃', 'chūqù chī', 'eat out'), '， 好 吗 ？ 这 家', bonus('餐厅', 'cāntīng', 'restaurant'), '的 菜 很 好吃 。'], 'Shall we eat out at noon? This restaurant\'s dishes are very tasty.'],
    ['Anna', [bonus('餐厅', 'cāntīng', 'restaurant'), '的 菜 贵 吗 ？'], 'Are the restaurant\'s dishes expensive?'],
    ['李明', [{ w: '不', spokenPinyin: 'bú', sandhiNote: '不 before a 4th tone is spoken bú.' }, '贵 ，', { w: '一', spokenPinyin: 'yí', sandhiNote: '一 before a 4th tone is spoken yí.' }, '个 菜 二 十 块 。 那 家 饭店 也 很 好吃 。'], 'Not expensive — one dish is twenty yuan. That restaurant (饭店) is tasty too.'],
  ],
  grammar: {
    title: 'Grammar: prices with 块, and softening 贵',
    explain: 'Ask 这个多少钱？ (how much is this). Spoken prices use 块 kuài, with 毛 for ten-cent units: 五块五 = 5.50 yuan. Reading a price tag aloud with 元 sounds like a newsreader. Watch the tones: 买 mǎi (buy, 3rd tone) vs 卖 mài (sell, 4th) — the pair from Stage 0, now with real money. Calling something 贵 to a seller\'s face is blunt; soften it: 有点贵，能便宜点吗？ (a bit pricey — can you do cheaper?) That works at markets, not in fixed-price malls.',
    pattern: '这个多少钱？ · number 块 (五块五 = 5.50) · 有点贵，能便宜点吗？',
    examples: [
      [['这个 多少 钱 ？'], 'How much is this?'],
      [['十 块 钱 。'], 'Ten yuan.'],
      [[{ w: '有', gloss: 'a bit (in 有点)' }, { w: '点', gloss: 'a bit' }, '贵 ， 能 便宜', { w: '点', gloss: 'a bit' }, '吗 ？'], 'A bit pricey — can you do cheaper? (preview: 能 comes in lesson 13)'],
    ],
    drills: [
      ['fill-blank', '这个多少 ___？(How much is this?)', ['钱', '块', '贵'], '钱', { dictId: 'w-qian-3' }],
      ['tone-choice', '买 (buy) and 卖 (sell) differ by…', ['tone: mǎi vs mài', 'initial: m vs n', 'nothing'], 'tone: mǎi vs mài', { dictId: 'w-mai', explainEn: '3rd tone buys, 4th tone sells. Your wallet cares about this tone.' }],
    ],
  },
  listening: [
    ['choose-meaning', 'How much is the thing?', ['5.50 yuan', '55 yuan', '5 yuan'], '5.50 yuan', 'w-kuai', '李明', ['这个 东西 五 块 五 。'], 'This thing is five yuan fifty.'],
    ['choose-meaning', 'What did he say?', ['This restaurant\'s dishes are very tasty.', 'This shop sells cheap things.', 'That hotel is very expensive.'], 'This restaurant\'s dishes are very tasty.', 'w-cai', '李明', ['这 家', bonus('餐厅', 'cāntīng', 'restaurant'), '的 菜 很 好吃 。'], 'This restaurant\'s dishes are very tasty.'],
    ['choose-meaning', 'How much for two?', ['eleven yuan', 'ten yuan', 'five fifty'], 'eleven yuan', 'w-mai', 'Anna', ['我 买 两 个 ， 十 一 块 钱 。'], 'I will buy two — eleven yuan.'],
  ],
  speaking: [0, 5],
  roleplay: {
    title: 'Roleplay: buy two, eat out', scene: 'You are Anna in a small shop. You want to buy this thing, then agree to eat out at noon.',
    turns: [
      { npc: [['你 买 什么 ？'], 'What would you like to buy?'],
        prompt: 'Say you will buy this thing, and ask how much it is.',
        choices: [
          [true, ['我 买 这个 东西 ， 多少 钱 ？'], 'I will buy this thing. How much is it?', '买 plus 多少钱 — the complete shopping move.'],
          [false, ['我 卖 这个 东西 ， 多少 钱 ？'], '(buy/sell swapped)', '我卖这个东西 makes you the seller. Unless you work here, you want 买 mǎi, 3rd tone.'],
        ] },
      { npc: [['中午 我们', bonus('出去吃', 'chūqù chī', 'eat out'), '， 好 吗 ？'], 'Shall we eat out at noon?'],
        prompt: 'Agree, and say this restaurant\'s dishes are tasty.',
        choices: [
          [true, ['好 。 这 家', bonus('餐厅', 'cāntīng', 'restaurant'), '的 菜 很 好吃 。'], 'OK. This restaurant\'s dishes are very tasty.', '出去吃 agreed, 餐厅 named. Lunch sorted.'],
          [false, ['好 。 我 买 钱 。'], '(nonsense)', '我买钱 means buying money itself. Tempting business model, but lunch first.'],
        ] },
    ],
    summary: 'You asked a price, bought two, and agreed to eat out — 买 not 卖, prices in 块.',
  },
  writing: ['买', '卖', '钱', '贵'],
  quiz: [
    ['choose-meaning', '贵 means…', ['expensive', 'cheap', 'tasty'], 'expensive', 'w-gui'],
    ['choose-pinyin', '便宜 (cheap) is pronounced…', ['piányi', 'piànyi', 'biányi'], 'piányi', 'w-pianyi'],
    ['fill-blank', '这个多少 ___？', ['钱', '贵', '卖'], '钱', 'w-qian-3'],
    ['choose-meaning', '卖 means…', ['to sell', 'to buy', 'to eat'], 'to sell', 'w-mai-2'],
    ['choose-meaning', 'In 五块五, 块 is…', ['the spoken yuan unit', 'a shop', 'a dish'], 'the spoken yuan unit', 'w-kuai'],
  ],
});

const L9 = m2Lesson({
  n: 9, titleZh: '坐高铁去上海', canDo: 'Talk about trips: going, coming back, and how you travel.',
  grammarId: 'g-qu-lai',
  culture: '出租车 names the vehicle, but daily plans use the verb 打车, to hail a ride, usually by app. 网约车 is the ride-hailing car itself. People rarely flag taxis at the kerb now.',
  dialogueTitle: 'Dialogue: a day trip to Shanghai',
  scene: 'Anna and Li Ming plan tomorrow\'s day trip. Bonus words: 高铁 gāotiě = high-speed rail, 打车 dǎ chē = hail a ride / take a taxi.',
  dialogue: [
    ['李明', ['明天 我们 去', name('上海', 'Shànghǎi'), '， 好 吗 ？'], 'Shall we go to Shanghai tomorrow?'],
    ['Anna', ['好 。 我们 坐', bonus('高铁', 'gāotiě', 'high-speed rail'), '去 吗 ？'], 'OK. Are we going by high-speed rail?'],
    ['李明', ['坐', bonus('高铁', 'gāotiě', 'high-speed rail'), '去 ， 两 个 小时 到 。'], 'By high-speed rail — two hours to get there.'],
    ['Anna', ['我们 几 点 到', name('上海', 'Shànghǎi'), '？'], 'What time do we arrive in Shanghai?'],
    ['李明', ['上午 十 点 到 。 明天 早上 七 点 ， 我们', bonus('打车', 'dǎ chē', 'hail a ride / take a taxi'), '去 坐', bonus('高铁', 'gāotiě', 'high-speed rail'), '。'], 'We arrive at ten in the morning. Tomorrow at seven we take a taxi to the high-speed train.'],
    ['Anna', ['好 。 你 开车 吗 ？'], 'OK. Are you driving?'],
    ['李明', ['我 不 开车 ， 我们 坐 出租车 。 晚上 我们 坐 飞机 回 来 。'], 'I am not driving; we take a taxi. In the evening we fly back.'],
    ['Anna', ['好 ， 晚上 九 点 到', name('北京', 'Běijīng'), '。'], 'OK — back in Beijing at nine in the evening.'],
  ],
  grammar: {
    title: 'Grammar: 去/来/回 and 坐 + vehicle',
    explain: '去 qù is go (away from here), 来 lái is come (towards here), 回 huí is go back: 回来 = come back, 回家 = go home. For transport, 坐 zuò (sit) + vehicle covers almost everything: 坐火车 (train), 坐飞机 (plane), 坐出租车 (taxi) — you sit in all of them. 开车 is to drive yourself. 到 dào is arrive: 上午十点到 = arrive at ten. Daily plans use the verbs 打车 (hail a ride) and 高铁 (high-speed rail) more than the textbook vehicle names.',
    pattern: '去/来/回 + place · 坐 + vehicle · time + 到',
    examples: [
      [['我 坐 火车 去', name('上海', 'Shànghǎi'), '。'], 'I am taking the train to Shanghai.'],
      [[name('李明', 'Lǐ Míng'), '开车 来 。'], 'Li Ming is driving here.'],
      [['我们 晚上 回 来 。'], 'We come back in the evening.'],
    ],
    drills: [
      ['fill-blank', '我们坐 ___ 去上海。(We take the train to Shanghai.)', ['火车', '飞机', '茶'], '火车', { dictId: 'w-huoche' }],
      ['fill-blank', '晚上我们坐飞机回 ___。', ['来', '去', '到'], '来', { dictId: 'w-lai', explainEn: '回来 = come back, towards where you are speaking.' }],
    ],
  },
  listening: [
    ['choose-meaning', 'How are they travelling?', ['by high-speed rail', 'by plane', 'by taxi'], 'by high-speed rail', 'w-zuo', '李明', ['我们 坐', bonus('高铁', 'gāotiě', 'high-speed rail'), '去', name('上海', 'Shànghǎi'), '。'], 'We take high-speed rail to Shanghai.'],
    ['choose-meaning', 'When do they take a taxi?', ['seven tomorrow morning', 'ten tomorrow morning', 'nine in the evening'], 'seven tomorrow morning', 'w-chuzuche', '李明', ['明天 早上 七 点 ， 我们', bonus('打车', 'dǎ chē', 'hail a ride / take a taxi'), '。'], 'Tomorrow at seven in the morning, we take a taxi.'],
    ['choose-meaning', 'When does the plane arrive?', ['nine in the evening', 'ten in the morning', 'seven in the morning'], 'nine in the evening', 'w-feiji', 'Anna', ['飞机 晚上 九 点 到 。'], 'The plane arrives at nine in the evening.'],
  ],
  speaking: [1, 4],
  roleplay: {
    title: 'Roleplay: plan the trip', scene: 'Li Ming suggests Shanghai tomorrow by high-speed rail, flying back in the evening. You agree to both.',
    turns: [
      { npc: [['明天 我们 坐', bonus('高铁', 'gāotiě', 'high-speed rail'), '去', name('上海', 'Shànghǎi'), '， 好 吗 ？'], 'Shall we take high-speed rail to Shanghai tomorrow?'],
        prompt: 'Agree, and say you will take a taxi to the train.',
        choices: [
          [true, ['好 。 我们', bonus('打车', 'dǎ chē', 'hail a ride / take a taxi'), '去 坐', bonus('高铁', 'gāotiě', 'high-speed rail'), '。'], 'OK. We take a taxi to the high-speed train.', '打车去坐高铁 — exactly how people actually say it.'],
          [false, ['好 。 我们 坐 车', name('上海', 'Shànghǎi'), '去 。'], '(word order error)', '坐车上海去 parks Shanghai in the middle of the sentence. Destination last: 坐高铁去上海.'],
        ] },
      { npc: [['晚上 我们 坐 飞机 回 来 ， 好 吗 ？'], 'Shall we fly back in the evening?'],
        prompt: 'Agree, and say the plane arrives in Beijing at nine.',
        choices: [
          [true, ['好 ， 飞机 晚上 九 点 到', name('北京', 'Běijīng'), '。'], 'OK, the plane arrives in Beijing at nine in the evening.', '坐飞机回来, 九点到. Trip planned.'],
          [false, ['好 ， 我 回 来 飞机 坐 。'], '(word order error)', '我回来飞机坐 sounds like the plane is sitting on you. 坐飞机回来: sit, plane, come back.'],
        ] },
    ],
    summary: 'You planned a whole day trip — 高铁 there, 飞机 back, 打车 to the station.',
  },
  writing: ['去', '来', '车', '到'],
  quiz: [
    ['choose-meaning', '飞机 means…', ['airplane', 'train', 'taxi'], 'airplane', 'w-feiji'],
    ['choose-pinyin', '出租车 (taxi) is pronounced…', ['chūzūchē', 'chūzúchē', 'qūzūchē'], 'chūzūchē', 'w-chuzuche'],
    ['fill-blank', '我们坐 ___ 去上海。', ['火车', '茶', '房间'], '火车', 'w-huoche'],
    ['choose-meaning', '到 means…', ['to arrive / reach', 'to drive', 'to come back'], 'to arrive / reach', 'w-dao'],
    ['choose-meaning', '开车 means…', ['to drive a car', 'to take a taxi', 'to open a car door'], 'to drive a car', 'w-kaiche'],
  ],
});

const L10 = m2Lesson({
  n: 10, titleZh: '学校和医院', canDo: 'Describe rooms and places around town, and ask where things are.',
  grammarId: 'g-place-you',
  culture: '卫生间 is the polite sign on the door, but asking a person, 厕所在哪里 sounds normal and direct. In smart hotels, 卫生间 or 洗手间 may feel more polished.',
  dialogueTitle: 'Dialogue: Anna\'s flat and neighbourhood',
  scene: 'Li Ming visits Anna\'s flat, then asks about the neighbourhood. Bonus words: 厕所 cèsuǒ = toilet (survival word), 旁边 pángbiān = next to / beside.',
  dialogue: [
    ['李明', ['这 是 你 的 房间 吗 ？'], 'Is this your room?'],
    ['Anna', ['是 。 房间 里 有 桌子 和 椅子 。'], 'Yes. There is a table and chairs in the room. (preview: 里/和 come in lessons 22/27)'],
    ['李明', ['桌子 上 有 杯子 。'], 'There is a cup on the table. (preview: 上 in lesson 22)'],
    ['Anna', ['杯子 里 有 茶 。 你 喝 茶 吗 ？'], 'There is tea in the cup. Would you like tea?'],
    ['李明', ['谢谢 。', bonus('厕所', 'cèsuǒ', 'toilet'), '在 哪里 ？'], 'Thanks. Where is the toilet?'],
    ['Anna', ['在 那里 。'], 'Over there. (preview: 那里 in lesson 30)'],
    ['李明', ['书店 和 医院 在 哪里 ？'], 'Where are the bookshop and the hospital?'],
    ['Anna', ['书店 在 大学 里 ， 医院 在 学校', bonus('旁边', 'pángbiān', 'next to / beside'), '。'], 'The bookshop is in the university, and the hospital is next to the school.'],
  ],
  grammar: {
    title: 'Grammar: place + 有 + thing (there is…)',
    explain: 'To say what exists somewhere, put the place first: 房间里有桌子 (in the room there is a table), 桌子上有杯子 (on the table there is a cup). English starts with "there is"; Chinese starts with the place. For where a known place is, use 在 from lesson 4: 书店在大学里 (the bookshop is in the university). Place words like 学校， 医院， 大学， 书店 all end in a "place" character — 校 school, 院 institution, 店 shop — so new place words get easier to guess.',
    pattern: 'place 里/上 + 有 + thing · place + 在 + place',
    examples: [
      [['房间 里 有 桌子 。'], 'There is a table in the room.'],
      [['书店 在 大学 里 。'], 'The bookshop is in the university.'],
      [['桌子 上 有 两 个 杯子 。'], 'There are two cups on the table.'],
    ],
    drills: [
      ['fill-blank', '房间里 ___ 桌子。(There is a table in the room.)', ['有', '是', '在'], '有', { dictId: 'w-you', explainEn: 'Existence in a place takes 有, place first.' }],
      ['choose-meaning', '医院在学校旁边 means…', ['The hospital is next to the school', 'The school is in the hospital', 'There is a hospital in the school'], 'The hospital is next to the school', { dictId: 'w-yiyuan' }],
    ],
  },
  listening: [
    ['choose-meaning', 'What is in the room?', ['a table and chairs', 'a bed and a cup', 'a bookshop'], 'a table and chairs', 'w-fangjian', 'Anna', ['房间 里 有 桌子 和 椅子 。'], 'There is a table and chairs in the room.'],
    ['choose-meaning', 'Where is the bookshop?', ['in the university', 'next to the hospital', 'in the school'], 'in the university', 'w-shudian', 'Anna', ['书店 在 大学 里 。'], 'The bookshop is in the university.'],
    ['choose-meaning', 'What is he asking?', ['Where is the toilet?', 'Where is the hospital?', 'Is this your room?'], 'Where is the toilet?', 'w-nali', '李明', [bonus('厕所', 'cèsuǒ', 'toilet'), '在 哪里 ？'], 'Where is the toilet?'],
  ],
  speaking: [1, 7],
  roleplay: {
    title: 'Roleplay: show a guest around', scene: 'Li Ming is visiting your flat. Confirm it is your room, then tell him where the bookshop is.',
    turns: [
      { npc: [['这 是 你 的 房间 吗 ？'], 'Is this your room?'],
        prompt: 'Say yes, and that there is a table and chairs in the room.',
        choices: [
          [true, ['是 。 房间 里 有 桌子 和 椅子 。'], 'Yes. There is a table and chairs in the room.', 'Place first, then 有. Exactly the pattern.'],
          [false, ['是 。 桌子 在 房间 上 。'], '(wrong position word)', '桌子在房间上 puts the table on top of the room, roof included. Inside is 里: 房间里有桌子.'],
        ] },
      { npc: [['书店 在 哪里 ？'], 'Where is the bookshop?'],
        prompt: 'Say the bookshop is in the university.',
        choices: [
          [true, ['书店 在 大学 里 。'], 'The bookshop is in the university.', '书店在大学里 — small place, big place, clear.'],
          [false, ['大学 在 书店 里 。'], '(reversed)', '大学在书店里 squeezes a whole university inside a bookshop. Impressive shelving, wrong sentence.'],
        ] },
    ],
    summary: 'You described a room and located places — place first, then 有 or 在.',
  },
  writing: ['房', '桌', '椅', '杯'],
  quiz: [
    ['choose-meaning', '医院 means…', ['hospital', 'school', 'university'], 'hospital', 'w-yiyuan'],
    ['choose-pinyin', '书店 (bookshop) is pronounced…', ['shūdiàn', 'shūdiǎn', 'sūdiàn'], 'shūdiàn', 'w-shudian'],
    ['fill-blank', '桌子上有 ___。', ['杯子', '学校', '医院'], '杯子', 'w-beizi'],
    ['choose-meaning', '大学 means…', ['university', 'school', 'room'], 'university', 'w-daxue'],
    ['choose-pinyin', '椅子 (chair) is pronounced…', ['yǐzi', 'yīzi', 'yìzi'], 'yǐzi', 'w-yizi'],
  ],
});

const L11 = m2Lesson({
  n: 11, titleZh: '大家好', canDo: 'Introduce people, and address teachers and guests politely.',
  grammarId: 'g-nin-titles',
  culture: '老师 is not only for schoolteachers. It politely addresses doctors, editors, trainers and other skilled professionals. It signals respect without needing their exact job title, especially in formal service settings.',
  dialogueTitle: 'Dialogue: introductions at a team dinner',
  scene: 'Li Ming introduces Anna to colleagues and guests at a team dinner. Bonus phrase in the grammar: 怎么称呼 = how should I address you?',
  dialogue: [
    ['李明', ['大家 好 ， 这 是 我 的 朋友', name('Anna', 'Anna'), '。'], 'Hello everyone, this is my friend Anna.'],
    ['Anna', ['你们 好 ， 我 是', name('Anna', 'Anna'), '。'], 'Hello everyone, I am Anna.'],
    ['李明', ['这 是', name('王', 'Wáng'), '老师 ， 她 是 大学 老师 。'], 'This is Teacher Wang; she is a university teacher. (preview: 她 in lesson 25)'],
    ['Anna', [name('王', 'Wáng'), '老师 ， 您 好 ！'], 'Teacher Wang, hello! (您 = polite you)'],
    ['李明', ['这 是 我 的 同学', name('小王', 'Xiǎo Wáng'), '， 他 是 学生 。 他 的 女朋友 也 来 。'], 'This is my classmate Xiao Wang; he is a student. His girlfriend is coming too.'],
    ['Anna', ['你 好 。 我 的 男朋友 在', bonus('英国', 'Yīngguó', 'the UK'), '。'], 'Hello. My boyfriend is in the UK.'],
    ['李明', ['这 是', name('张', 'Zhāng'), '先生 ， 这 是', name('李', 'Lǐ'), '女士 。'], 'This is Mr Zhang, and this is Ms Li.'],
    ['Anna', [name('张', 'Zhāng'), '先生 、', name('李', 'Lǐ'), '女士 ， 你们 好 ！'], 'Mr Zhang, Ms Li, hello!'],
  ],
  grammar: {
    title: 'Grammar: 您, 你们, 大家 and titles',
    explain: '您 nín is the polite "you" for elders, teachers, customers and officials: 王老师，您好. With colleagues and friends, plain 你 is normal — 您 everywhere creates distance. 你们 is "you" plural, and 大家好 (hello everyone) opens any group greeting. Titles go after the surname: 王老师 (Teacher Wang), 张先生 (Mr Zhang), 李女士 (Ms Li) — never before it. Meeting an older or business contact, 怎么称呼？ (how should I address you?) is more respectful than 你叫什么名字？',
    pattern: 'surname + 老师/先生/女士 · 您好 (polite) · 大家好 / 你们好',
    examples: [
      [[name('王', 'Wáng'), '老师 ， 您 好 ！'], 'Teacher Wang, hello!'],
      [['请问 ， 怎么', bonus('称呼', 'chēnghu', 'to address (someone)'), '？'], 'May I ask, how should I address you? (preview: 请问/怎么 in lesson 16)'],
      [['你们 是 学生 吗 ？'], 'Are you (all) students?'],
    ],
    drills: [
      ['fill-blank', '王老师， ___ 好！(polite greeting)', ['您', '你', '你们'], '您', { dictId: 'w-nin', explainEn: 'Teachers and elders get 您, the polite you.' }],
      ['fill-blank', '这是我的 ___，他是学生。(my classmate)', ['同学', '女士', '大家'], '同学', { dictId: 'w-tongxue' }],
    ],
  },
  listening: [
    ['choose-meaning', 'What did he say?', ['Hello everyone, this is my friend Anna.', 'Anna is my classmate.', 'This is Teacher Wang.'], 'Hello everyone, this is my friend Anna.', 'w-dajia', '李明', ['大家 好 ， 这 是 我 的 朋友', name('Anna', 'Anna'), '。'], 'Hello everyone, this is my friend Anna.'],
    ['choose-meaning', 'How does she greet Teacher Wang?', ['politely, with 您', 'casually, with 你', 'as a group, with 你们'], 'politely, with 您', 'w-nin', 'Anna', [name('王', 'Wáng'), '老师 ， 您 好 ！'], 'Teacher Wang, hello!'],
    ['choose-meaning', 'Where is her boyfriend?', ['in the UK', 'at the dinner', 'at university'], 'in the UK', 'w-nanpengyou', 'Anna', ['我 的 男朋友 在', bonus('英国', 'Yīngguó', 'the UK'), '。'], 'My boyfriend is in the UK.'],
  ],
  speaking: [0, 3],
  roleplay: {
    title: 'Roleplay: meet the guests', scene: 'You are Anna at a team dinner. Greet Teacher Wang politely, then say hello to a classmate.',
    turns: [
      { npc: [['大家 好 ， 我 是', name('王', 'Wáng'), '老师 。'], 'Hello everyone, I am Teacher Wang.'],
        prompt: 'Greet Teacher Wang politely.',
        choices: [
          [true, [name('王', 'Wáng'), '老师 ， 您 好 ！'], 'Teacher Wang, hello!', '王老师，您好 — surname, title, polite you. Textbook-perfect, in a good way.'],
          [false, [name('王', 'Wáng'), '老师 ， 你 几 岁 ？'], '(too personal)', 'Asking a teacher her age as your first sentence is bold dinner strategy. 您好 first; age questions can wait.'],
        ] },
      { npc: [['这 是 我 的 同学', name('小王', 'Xiǎo Wáng'), '， 他 是 学生 。'], 'This is my classmate Xiao Wang; he is a student.'],
        prompt: 'Say hello and introduce yourself.',
        choices: [
          [true, ['你 好 ， 我 是', name('Anna', 'Anna'), '。'], 'Hello, I am Anna.', 'Plain 你好 for a peer. Right level of formal.'],
          [false, ['您 好 ，', name('小王', 'Xiǎo Wáng'), '先生 。'], '(over-formal)', '小王先生 with 您 makes a student classmate sound fifty and in charge of a bank. Peers get 你好.'],
        ] },
    ],
    summary: 'You introduced yourself to a room — 您 for the teacher, 你 for peers, titles after surnames.',
  },
  writing: ['朋', '友', '老', '学'],
  quiz: [
    ['choose-meaning', '老师 means…', ['teacher', 'student', 'classmate'], 'teacher', 'w-laoshi'],
    ['choose-pinyin', '朋友 (friend) is pronounced…', ['péngyou', 'pēngyou', 'péngyǒu'], 'péngyou', 'w-pengyou'],
    ['fill-blank', '这是我的 ___，他是学生。', ['同学', '女士', '大家'], '同学', 'w-tongxue'],
    ['choose-meaning', '您 is…', ['polite "you"', 'plural "you"', '"everyone"'], 'polite "you"', 'w-nin'],
    ['choose-meaning', '女朋友 means…', ['girlfriend', 'boyfriend', 'Ms / lady'], 'girlfriend', 'w-nvpengyou'],
  ],
});

const L12 = m2Lesson({
  n: 12, titleZh: '上班和上课', canDo: 'Talk about work, classes and studying Chinese after work.',
  grammarId: 'g-shang-xia',
  culture: '学习 is broad and slightly formal. For a subject, people say 学中文; for reading at home, 看书. 我在学习 sounds like a report, while 我在学中文 sounds like life.',
  dialogueTitle: 'Dialogue: work by day, Chinese by night',
  scene: 'Anna works at a company by day and takes an evening Chinese class. Bonus word: 加班 jiābān = work overtime.',
  dialogue: [
    ['李明', ['你 在 公司 工作 吗 ？'], 'Do you work at a company?'],
    ['Anna', ['是 。 我 早上 九 点 上班 ， 六 点 下班 。'], 'Yes. I start work at nine in the morning and finish at six.'],
    ['李明', ['你 晚上 上课 吗 ？'], 'Do you have class in the evening?'],
    ['Anna', ['是 ， 我 在 大学 上 中文 课 。'], 'Yes, I take a Chinese class at the university.'],
    ['李明', ['你 学 中文 吗 ？'], 'Are you learning Chinese? (preview: 学 in lesson 24 — 学中文 is the everyday way to say it)'],
    ['Anna', ['是 ， 我 学 中文 ， 也 学习 写 汉字 。'], 'Yes, I learn Chinese, and I also study writing characters. (preview: 汉字 in lesson 24)'],
    ['李明', ['你 今天', bonus('加班', 'jiābān', 'work overtime'), '吗 ？'], 'Are you working overtime today?'],
    ['Anna', ['不', bonus('加班', 'jiābān', 'work overtime'), '， 我 六 点 下班 。 明天 我', { w: '不', spokenPinyin: 'bú', sandhiNote: '不 before a 4th tone is spoken bú: 不上班 bú shàngbān.' }, '上班 ， 我 在 家 学习 。'], 'No overtime — I finish at six. Tomorrow I do not work; I study at home.'],
  ],
  grammar: {
    title: 'Grammar: 上/下 pairs, and 学习 vs 学',
    explain: 'Work and school run on 上 (start/go to) and 下 (finish) pairs: 上班/下班 (start/finish work), 上课/下课 (class starts/ends), 上学 (go to school). 我九点上班，六点下班 is a complete working day in one breath. For studying, 学习 is the broad, slightly formal verb; with a subject, everyday speech uses 学: 学中文 (learn Chinese). 我在学习 sounds like a progress report; 我在学中文 sounds like your actual evening.',
    pattern: '上班/下班 · 上课/下课 · 学 + subject (学中文)',
    examples: [
      [['我们 九 点 下课 。'], 'Our class finishes at nine.'],
      [['我 妹妹 上学 。'], 'My younger sister goes to school.'],
      [['我 学 中文 。'], 'I learn Chinese. (everyday way to say it)'],
    ],
    drills: [
      ['fill-blank', '我晚上 ___ 中文课。(I take a Chinese class in the evening.)', ['上', '下', '写'], '上', { dictId: 'w-shangke', explainEn: '上课 = attend class; 下课 = class ends.' }],
      ['choose-meaning', '我六点下班 means…', ['I finish work at six', 'I start work at six', 'My class ends at six'], 'I finish work at six', { dictId: 'w-xiaban' }],
    ],
  },
  listening: [
    ['choose-meaning', 'When does she finish work?', ['six', 'nine', 'in the evening'], 'six', 'w-xiaban', 'Anna', ['我 六 点 下班 。'], 'I finish work at six.'],
    ['choose-meaning', 'Where does she take her Chinese class?', ['at the university', 'at her company', 'at home'], 'at the university', 'w-ke', 'Anna', ['我 在 大学 上 中文 课 。'], 'I take a Chinese class at the university.'],
    ['choose-meaning', 'What does she do tomorrow?', ['does not work, studies at home', 'works overtime', 'has class all day'], 'does not work, studies at home', 'w-xuexi', 'Anna', ['明天 我', { w: '不', spokenPinyin: 'bú', sandhiNote: '不 before a 4th tone is spoken bú.' }, '上班 ， 我 在 家 学习 。'], 'Tomorrow I do not work; I study at home.'],
  ],
  speaking: [1, 3],
  roleplay: {
    title: 'Roleplay: your working day', scene: 'Li Ming asks about your day. You finish work at six, take an evening Chinese class, and write characters.',
    turns: [
      { npc: [['你 几 点 下班 ？'], 'What time do you finish work?'],
        prompt: 'Say you finish at six and take a Chinese class in the evening.',
        choices: [
          [true, ['我 六 点 下班 ， 晚上 上 中文 课 。'], 'I finish work at six, and take a Chinese class in the evening.', '下班 then 上课 — a full adult day in one sentence.'],
          [false, ['我 六 点 上班 ， 晚上 下课 。'], '(start/finish swapped)', '六点上班 starts your workday at six in the evening. 上班 starts, 下班 finishes — your evenings thank you for the difference.'],
        ] },
      { npc: [['你 学 中文 吗 ？'], 'Are you learning Chinese?'],
        prompt: 'Say yes, and that you also write characters.',
        choices: [
          [true, ['是 ， 我 学 中文 ， 也 写 汉字 。'], 'Yes, I learn Chinese, and I also write characters.', '学中文, the everyday form. Your teacher approves.'],
          [false, ['我 学习 中文 课 写 。'], '(word salad)', '学习中文课写 is four good words in a traffic jam. 我学中文，也写汉字 keeps them moving.'],
        ] },
    ],
    summary: 'You described work and study — 上班/下班, 上课, and 学中文 like a local.',
  },
  writing: ['工', '作', '习', '课'],
  quiz: [
    ['choose-meaning', '工作 means…', ['work / job', 'company', 'class'], 'work / job', 'w-gongzuo'],
    ['choose-pinyin', '公司 (company) is pronounced…', ['gōngsī', 'gōngshī', 'gòngsī'], 'gōngsī', 'w-gongsi'],
    ['fill-blank', '我晚上 ___ 中文课。', ['上', '下', '写'], '上', 'w-shangke'],
    ['choose-meaning', '下班 means…', ['finish work', 'start work', 'class ends'], 'finish work', 'w-xiaban'],
    ['choose-meaning', '写 means…', ['to write', 'to study', 'to work'], 'to write', 'w-xie-2'],
  ],
});

const m2Batch1 = [L4, L5, L6, L7, L8, L9, L10, L11, L12];

// ================= M2 batch 2: L13-L21 =================
// Same DSL and rules as batch 1: dialogue 8 lines, bonus at most 2 per
// lesson (gloss only, no dictId), cultureNote from docs/textbook-vs-native.md
// (确定/常见档), quiz strictly introduced words, roleplay reuses dialogue
// words only. Future words in dialogue/grammar are glossed previews, marked
// in the English line, following the L1/batch-1 precedent.

const L13 = m2Lesson({
  n: 13, titleZh: '我想去上海玩', canDo: 'Say what you like, what you want to do, and what you can or cannot do.',
  grammarId: 'g-modal-verbs',
  culture: '喜欢 is everyday liking. 爱 is stronger: love for people, or passionate devotion to food and hobbies. 我爱你 is serious; for coffee, 我喜欢咖啡 or 我离不开咖啡 sounds more natural.',
  dialogueTitle: 'Dialogue: weekend plans',
  scene: 'Friday afternoon. Anna and Li Ming plan a Saturday trip. Bonus words: 没问题 méi wèntí = no problem, 行 xíng = OK (the quick everyday yes).',
  dialogue: [
    ['李明', ['明天 星期 六 ， 你 想 去 哪里 玩 ？'], 'Tomorrow is Saturday. Where do you want to go and have fun?'],
    ['Anna', ['我 想 去', name('上海', 'Shànghǎi'), '玩 ， 我 喜欢', name('上海', 'Shànghǎi'), '。'], 'I want to go to Shanghai for fun. I like Shanghai.'],
    ['李明', ['你 会 开车 吗 ？ 我们 能 开车 去 吗 ？'], 'Can you drive? Can we drive there?'],
    ['Anna', ['我 不 会 开车 。 可以 坐 火车 去 吗 ？'], 'I cannot drive. Can we go by train?'],
    ['李明', [bonus('没问题', 'méi wèntí', 'no problem'), '， 坐 火车 两 个 小时 。'], 'No problem — two hours by train. (preview: 两 for quantities, lesson 21)'],
    ['Anna', ['我 觉得 坐 火车 很 好 。 我 想 喝 茶 ， 你 要 茶 吗 ？'], 'I think going by train is great. I want some tea — do you want tea?'],
    ['李明', ['我 也 想 喝 茶 ， 我 爱 喝 茶 。 不要 买 贵 的 茶 。'], 'I want tea too — I love tea. Do not buy expensive tea.'],
    ['Anna', [bonus('行', 'xíng', 'OK / that works'), '， 明天 见 ！'], 'OK, see you tomorrow! (preview: 见 in lesson 27)'],
  ],
  grammar: {
    title: 'Grammar: 想 / 要 / 会 / 能 / 可以 — five ways to "can" and "want"',
    explain: '想 xiǎng is want to / would like: 我想去上海. 要 yào is stronger — want, need, or be about to; in a shop 我要这个 can sound demanding, so ordering uses 来一杯 (lesson 7). 不要 búyào tells someone not to do something: 不要买咖啡. For "can": 会 huì is a learned skill （会开车， 会说中文）, 能 néng is being able in the situation （明天我能去）, and 可以 kěyǐ is permission or "that works": 可以坐火车去吗？ Agreeing to a plan, people usually just say 行 or 没问题. 觉得 juéde introduces an opinion: 我觉得上海很好. And mind 爱 ài: it is stronger than 喜欢 — love for people, or real devotion to tea.',
    pattern: '想 + verb (want to) · 会 + skill · 能/可以 + verb · 觉得 + opinion',
    examples: [
      [['我 想 学 中文 。'], 'I want to learn Chinese. (preview: 学 in lesson 24)'],
      [['你 会 写 吗 ？'], 'Can you write (characters)?'],
      [['我 觉得', name('上海', 'Shànghǎi'), '很 好 。'], 'I think Shanghai is great.'],
    ],
    drills: [
      ['fill-blank', '我不会开车，我们坐火车去， ___ 吗？(Can we go by train?)', ['可以', '喜欢', '觉得'], '可以', { dictId: 'w-keyi', explainEn: '可以 asks permission / whether something works.' }],
      ['choose-meaning', '不要买咖啡 means…', ['Do not buy coffee', 'I do not like coffee', 'Coffee is not expensive'], 'Do not buy coffee', { dictId: 'w-buyao' }],
    ],
  },
  listening: [
    ['choose-meaning', 'Where does she want to go?', ['Shanghai', 'Beijing', 'the university'], 'Shanghai', 'w-xiang', 'Anna', ['我 想 去', name('上海', 'Shànghǎi'), '玩 。'], 'I want to go to Shanghai for fun.'],
    ['choose-meaning', 'Can she drive?', ['No, she cannot drive', 'Yes, she can drive', 'She does not like cars'], 'No, she cannot drive', 'w-hui-2', 'Anna', ['我 不 会 开车 。'], 'I cannot drive.'],
    ['choose-meaning', 'What does he love?', ['tea', 'coffee', 'trains'], 'tea', 'w-ai', '李明', ['我 爱 喝 茶 。'], 'I love tea.'],
  ],
  speaking: [1, 3],
  roleplay: {
    title: 'Roleplay: make a plan', scene: 'Li Ming asks where you want to go on Saturday, then whether you can drive. You want Shanghai, by train.',
    turns: [
      { npc: [['明天 你 想 去 哪里 玩 ？'], 'Where do you want to go tomorrow?'],
        prompt: 'Say you want to go to Shanghai for fun.',
        choices: [
          [true, ['我 想 去', name('上海', 'Shànghǎi'), '玩 。'], 'I want to go to Shanghai for fun.', '想去上海玩 — want, go, place, fun. In that order.'],
          [false, ['我 想', name('上海', 'Shànghǎi'), '去 玩 。'], '(word order error)', '我想上海去玩 sends Shanghai off on the trip instead of you. Destination after 去: 想去上海玩.'],
        ] },
      { npc: [['你 会 开车 吗 ？'], 'Can you drive?'],
        prompt: 'Say you cannot drive, and suggest the train.',
        choices: [
          [true, ['我 不 会 开车 。 我们 坐 火车 去 ， 可以 吗 ？'], 'I cannot drive. Can we go by train?', '不会 for the skill you do not have, 可以吗 for the suggestion. Exactly right.'],
          [false, ['我 开车 会 。'], '(word order error)', '我开车会 parks 会 at the end like a trailer. Skills go 会 + verb: 我会开车 — or in your case, 我不会开车.'],
        ] },
    ],
    summary: 'You made a weekend plan — 想 for wanting, 会 for skills, 可以 for "that works".',
  },
  writing: ['想', '爱', '玩', '会'],
  quiz: [
    ['choose-meaning', '喜欢 means…', ['to like', 'to want', 'to think'], 'to like', 'w-xihuan'],
    ['choose-pinyin', '觉得 (to think / feel) is pronounced…', ['juéde', 'juěde', 'xuéde'], 'juéde', 'w-juede'],
    ['fill-blank', '我 ___ 开车。(I can drive — a learned skill.)', ['会', '想', '爱'], '会', 'w-hui-2'],
    ['choose-meaning', '可以坐火车去吗？ asks…', ['Can we go by train?', 'Do you like trains?', 'Where is the train?'], 'Can we go by train?', 'w-keyi'],
    ['choose-meaning', '不要 means…', ['do not (do something)', 'do not like', 'cannot'], 'do not (do something)', 'w-buyao'],
  ],
});

const L14 = m2Lesson({
  n: 14, titleZh: '我生病了', canDo: 'Talk about the weather, and say you are ill and going to see a doctor.',
  grammarId: 'g-weather-health',
  culture: '看病 is correct, but people often name the place or person: 去医院, 看医生. It sounds less like a textbook verb and tells listeners exactly where you will be.',
  dialogueTitle: 'Dialogue: cold, rain, and a fever',
  scene: 'A cold, rainy morning. Anna is ill and will see a doctor in the afternoon. Bonus word: 发烧 fāshāo = have a fever.',
  dialogue: [
    ['李明', ['今天 天气 很 冷 ， 下雨 了 。'], 'It is very cold today, and it is raining. (preview: 了 in lesson 17)'],
    ['Anna', ['明天 也 下雨 吗 ？'], 'Will it rain tomorrow too?'],
    ['李明', ['明天 有 雪 ， 也 很 冷 。 你 好 吗 ？'], 'There will be snow tomorrow, and it will be cold too. Are you OK?'],
    ['Anna', ['我 生病 了 ， 我 有 点', bonus('发烧', 'fāshāo', 'have a fever'), '。'], 'I am ill — I have a bit of a fever. (有点 = a bit)'],
    ['李明', ['你 去 看 医生 吗 ？ 医院 的 医生 很 好 。'], 'Are you going to see a doctor? The doctors at the hospital are good. (preview: 看 in lesson 26)'],
    ['Anna', ['我 下午 去 医院 看病 。'], 'I am going to the hospital this afternoon to see a doctor.'],
    ['李明', ['今天 很 冷 ， 你 不要 去 公司 ， 在 家 喝 水 。'], 'It is cold today. Do not go to the office — stay home and drink water.'],
    ['Anna', ['好 ， 谢谢 。 明天 天气 热 吗 ？'], 'OK, thanks. Will it be warm tomorrow?'],
  ],
  grammar: {
    title: 'Grammar: weather, and being ill',
    explain: 'Weather is 天气 + adjective: 天气很冷 (cold), 天气很热 (hot). Rain is a verb: 下雨 (to rain) — 今天下雨, it rains today. Snow is usually 有雪 (there is snow) in simple sentences. For health: 生病 is to fall ill （我生病了， I am ill — 了 marks the new situation, lesson 17), 病 is the illness itself, and 看病 is to see a doctor. In daily speech people often name the place or person instead: 去医院 (go to the hospital), 看医生 (see a doctor). A doctor is 医生; in the north you may also hear 大夫 as a warm way to address one, but 医生 is the safe default.',
    pattern: '天气很冷/很热 · 下雨 / 有雪 · 生病了 · 去医院看病',
    examples: [
      [['今天 天气 很 热 。'], 'It is very hot today.'],
      [['明天 有 雨 ， 我 不 去 公司 。'], 'There will be rain tomorrow; I am not going to the office.'],
      [['我 生病 了 ， 下午 去 看病 。'], 'I am ill; this afternoon I am going to see a doctor.'],
    ],
    drills: [
      ['fill-blank', '今天天气很 ___，下雨了。(cold)', ['冷', '热', '雪'], '冷', { dictId: 'w-leng' }],
      ['choose-meaning', '我生病了 means…', ['I am ill', 'I am a doctor', 'I am cold'], 'I am ill', { dictId: 'w-shengbing' }],
    ],
  },
  listening: [
    ['choose-meaning', 'What is the weather today?', ['cold and raining', 'hot and sunny', 'snowy'], 'cold and raining', 'w-tianqi', '李明', ['今天 天气 很 冷 ， 下雨 了 。'], 'It is very cold today, and it is raining.'],
    ['choose-meaning', 'What will there be tomorrow?', ['snow', 'rain', 'a fever'], 'snow', 'w-xue-2', '李明', ['明天 有 雪 。'], 'There will be snow tomorrow.'],
    ['choose-meaning', 'Where is she going this afternoon?', ['to the hospital', 'to the office', 'to Shanghai'], 'to the hospital', 'w-kanbing', 'Anna', ['我 下午 去 医院 看病 。'], 'I am going to the hospital this afternoon to see a doctor.'],
  ],
  speaking: [3, 5],
  roleplay: {
    title: 'Roleplay: calling in ill', scene: 'Li Ming checks on you on a cold morning. You are ill with a fever and will see a doctor this afternoon.',
    turns: [
      { npc: [['你 好 吗 ？'], 'Are you OK?'],
        prompt: 'Say you are ill and have a bit of a fever.',
        choices: [
          [true, ['我 生病 了 ， 我 有 点', bonus('发烧', 'fāshāo', 'have a fever'), '。'], 'I am ill — I have a bit of a fever.', '生病了 plus 有点发烧. Clear, and it earns you sympathy.'],
          [false, ['我 是 病 。'], '(wrong verb)', '我是病 announces "I am an illness". You have one, you are not one: 我生病了.'],
        ] },
      { npc: [['你 下午 去 看 医生 吗 ？'], 'Are you seeing a doctor this afternoon?'],
        prompt: 'Say yes, you are going to the hospital to see a doctor.',
        choices: [
          [true, ['是 ， 我 下午 去 医院 看病 。'], 'Yes, I am going to the hospital this afternoon to see a doctor.', '去医院看病 — place, then purpose. Exactly how people say it.'],
          [false, ['我 去 医生 看 医院 。'], '(swapped)', '去医生看医院 sends you to the doctor to look at the hospital. The hospital is the destination: 去医院看病.'],
        ] },
    ],
    summary: 'You reported being ill and seeing a doctor — 生病了, 有点发烧, 去医院看病.',
  },
  writing: ['冷', '热', '雨', '雪'],
  quiz: [
    ['choose-meaning', '天气 means…', ['weather', 'sky', 'rain'], 'weather', 'w-tianqi'],
    ['choose-pinyin', '下雨 (to rain) is pronounced…', ['xià yǔ', 'xià yù', 'xiá yǔ'], 'xià yǔ', 'w-xiayu'],
    ['fill-blank', '明天有 ___。(There will be snow tomorrow.)', ['雪', '雨', '冷'], '雪', 'w-xue-2'],
    ['choose-meaning', '医生 means…', ['doctor', 'hospital', 'illness'], 'doctor', 'w-yisheng'],
    ['choose-meaning', '看病 means…', ['to see a doctor', 'to be ill', 'to look at a hospital'], 'to see a doctor', 'w-kanbing'],
  ],
});

const L15 = m2Lesson({
  n: 15, titleZh: '我家有猫', canDo: 'Talk about home, children and pets, and say what you are doing.',
  grammarId: 'g-zhu-chuan-zuo',
  culture: '多少岁 is the textbook question. Adults usually ask 多大了, while 几岁 is for children. Age is normal small talk in China, though some adults still prefer not to answer precisely.',
  dialogueTitle: 'Dialogue: at Li Ming\'s home',
  scene: 'Anna visits Li Ming at home and shows a photo of her niece. Bonus word: 小孩 xiǎohái = child (the everyday word parents use).',
  dialogue: [
    ['李明', ['这 是 我 家 ， 我 住 在', name('北京', 'Běijīng'), '。'], 'This is my home; I live in Beijing.'],
    ['Anna', ['你 家 有 猫 ， 也 有 狗 ！ 我 喜欢 猫 。'], 'You have a cat and a dog! I like cats.'],
    ['李明', ['猫 在 房间 里 ， 狗 也 在 房间 里 。'], 'The cat is in the room, and the dog is in the room too. (preview: 里 in lesson 22)'],
    ['Anna', ['这 是 我 哥哥 的 女儿 。'], 'This is my older brother\'s daughter.'],
    ['李明', ['她 几 岁 ？'], 'How old is she? (几岁 is how you ask a child\'s age; preview: 她 in lesson 25)'],
    ['Anna', ['她 五 岁 ， 是 小朋友 。 她 穿 的 衣服 很 漂亮 。'], 'She is five, a little kid. The clothes she is wearing are pretty. (preview: 漂亮 in lesson 18)'],
    ['李明', ['我 的 朋友 有 一 个 儿子 ， 也 五 岁 。 两 个 孩子 是 朋友 。'], 'My friend has a son, also five. The two children are friends. (preview: 两 in lesson 21)'],
    ['Anna', ['你 明天 做 什么 ？ 我 在 家 做饭 。'], 'What are you doing tomorrow? I will cook at home.'],
  ],
  grammar: {
    title: 'Grammar: 住在, 穿衣服, 做什么',
    explain: '住 zhù is to live somewhere, and it takes 在 + place: 我住在北京 (I live in Beijing). 穿 chuān is to wear or put on clothes: 她穿的衣服 (the clothes she is wearing). 做 zuò is the general do/make: 你明天做什么？ (what are you doing tomorrow) — but cooking is the fixed chunk 做饭 from lesson 7, never 做 alone for a meal. For children\'s ages, ask 几岁 (how many years, small number); 多少岁 is the textbook form, and adults usually get 多大了. Parents chatting often say 小孩 for their child: 我家小孩五岁.',
    pattern: '住在 + place · 穿 + 衣服 · 做什么？ · child + 几岁？',
    examples: [
      [['我 住 在', name('上海', 'Shànghǎi'), '。'], 'I live in Shanghai.'],
      [['她 穿 的 衣服 很 漂亮 。'], 'The clothes she is wearing are pretty. (preview: 漂亮 in lesson 18)'],
      [['我 家', bonus('小孩', 'xiǎohái', 'child'), '五 岁 。'], 'My child is five.'],
    ],
    drills: [
      ['fill-blank', '我 ___ 在北京。(I live in Beijing.)', ['住', '穿', '做'], '住', { dictId: 'w-zhu' }],
      ['fill-blank', '你明天 ___ 什么？(What are you doing tomorrow?)', ['做', '住', '穿'], '做', { dictId: 'w-zuo-2' }],
    ],
  },
  listening: [
    ['choose-meaning', 'What pets does he have?', ['a cat and a dog', 'two cats', 'a dog only'], 'a cat and a dog', 'w-mao', 'Anna', ['你 家 有 猫 ， 也 有 狗 。'], 'You have a cat and a dog.'],
    ['choose-meaning', 'How old is the daughter?', ['five', 'fifteen', 'fifty'], 'five', 'w-nver', 'Anna', ['她 五 岁 。'], 'She is five.'],
    ['choose-meaning', 'Where does he live?', ['Beijing', 'Shanghai', 'at the university'], 'Beijing', 'w-zhu', '李明', ['我 住 在', name('北京', 'Běijīng'), '。'], 'I live in Beijing.'],
  ],
  speaking: [0, 7],
  roleplay: {
    title: 'Roleplay: home and family', scene: 'Li Ming asks where you live and about your brother\'s daughter. You live in Beijing; she is five.',
    turns: [
      { npc: [['你 住 在 哪里 ？'], 'Where do you live?'],
        prompt: 'Say you live in Beijing.',
        choices: [
          [true, ['我 住 在', name('北京', 'Běijīng'), '。'], 'I live in Beijing.', '住在北京 — live, in, place. In that order.'],
          [false, ['我 住', name('北京', 'Běijīng'), '在 。'], '(word order error)', '我住北京在 leaves 在 stranded at the end. It belongs before the place: 住在北京.'],
        ] },
      { npc: [['你 哥哥 的 女儿 几 岁 ？'], 'How old is your brother\'s daughter?'],
        prompt: 'Say she is five, a little kid.',
        choices: [
          [true, ['她 五 岁 ， 是 小朋友 。'], 'She is five, a little kid.', '五岁 with no verb needed, just like your own age in lesson 2.'],
          [false, ['她 五 岁 衣服 。'], '(nonsense)', '她五岁衣服 makes her five years of clothing. Age stands alone: 她五岁.'],
        ] },
    ],
    summary: 'You talked about home, pets and children — 住在, 几岁, 小朋友.',
  },
  writing: ['猫', '狗', '衣', '住'],
  quiz: [
    ['choose-meaning', '猫 means…', ['cat', 'dog', 'child'], 'cat', 'w-mao'],
    ['choose-pinyin', '衣服 (clothes) is pronounced…', ['yīfu', 'yīfú', 'yìfu'], 'yīfu', 'w-yifu'],
    ['fill-blank', '我 ___ 在上海。(I live in Shanghai.)', ['住', '穿', '做'], '住', 'w-zhu'],
    ['choose-meaning', '孩子 means…', ['child / children', 'son', 'daughter'], 'child / children', 'w-haizi'],
    ['choose-meaning', '儿子 means…', ['son', 'daughter', 'little friend'], 'son', 'w-erzi'],
  ],
});

const L16 = m2Lesson({
  n: 16, titleZh: '哪个是小王？', canDo: 'Ask who, which, how and how-about questions, and soften "I don\'t know".',
  grammarId: 'g-question-words',
  culture: 'A flat 我不知道 can end a conversation. 我不太清楚, I am not too sure, is softer and often followed by a suggestion. Use it when helping someone find an answer.',
  dialogueTitle: 'Dialogue: finding Teacher Wang',
  scene: 'In the office, Anna is looking for Teacher Wang. Bonus words: 麻烦问一下 máfan wèn yíxià = excuse me, may I ask (softer than 请问), 清楚 qīngchu = clear / sure (in 不太清楚, not too sure).',
  dialogue: [
    ['Anna', ['请问 ，', name('王', 'Wáng'), '老师 在 哪里 ？'], 'Excuse me, where is Teacher Wang?'],
    ['李明', ['我 不 太', bonus('清楚', 'qīngchu', 'clear / sure'), '。 这个 问题 你 问', name('小王', 'Xiǎo Wáng'), '。'], 'I am not too sure. Ask Xiao Wang this question. (preview: 太 in lesson 17, 这个 in lesson 21)'],
    ['Anna', [name('小王', 'Xiǎo Wáng'), '是 谁 ？ 哪个 是', name('小王', 'Xiǎo Wáng'), '？'], 'Who is Xiao Wang? Which one is Xiao Wang?'],
    ['李明', ['那 是', name('小王', 'Xiǎo Wáng'), '， 他 是 我 的 同学 。'], 'That is Xiao Wang; he is my classmate. (preview: 他 in lesson 25)'],
    ['Anna', ['哪些 人 是 学生 ， 你 知道 吗 ？'], 'Which people are students — do you know?'],
    ['李明', [name('小王', 'Xiǎo Wáng'), '和 他 的 朋友 是 学生 。'], 'Xiao Wang and his friend are students. (preview: 和 in lesson 27)'],
    ['Anna', ['大学 怎么样 ？ 怎么 去 大学 ？'], 'What is the university like? How do I get to the university?'],
    ['李明', ['大学 很 好 ， 坐 火车 去 。'], 'The university is good; go by train.'],
  ],
  grammar: {
    title: 'Grammar: question words stay in place',
    explain: 'Chinese question words do not jump to the front like English. They sit exactly where the answer would sit: 那是小王 → 那是谁？ (that is who); 坐火车去 → 怎么去？ (how go). 谁 shéi asks who (also read shuí in formal speech), 哪个 which one, 哪些 which ones, 怎么 how, 怎么样 how is it / how about. 请问 opens a polite question to staff; 麻烦问一下 is the softer, more conversational version. And instead of a flat 我不知道， soften it: 我不太清楚，你问小王 — not too sure, plus a helpful suggestion.',
    pattern: '谁 / 哪个 / 哪些 / 怎么 / 怎么样 in the answer\'s seat · 请问，…？',
    examples: [
      [['请问 ， 医院 在 哪里 ？'], 'Excuse me, where is the hospital?'],
      [[bonus('麻烦问一下', 'máfan wèn yíxià', 'excuse me, may I ask'), '， 怎么 去 学校 ？'], 'Excuse me, how do I get to the school?'],
      [['我 不 知道 ， 我 不 太', bonus('清楚', 'qīngchu', 'clear / sure'), '。'], 'I do not know; I am not too sure.'],
    ],
    drills: [
      ['fill-blank', '___ 是小王？(Which one is Xiao Wang?)', ['哪个', '谁', '怎么'], '哪个', { dictId: 'w-nage', explainEn: 'Picking one from a group takes 哪个; 谁 asks who in general.' }],
      ['choose-meaning', '大学怎么样？ asks…', ['What is the university like?', 'Where is the university?', 'How do I get to the university?'], 'What is the university like?', { dictId: 'w-zenmeyang' }],
    ],
  },
  listening: [
    ['choose-meaning', 'What is she asking?', ['Where is Teacher Wang?', 'Who is Teacher Wang?', 'How is Teacher Wang?'], 'Where is Teacher Wang?', 'w-qingwen', 'Anna', ['请问 ，', name('王', 'Wáng'), '老师 在 哪里 ？'], 'Excuse me, where is Teacher Wang?'],
    ['choose-meaning', 'How do you get to the university?', ['by train', 'by taxi', 'by plane'], 'by train', 'w-zenme', '李明', ['坐 火车 去 大学 。'], 'Go to the university by train.'],
    ['choose-meaning', 'What did he say?', ['I am not too sure', 'I know', 'Ask me'], 'I am not too sure', 'w-zhidao', '李明', ['我 不 太', bonus('清楚', 'qīngchu', 'clear / sure'), '。'], 'I am not too sure.'],
  ],
  speaking: [0, 6],
  roleplay: {
    title: 'Roleplay: ask and soften', scene: 'A visitor asks you where the bookshop is — you are not sure. Then Li Ming asks which phone is yours.',
    turns: [
      { npc: [['请问 ， 书店 在 哪里 ？'], 'Excuse me, where is the bookshop?'],
        prompt: 'Say you are not too sure, and suggest asking Li Ming.',
        choices: [
          [true, ['我 不 太', bonus('清楚', 'qīngchu', 'clear / sure'), '， 你 问', name('李明', 'Lǐ Míng'), '。'], 'I am not too sure — ask Li Ming.', '不太清楚 plus a suggestion. Helpful even without the answer.'],
          [false, ['我 不 知道 书店 是 谁 。'], '(wrong question word)', '书店是谁 asks who the bookshop is, as if it might introduce itself. 我不太清楚 is the softener you want.'],
        ] },
      { npc: [['哪个 是 你 的 手机 ？'], 'Which one is your phone?'],
        prompt: 'Say this is your phone.',
        choices: [
          [true, ['这 是 我 的 手机 。'], 'This is my phone.', '这是我的手机 — pointing and claiming in one move.'],
          [false, ['谁 是 我 的 手机 ？'], '(wrong question word)', '谁是我的手机 asks who your phone is. Phones get 哪个, people get 谁.'],
        ] },
    ],
    summary: 'You asked who/which/how questions and softened "I don\'t know" — 不太清楚, plus a suggestion.',
  },
  writing: ['谁', '怎', '问', '知'],
  quiz: [
    ['choose-meaning', '谁 means…', ['who', 'which one', 'how'], 'who', 'w-sheishu'],
    ['choose-pinyin', '问题 (question / problem) is pronounced…', ['wèntí', 'wéntí', 'wèndí'], 'wèntí', 'w-wenti'],
    ['fill-blank', '___ 去大学？(How do I get to the university?)', ['怎么', '谁', '哪些'], '怎么', 'w-zenme'],
    ['choose-meaning', '请问 is used to…', ['open a polite question', 'say goodbye', 'ask the price'], 'open a polite question', 'w-qingwen'],
    ['choose-meaning', '知道 means…', ['to know', 'to ask', 'to think'], 'to know', 'w-zhidao'],
  ],
});

const L17 = m2Lesson({
  n: 17, titleZh: '上海非常好', canDo: 'Say no properly, mark finished actions, and make suggestions.',
  grammarId: 'g-bu-meiyou-le',
  culture: '非常 and 极了 are correct but bookish. Young speakers often say 超好吃, super tasty, or soften praise with 挺好的, pretty good. Save 非常 for formal speech and writing.',
  dialogueTitle: 'Dialogue: Monday recap',
  scene: 'Monday morning. Anna went to Shanghai on Saturday and bought nothing. Bonus words: 挺 tǐng = quite / pretty, 超 chāo = super (young, casual praise).',
  dialogue: [
    ['李明', ['星期 六 你 去', name('上海', 'Shànghǎi'), '了 吗 ？'], 'Did you go to Shanghai on Saturday?'],
    ['Anna', ['去 了 ，', name('上海', 'Shànghǎi'), '非常 好 。'], 'I did — Shanghai is very good.'],
    ['李明', ['你 买 东西 了 吗 ？'], 'Did you buy anything?'],
    ['Anna', ['没有 ， 东西 太 贵 了 ， 我 没有 买 。'], 'No — things were too expensive, I did not buy anything.'],
    ['李明', ['你 喝 茶 了 吗 ？'], 'Did you drink tea?'],
    ['Anna', ['喝 了 ， 茶', bonus('挺', 'tǐng', 'quite / pretty'), '好 的 。'], 'I did — the tea was pretty good.'],
    ['李明', ['星期 天 你 做 什么 了 ？'], 'What did you do on Sunday?'],
    ['Anna', ['我 在 家 ， 不 去 公司 。 你 呢 ？ 明天 我们 去 吃 饭 吧 ？'], 'I stayed home, did not go to the office. And you? Shall we go eat tomorrow?'],
  ],
  grammar: {
    title: 'Grammar: 不 vs 没有, 了, 太…了, 吧',
    explain: 'You have met these small words for weeks; now they get names. 不 bù negates the present, habits and adjectives: 我不去公司， 茶不贵. 没有 méiyǒu negates the past and possession: 我没有买 (I did not buy), 我没有时间 (I have no time). 了 le after a verb marks a finished action: 去了， 喝了； ask with 了吗. 太…了 means too much: 太贵了 (too expensive). 吧 ba turns a sentence into a suggestion: 我们去吃饭吧. 呢 ne bounces a question back: 你呢？ And degree: 真 (really) and 非常 (very) are correct but a little bookish — friends soften praise with 挺好的 or go young with 超好吃.',
    pattern: '不 + present · 没有 + past/have · verb + 了 · 太…了 · …吧？',
    examples: [
      [['我 没有 时间 。'], 'I have no time.'],
      [['茶 太 贵 了 。'], 'The tea is too expensive.'],
      [['这 家 菜', bonus('超', 'chāo', 'super'), '好吃 。'], 'This place\'s dishes are super tasty.'],
    ],
    drills: [
      ['fill-blank', '昨天我 ___ 买东西。(I did not buy anything yesterday.)', ['没有', '不', '吗'], '没有', { dictId: 'w-meiyou', explainEn: 'Past negation takes 没有; 不 is for present and habits.' }],
      ['choose-meaning', '太贵了 means…', ['too expensive', 'very cheap', 'really tasty'], 'too expensive', { dictId: 'w-tai' }],
    ],
  },
  listening: [
    ['choose-meaning', 'Did she go to Shanghai?', ['Yes, she went', 'No, she did not go', 'She goes tomorrow'], 'Yes, she went', 'w-le', 'Anna', ['去 了 ，', name('上海', 'Shànghǎi'), '真 好 。'], 'I did — Shanghai is really great.'],
    ['choose-meaning', 'Did she buy anything?', ['No, she bought nothing', 'Yes, she bought tea', 'She bought expensive things'], 'No, she bought nothing', 'w-meiyou', 'Anna', ['我 没有 买 东西 。'], 'I did not buy anything.'],
    ['choose-meaning', 'What does she suggest?', ['Eating together tomorrow', 'Going to Shanghai', 'Drinking tea now'], 'Eating together tomorrow', 'w-ba-2', 'Anna', ['明天 我们 去 吃 饭 吧 。'], 'Let us go eat tomorrow.'],
  ],
  speaking: [1, 7],
  roleplay: {
    title: 'Roleplay: the recap', scene: 'Li Ming asks about your Saturday shopping, then suggests eating together tomorrow. You bought nothing — too expensive.',
    turns: [
      { npc: [['你 买 东西 了 吗 ？'], 'Did you buy anything?'],
        prompt: 'Say no — things were too expensive.',
        choices: [
          [true, ['没有 ， 东西 太 贵 了 。'], 'No — things were too expensive.', '没有 for the past, 太…了 for the price. A complete excuse.'],
          [false, ['我 不 买 了 东西 。'], '(word order error)', '我不买了东西 sounds like you have quit buying things forever, dramatically. 我没有买 is the plain past: did not buy.'],
        ] },
      { npc: [['明天 我们 去 吃 饭 吧 ？'], 'Shall we go eat tomorrow?'],
        prompt: 'Agree to the suggestion.',
        choices: [
          [true, ['好 ， 明天 去 吧 。'], 'OK, let us go tomorrow.', '好 plus 吧 back — suggestion accepted in the same shape it arrived.'],
          [false, ['明天 吃 饭 吗 吧 ？'], '(particle pileup)', '吗吧 stacks a question particle on a suggestion particle. Pick one ending: 吧 for suggestions.'],
        ] },
    ],
    summary: 'You negated past and present correctly — 没有买, 不去, 太贵了, and a 吧 suggestion.',
  },
  writing: ['没', '了', '真', '太'],
  quiz: [
    ['choose-meaning', '没有买 means…', ['did not buy', 'do not buy (order)', 'cannot buy'], 'did not buy', 'w-meiyou'],
    ['fill-blank', '东西太贵 ___。', ['了', '吗', '呢'], '了', 'w-le'],
    ['choose-meaning', '我们去吃饭吧 is…', ['a suggestion', 'a question about price', 'a goodbye'], 'a suggestion', 'w-ba-2'],
    ['choose-pinyin', '非常 (very) is pronounced…', ['fēicháng', 'fēichǎng', 'fèicháng'], 'fēicháng', 'w-feichang'],
    ['choose-meaning', '真好 means…', ['really great', 'too good', 'not good'], 'really great', 'w-zhen'],
  ],
});

const L18 = m2Lesson({
  n: 18, titleZh: '我的新手机', canDo: 'Describe things and people: big, small, new, busy, pretty, fun.',
  grammarId: 'g-adjectives',
  culture: '漂亮 praises beauty, often of women, clothes or scenery. 好看 is broader and safer for people, photos, films and design. When unsure, 好看 compliments without sounding too intense.',
  dialogueTitle: 'Dialogue: a new phone and a small cat',
  scene: 'Li Ming shows Anna his new phone; Anna is busy today but free tomorrow. Bonus word: 开心 kāixīn = happy (the everyday word; 高兴 is a little formal).',
  dialogue: [
    ['李明', ['这 是 我 的 新 手机 。'], 'This is my new phone.'],
    ['Anna', ['手机 很 大 ， 也 很 好 。'], 'The phone is big, and very good.'],
    ['李明', ['你 今天 忙 吗 ？'], 'Are you busy today?'],
    ['Anna', ['我 很 忙 ， 工作 很 多 。'], 'I am very busy — lots of work.'],
    ['李明', ['明天 你 忙 吗 ？'], 'Are you busy tomorrow?'],
    ['Anna', ['明天 我 不 忙 ， 工作 很 少 。 你 的 新 衣服 很 漂亮 。'], 'Tomorrow I am not busy — little work. Your new clothes are pretty.'],
    ['李明', ['我 家 的 小 猫 很 小 ， 也 很 好玩儿 。'], 'My cat is small, and a lot of fun.'],
    ['Anna', ['我 今天 很', bonus('开心', 'kāixīn', 'happy'), '， 小 猫 真 好玩儿 。'], 'I am very happy today — the little cat is really fun.'],
  ],
  grammar: {
    title: 'Grammar: adjectives are verbs here',
    explain: 'Adjectives work like verbs: 手机很大 (the phone is big) needs no 是 — adding 是 sounds like a correction. Degree words sit in front: 很 (very, often just the default link), 真 (really), 太…了 (too), 非常 (very, formal), 挺…的 (pretty, casual). 多 duō (many) and 少 shǎo (few) describe amounts after a noun: 工作很多， 工作很少. 漂亮 praises beauty — clothes, scenery, people; for films, photos and design, 好看 (lesson 20) is the broader, safer compliment. 好玩儿 is fun for activities, places and cats.',
    pattern: 'noun + 很/真 + adjective · 工作很多/很少',
    examples: [
      [['我 的 工作 很 多 。'], 'I have a lot of work.'],
      [['衣服 很 新 。'], 'The clothes are new.'],
      [['小 猫 很 好玩儿 。'], 'The little cat is a lot of fun.'],
    ],
    drills: [
      ['fill-blank', '手机很 ___。(big)', ['大', '小', '忙'], '大', { dictId: 'w-da' }],
      ['choose-meaning', '我很忙 means…', ['I am very busy', 'I have little work', 'I am very happy'], 'I am very busy', { dictId: 'w-mang' }],
    ],
  },
  listening: [
    ['choose-meaning', 'What is his phone like?', ['new and big', 'small and old', 'pretty'], 'new and big', 'w-xin', '李明', ['我 的 新 手机 很 大 。'], 'My new phone is big.'],
    ['choose-meaning', 'How is her work tomorrow?', ['little work, not busy', 'lots of work', 'no work at all'], 'little work, not busy', 'w-shao', 'Anna', ['明天 工作 很 少 ， 我 不 忙 。'], 'Tomorrow there is little work; I am not busy.'],
    ['choose-meaning', 'What is the cat like?', ['small and fun', 'big and busy', 'new'], 'small and fun', 'w-haowanr', '李明', ['小 猫 很 小 ， 也 很 好玩儿 。'], 'The cat is small, and a lot of fun.'],
  ],
  speaking: [3, 7],
  roleplay: {
    title: 'Roleplay: busy today', scene: 'Li Ming asks if you are busy, then about his cat. You are busy with lots of work; the cat is small and fun.',
    turns: [
      { npc: [['你 今天 忙 吗 ？'], 'Are you busy today?'],
        prompt: 'Say you are very busy, with lots of work.',
        choices: [
          [true, ['我 很 忙 ， 工作 很 多 。'], 'I am very busy — lots of work.', '很忙 plus 工作很多. Sympathy incoming.'],
          [false, ['我 是 很 忙 工作 。'], '(extra 是)', '我是很忙工作 inserts a 是 adjectives do not need. 我很忙 stands on its own.'],
        ] },
      { npc: [['小 猫 怎么样 ？'], 'What is the little cat like?'],
        prompt: 'Say the cat is small and a lot of fun.',
        choices: [
          [true, ['小 猫 很 小 ， 也 很 好玩儿 。'], 'The cat is small, and a lot of fun.', 'Two adjectives, no 是, both landing.'],
          [false, ['小 猫 很 漂亮 衣服 。'], '(nonsense)', '小猫很漂亮衣服 praises the cat\'s clothing. Unless the cat dressed up, 很小，也很好玩儿 is your sentence.'],
        ] },
    ],
    summary: 'You described a phone, a workload and a cat — adjectives with 很/真, no 是 needed.',
  },
  writing: ['大', '小', '新', '忙'],
  quiz: [
    ['choose-meaning', '大 means…', ['big', 'small', 'new'], 'big', 'w-da'],
    ['choose-pinyin', '漂亮 (pretty) is pronounced…', ['piàoliang', 'piāoliang', 'biàoliang'], 'piàoliang', 'w-piaoliang'],
    ['fill-blank', '我很 ___，工作很多。(busy)', ['忙', '少', '小'], '忙', 'w-mang'],
    ['choose-meaning', '好玩儿 means…', ['fun', 'pretty', 'busy'], 'fun', 'w-haowanr'],
    ['choose-meaning', '工作很少 means…', ['little work', 'lots of work', 'new work'], 'little work', 'w-shao'],
  ],
});

const L19 = m2Lesson({
  n: 19, titleZh: '喂，你好', canDo: 'Make a phone call, apologise at the right weight, and say goodbye.',
  grammarId: 'g-polite-phone',
  culture: '对不起 is a real apology for real fault. For bumping, interrupting or asking favours, 不好意思 is the everyday softener. Overusing 对不起 makes small moments feel strangely serious.',
  dialogueTitle: 'Dialogue: a phone call about dinner',
  scene: 'Anna phones Li Ming: she cannot make dinner tomorrow, so he invites her on Saturday. Bonus words: 不好意思 bù hǎoyìsi = excuse me / sorry (small things), 发微信 fā Wēixìn = send a WeChat message. Friends parting in person often just say 拜拜 or 先走了 (I am off now) instead of 再见.',
  dialogue: [
    ['李明', [{ w: '喂', spokenPinyin: 'wéi', sandhiNote: '喂 is wèi in the dictionary, but answering the phone it rises: wéi.' }, '， 你好 ， 我 是', name('李明', 'Lǐ Míng'), '。'], 'Hello, this is Li Ming.'],
    ['Anna', [name('李明', 'Lǐ Míng'), '， 我 是', name('Anna', 'Anna'), '。', bonus('不好意思', 'bù hǎoyìsi', 'excuse me / sorry (small things)'), '， 我 今天 很 忙 。'], 'Li Ming, it is Anna. Sorry — I am very busy today.'],
    ['李明', ['没事 。 你 打电话 有 什么 问题 ？'], 'No problem. What is the matter — why the call?'],
    ['Anna', ['对不起 ， 明天 我 不 能 去 吃 饭 。'], 'Sorry, I cannot go to dinner tomorrow.'],
    ['李明', ['没关系 。 星期 六 我 请 你 吃 饭 ， 可以 吗 ？'], 'Never mind. On Saturday I will treat you to dinner — OK?'],
    ['Anna', ['可以 ， 谢谢 你 。 星期 六 几 点 ？'], 'OK, thank you. What time on Saturday?'],
    ['李明', ['不客气 。 星期 六 下午 六 点 。 有 问题', bonus('发微信', 'fā Wēixìn', 'send a WeChat message'), '吧 。'], 'You are welcome. Saturday at six in the evening. If anything comes up, send me a WeChat.'],
    ['Anna', ['好 ， 我 星期 五 再 打电话 。 再见 ！'], 'OK, I will call again on Friday. Goodbye!'],
  ],
  grammar: {
    title: 'Grammar: sorry at the right weight, 请, 再',
    explain: 'Two sorries: 对不起 is a real apology for real fault — cancelling dinner counts. 不好意思 is the everyday softener for bumping, interrupting, or opening a request. Replies: 没事 (no problem, the all-purpose one), 没关系 (never mind), 不客气 (you are welcome, polite with strangers; friends often just say 没事). 请 qǐng is please, and also to invite/treat: 我请你吃饭 means dinner is on me. 再 zài + verb is do again / later: 我再打电话. On the phone, 喂 rises to wéi; face to face, shouting 喂 at a person is rude. And daily contact usually starts on WeChat — 有事发微信 — with calls for the urgent or formal.',
    pattern: '不好意思 (small) vs 对不起 (real) · 我请你吃饭 · 再 + verb',
    examples: [
      [['我 请 你 喝 茶 。'], 'Tea is on me.'],
      [['对不起 ， 我 今天 很 忙 。'], 'Sorry, I am very busy today.'],
      [['我 明天 再 打电话 。'], 'I will call again tomorrow.'],
    ],
    drills: [
      ['fill-blank', '___，明天我不能去吃饭。(a real apology for cancelling)', ['对不起', '不客气', '再见'], '对不起', { dictId: 'w-duibuqi', explainEn: 'Cancelling plans is real fault: 对不起. Small bumps get 不好意思.' }],
      ['choose-meaning', '再打电话 means…', ['call again', 'call now', 'do not call'], 'call again', { dictId: 'w-zai' }],
    ],
  },
  listening: [
    ['choose-meaning', 'Who answered the phone?', ['Li Ming', 'Anna', 'Teacher Wang'], 'Li Ming', 'w-wei', '李明', [{ w: '喂', spokenPinyin: 'wéi', sandhiNote: 'Answering the phone, 喂 rises: wéi.' }, '， 你好 ， 我 是', name('李明', 'Lǐ Míng'), '。'], 'Hello, this is Li Ming.'],
    ['choose-meaning', 'What does he offer?', ['Dinner on Saturday, his treat', 'Tea tomorrow', 'A phone call on Friday'], 'Dinner on Saturday, his treat', 'w-qing', '李明', ['星期 六 我 请 你 吃 饭 。'], 'On Saturday I will treat you to dinner.'],
    ['choose-meaning', 'When will she call again?', ['Friday', 'Saturday', 'tomorrow'], 'Friday', 'w-dadianhua', 'Anna', ['我 星期 五 再 打电话 。'], 'I will call again on Friday.'],
  ],
  speaking: [1, 7],
  roleplay: {
    title: 'Roleplay: the call', scene: 'You phone Li Ming. You are busy today; he invites you to dinner on Saturday instead.',
    turns: [
      { npc: [[{ w: '喂', spokenPinyin: 'wéi', sandhiNote: 'Answering the phone, 喂 rises: wéi.' }, '， 你好 。'], 'Hello.'],
        prompt: 'Say it is Anna, sorry, you are very busy today.',
        choices: [
          [true, [name('李明', 'Lǐ Míng'), '， 我 是', name('Anna', 'Anna'), '。', bonus('不好意思', 'bù hǎoyìsi', 'excuse me / sorry (small things)'), '， 我 今天 很 忙 。'], 'Li Ming, it is Anna. Sorry — I am very busy today.', '不好意思 at exactly the right weight for a busy day.'],
          [false, ['对不起 ， 我 是 电话 。'], '(wrong identity)', '我是电话 introduces you as a telephone. 我是Anna, with 不好意思 for the busy day, keeps you human.'],
        ] },
      { npc: [['星期 六 我 请 你 吃 饭 ， 可以 吗 ？'], 'On Saturday I will treat you to dinner — OK?'],
        prompt: 'Accept and thank him.',
        choices: [
          [true, ['可以 ， 谢谢 你 。 我 星期 五 再 打电话 。'], 'OK, thank you. I will call again on Friday.', '可以，谢谢 — accepted and thanked, with 再打电话 to confirm.'],
          [false, ['我 请 你 吃 饭 我 。'], '(word order error)', '我请你吃饭我 ends with a spare 我 and accidentally makes you the host. He offered; 可以，谢谢 accepts.'],
        ] },
    ],
    summary: 'You made a call, apologised at the right weight, and accepted an invitation — 没事, 发微信, 再见.',
  },
  writing: ['请', '喂', '对', '再'],
  quiz: [
    ['choose-meaning', '喂 is…', ['hello (on the phone)', 'goodbye', 'please'], 'hello (on the phone)', 'w-wei'],
    ['choose-pinyin', '打电话 (make a phone call) is pronounced…', ['dǎ diànhuà', 'dá diànhuà', 'dǎ diànhuā'], 'dǎ diànhuà', 'w-dadianhua'],
    ['fill-blank', '___，明天我不能去吃饭。', ['对不起', '不客气', '没事'], '对不起', 'w-duibuqi'],
    ['choose-meaning', '没事 as a reply means…', ['no problem / it is fine', 'you are welcome (formal)', 'goodbye'], 'no problem / it is fine', 'w-meishi'],
    ['choose-meaning', '再见 means…', ['goodbye', 'see you again tomorrow only', 'thank you'], 'goodbye', 'w-zaijian'],
  ],
});

const L20 = m2Lesson({
  n: 20, titleZh: '你喜欢看电影吗？', canDo: 'Talk about films, TV, music and computers, and say what you heard.',
  grammarId: 'g-ting-tingjian',
  culture: '听 and 看 are the actions; 听见 and 看见 mean the sound or sight actually reached you. English hides this difference, Chinese marks it. 我在听 but 我没听见 is perfectly logical.',
  dialogueTitle: 'Dialogue: films and songs',
  scene: 'Evening chat about films and music. Bonus word: 字幕 zìmù = subtitles (your best friend in a Chinese film).',
  dialogue: [
    ['李明', ['你 喜欢 看 电影 吗 ？'], 'Do you like watching films? (preview: 看 in lesson 26)'],
    ['Anna', ['喜欢 。 我 去 电影院 ， 也 在 家 看 电视 。'], 'I do. I go to the cinema, and I also watch TV at home.'],
    ['李明', ['我 的 电脑 很 大 ， 电影 有', bonus('字幕', 'zìmù', 'subtitles'), '。'], 'My computer is big, and the film has subtitles.'],
    ['Anna', ['电影 好看 吗 ？'], 'Is the film good?'],
    ['李明', ['很 好看 。 你 听 歌 吗 ？'], 'Very good. Do you listen to songs?'],
    ['Anna', ['我 听 歌 ， 也 唱 歌 。'], 'I listen to songs, and I sing too.'],
    ['李明', ['你 唱 歌 很 好听 。 我 说 中文 ， 你 听见 吗 ？'], 'You sing very well. I am speaking Chinese — can you hear me?'],
    ['Anna', ['我 听见 了 。 我 喜欢 和 你 说话 。'], 'I heard you. I like talking with you. (preview: 和 in lesson 27)'],
  ],
  grammar: {
    title: 'Grammar: 听 vs 听见, 好看 / 好听, 说中文 / 说话',
    explain: '听 tīng is the action of listening; 听见 tīngjiàn is the sound actually reaching you: 你听见吗？ (can you hear?), 我听见了 (I heard it). English hides this, Chinese marks it — 我在听 but 我没听见 is perfectly logical. 好 + verb makes a compliment pattern: 好看 (good to watch — films, photos, people), 好听 (good to hear — songs, voices), and you already know 好吃 (good to eat) and 好玩儿 (fun). 说 shuō takes a language or content: 说中文. 说话 is the activity of talking: 我喜欢和你说话.',
    pattern: '听 (action) vs 听见 (reached you) · 好看/好听/好吃 · 说中文 / 说话',
    examples: [
      [['我 听 歌 。'], 'I listen to songs.'],
      [['你 听见 了 吗 ？'], 'Did you hear it?'],
      [['你 的 歌 很 好听 。'], 'Your song is lovely to listen to.'],
    ],
    drills: [
      ['fill-blank', '我 ___ 了，你说话很好听。(I heard you.)', ['听见', '听', '唱'], '听见', { dictId: 'w-tingjian', explainEn: 'The sound reached you: 听见, not just 听.' }],
      ['choose-meaning', '好听 describes…', ['a song or voice', 'a film', 'a dish'], 'a song or voice', { dictId: 'w-haoting' }],
    ],
  },
  listening: [
    ['choose-meaning', 'Where does she watch films?', ['cinema and TV at home', 'only on her computer', 'only at the cinema'], 'cinema and TV at home', 'w-dianyingyuan', 'Anna', ['我 去 电影院 ， 也 在 家 看 电视 。'], 'I go to the cinema, and I also watch TV at home.'],
    ['choose-meaning', 'What does she do?', ['listens to songs and sings', 'only sings', 'writes songs'], 'listens to songs and sings', 'w-chang', 'Anna', ['我 听 歌 ， 也 唱 歌 。'], 'I listen to songs, and I sing too.'],
    ['choose-meaning', 'Did she hear him?', ['Yes, she heard him', 'No, she did not hear', 'She was singing'], 'Yes, she heard him', 'w-tingjian', 'Anna', ['我 听见 了 。'], 'I heard you.'],
  ],
  speaking: [1, 7],
  roleplay: {
    title: 'Roleplay: film night', scene: 'Li Ming asks about films, then whether you heard his song. You go to the cinema; you heard it, and it was lovely.',
    turns: [
      { npc: [['你 喜欢 看 电影 吗 ？'], 'Do you like watching films?'],
        prompt: 'Say yes, you go to the cinema to watch films.',
        choices: [
          [true, ['喜欢 ， 我 去 电影院 看 电影 。'], 'I do — I go to the cinema to watch films.', '去电影院看电影: place, then purpose. Film night sorted.'],
          [false, ['我 喜欢 电影院 看 我 。'], '(reversed)', '电影院看我 has the cinema watching you. Tempting plot twist, wrong sentence: 我去电影院看电影.'],
        ] },
      { npc: [['你 听见 我 的 歌 吗 ？'], 'Did you hear my song?'],
        prompt: 'Say you heard it, and he sings very well.',
        choices: [
          [true, ['我 听见 了 ， 你 唱 歌 很 好听 。'], 'I heard it — you sing very well.', '听见了 for the sound landing, 好听 for the compliment.'],
          [false, ['我 听 歌 了 。'], '(listened, not heard)', '我听歌了 says you listened to songs. For the sound landing, 听见 is the word: 我听见了.'],
        ] },
    ],
    summary: 'You talked films and music — 听见 for hearing it land, 好看 and 好听 for compliments.',
  },
  writing: ['电', '影', '歌', '听'],
  quiz: [
    ['choose-meaning', '电脑 means…', ['computer', 'television', 'cinema'], 'computer', 'w-diannao'],
    ['choose-pinyin', '电影院 (cinema) is pronounced…', ['diànyǐngyuàn', 'diànyīngyuàn', 'diànyǐngyuán'], 'diànyǐngyuàn', 'w-dianyingyuan'],
    ['fill-blank', '我 ___ 了。(I heard it.)', ['听见', '唱', '说'], '听见', 'w-tingjian'],
    ['choose-meaning', '好看 describes…', ['a film, photo or person', 'a song', 'a dish'], 'a film, photo or person', 'w-haokan'],
    ['choose-meaning', '说话 means…', ['to talk / speak', 'to sing', 'to listen'], 'to talk / speak', 'w-shuohua'],
  ],
});

const L21 = m2Lesson({
  n: 21, titleZh: '这本书多少钱？', canDo: 'Count books, clothes and animals with the right measure words.',
  grammarId: 'g-measure-words',
  culture: '个 is the emergency measure word and usually understood. Native speech prefers specific ones: 本 for books, 件 for clothes, 只 for animals. Learning a few pairs instantly sounds more precise.',
  dialogueTitle: 'Dialogue: bookshop and clothes',
  scene: 'Anna is shopping with Li Ming: books first, then clothes. Bonus phrase: 怎么卖 zěnme mài = how much is this (market-style asking).',
  dialogue: [
    ['Anna', ['请问 ， 这 本 书 多少 钱 ？'], 'Excuse me, how much is this book? (preview: 书 in lesson 24)'],
    ['李明', ['这 本 书', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 3rd tone is spoken yì: 一百 yì bǎi.' }, '百 块 ， 那 本 书 五 十 块 。'], 'This book is a hundred yuan; that book is fifty.'],
    ['Anna', ['这些 书 很 便宜 。 那些 衣服 呢 ？'], 'These books are cheap. What about those clothes?'],
    ['李明', ['那些 衣服', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 3rd tone is spoken yì.' }, '百 五 十 块 。 这 件 衣服 五 十 块 。'], 'Those clothes are a hundred and fifty yuan. This item of clothing is fifty.'],
    ['Anna', ['这个', bonus('怎么卖', 'zěnme mài', 'how much is this (market-style)'), '？'], 'How much is this one?'],
    ['李明', ['这个 五 十 块 ， 那个 也 五 十 块 。'], 'This one is fifty; that one is fifty too.'],
    ['Anna', ['我 买 两 本 书 ， 也 买', { w: '一', spokenPinyin: 'yí', sandhiNote: '一 before a 4th tone is spoken yí: 一件 yí jiàn.' }, '件 衣服 。'], 'I will buy two books, and one item of clothing.'],
    ['李明', ['好 。 你 朋友 的 两 只 猫 很 小 ， 也 很 好玩儿 。'], 'Good. Your friend\'s two cats are small, and a lot of fun.'],
  ],
  grammar: {
    title: 'Grammar: measure words 本 / 件 / 只, and 两 not 二',
    explain: 'Counting needs a measure word between number and noun, and the measure depends on the noun: 本 for books （两本书）, 件 for clothes （一件衣服）, 只 for animals （两只猫）, and 个 as the emergency fallback you already know. These/ those split by number too: 这个/那个 (this/that one), 这些/那些 (these/those). For quantities, two is 两 liǎng, not 二 — 二 is for counting, dates and phone digits; 两本书, 两个小时, 两只猫. 些 xiē is some: 一些东西 (some things). Prices climb with 百 bǎi: 一百块， 一百五十块. At a market stall, 这个怎么卖？ sounds local; in fixed-price shops, 这个多少钱 stays clearest.',
    pattern: 'number + 本/件/只/个 + noun · 两 + measure · 这个/那个, 这些/那些',
    examples: [
      [['我 有 两 只 猫 。'], 'I have two cats.'],
      [[{ w: '一', spokenPinyin: 'yí', sandhiNote: '一 before a 4th tone is spoken yí: 一件 yí jiàn.' }, '件 衣服 五 十 块 。'], 'One item of clothing is fifty yuan.'],
      [['我 买', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 1st tone is spoken yì: 一些 yì xiē.' }, '些 东西 。'], 'I am buying some things.'],
    ],
    drills: [
      ['fill-blank', '我买两 ___ 书。(two books)', ['本', '件', '只'], '本', { dictId: 'w-ben', explainEn: 'Books take 本; clothes 件, animals 只.' }],
      ['choose-meaning', '两本书 means…', ['two books', 'two hundred books', 'these books'], 'two books', { dictId: 'w-liang' }],
    ],
  },
  listening: [
    ['choose-meaning', 'How much is this book?', ['a hundred yuan', 'fifty yuan', 'a hundred and fifty'], 'a hundred yuan', 'w-bai', '李明', ['这 本 书', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 3rd tone is spoken yì.' }, '百 块 。'], 'This book is a hundred yuan.'],
    ['choose-meaning', 'What will she buy?', ['two books and one item of clothing', 'two items of clothing', 'some books'], 'two books and one item of clothing', 'w-jian-2', 'Anna', ['我 买 两 本 书 ， 也 买', { w: '一', spokenPinyin: 'yí', sandhiNote: '一 before a 4th tone is spoken yí.' }, '件 衣服 。'], 'I will buy two books, and one item of clothing.'],
    ['choose-meaning', 'How many cats does the friend have?', ['two', 'one', 'some'], 'two', 'w-zhi', '李明', ['你 朋友 有 两 只 猫 。'], 'Your friend has two cats.'],
  ],
  speaking: [0, 6],
  roleplay: {
    title: 'Roleplay: buy the books', scene: 'You are Anna in a bookshop. This book is a hundred yuan, that one fifty; you buy two books and one item of clothing.',
    turns: [
      { npc: [['这 本 书 多少 钱 ？'], 'How much is this book?'],
        prompt: 'Say this book is a hundred yuan, that book is fifty.',
        choices: [
          [true, ['这 本 书', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 3rd tone is spoken yì.' }, '百 块 ， 那 本 书 五 十 块 。'], 'This book is a hundred yuan; that book is fifty.', '这本/那本 with prices in 块. Shopping like a regular.'],
          [false, ['这 本', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 3rd tone is spoken yì.' }, '百 书 块 。'], '(word order error)', '这本一百书块 scatters the book, the hundred and the yuan. Noun first, then price: 这本书一百块.'],
        ] },
      { npc: [['你 买 几 本 书 ？'], 'How many books are you buying?'],
        prompt: 'Say two books, and one item of clothing.',
        choices: [
          [true, ['我 买 两 本 书 ， 也 买', { w: '一', spokenPinyin: 'yí', sandhiNote: '一 before a 4th tone is spoken yí.' }, '件 衣服 。'], 'Two books, and one item of clothing.', '两本 and 一件 — right measure word each time.'],
          [false, ['我 买 二 本 书 。'], '(二 for 两)', '二本书 uses the counting two. Quantities take 两: 两本书. 二 keeps its job in dates and phone numbers.'],
        ] },
    ],
    summary: 'You counted books, clothes and cats — 本, 件, 只, and 两 for quantities.',
  },
  writing: ['本', '件', '只', '百'],
  quiz: [
    ['choose-meaning', '这个 means…', ['this one', 'that one', 'these'], 'this one', 'w-zhege'],
    ['choose-pinyin', '件 (measure word for clothes) is pronounced…', ['jiàn', 'jiǎn', 'qiàn'], 'jiàn', 'w-jian-2'],
    ['fill-blank', '我有两 ___ 猫。(two cats)', ['只', '本', '件'], '只', 'w-zhi'],
    ['choose-meaning', '两 is used for…', ['quantities (two books)', 'phone digits', 'dates'], 'quantities (two books)', 'w-liang'],
    ['choose-meaning', '一百块 means…', ['a hundred yuan', 'fifty yuan', 'some yuan'], 'a hundred yuan', 'w-bai'],
  ],
});

// ================= M2 batch 3: L22-L30 =================
const L22 = m2Lesson({
  n: 22, titleZh: '手机在哪里？', canDo: 'Say where things are: on, under, in front, behind, inside and outside.',
  grammarId: 'g-position',
  culture: '外边 is understood, but 外面 is the more common everyday word for outside. The same pattern gives 里面 for inside. 边 survives best in 这边 and 那边, this side and that side.',
  dialogueTitle: 'Dialogue: where is my phone?',
  scene: 'In the office, Anna cannot find her phone and her coat. Bonus words: 外面 wàimian = outside (the everyday word), 楼下 lóuxià = downstairs.',
  dialogue: [
    ['Anna', ['我 的 手机 在 哪里 ？'], 'Where is my phone?'],
    ['李明', ['手机 在 桌子 上 。 杯子 也 在 桌子 上 。'], 'Your phone is on the table. The cup is on the table too.'],
    ['Anna', ['电脑 前 边 没有 手机 。'], 'There is no phone in front of the computer.'],
    ['李明', ['手机 在 电脑 后 边 。'], 'The phone is behind the computer.'],
    ['Anna', ['谢谢 ！ 我 是', { w: '外', gloss: 'foreign (in 外国人)' }, '国 人 ， 中文 不 好 。 我 的 衣服 呢 ？'], 'Thanks! I am a foreigner, my Chinese is not good. Where is my coat?'],
    ['李明', ['衣服 在 椅子 下 边 。'], 'Your coat is under the chair.'],
    ['Anna', ['外边 冷 吗 ？ 我 想 去 外边 。'], 'Is it cold outside? I want to go outside.'],
    ['李明', [bonus('外面', 'wàimian', 'outside'), '很 冷 ， 房间 里 很 热 。 你 在 房间 里 喝 茶 吧 。'], 'It is very cold outside; inside the room is warm. Have some tea in the room.'],
  ],
  grammar: {
    title: 'Grammar: position words go after the noun',
    explain: 'English puts position first (on the table, under the chair); Chinese puts it after the noun: 桌子上 (table-on), 椅子下边 (chair-under). The pattern is noun + 上/下/前/后/里/外, often with 边 biān added: 上边, 下边, 前边, 后边, 里边, 外边. 里 and 外 also work alone: 房间里 (inside the room), 家里 (at home), 外国人 (foreigner, lit. outside-country person). For outside, daily speech prefers 外面 over 外边 — same meaning, more common word. Location sentences use 在: 手机在桌子上.',
    pattern: 'noun + 上/下/前/后/里/外 (+ 边) · thing + 在 + place',
    examples: [
      [['杯子 在 桌子 上 。'], 'The cup is on the table.'],
      [['猫 在 椅子 下 边 。'], 'The cat is under the chair.'],
      [[bonus('楼下', 'lóuxià', 'downstairs'), '有 商店 。'], 'There is a shop downstairs.'],
    ],
    drills: [
      ['fill-blank', '手机在桌子 ___。(on the table)', ['上', '下', '前'], '上', { dictId: 'w-shang', explainEn: 'Position comes after the noun: 桌子上.' }],
      ['choose-meaning', '衣服在椅子下边 means…', ['The coat is under the chair', 'The coat is on the chair', 'The chair is under the coat'], 'The coat is under the chair', { dictId: 'w-xia' }],
    ],
  },
  listening: [
    ['choose-meaning', 'Where is the phone?', ['behind the computer', 'in front of the computer', 'on the chair'], 'behind the computer', 'w-hou', '李明', ['手机 在 电脑 后 边 。'], 'The phone is behind the computer.'],
    ['choose-meaning', 'Where is the coat?', ['under the chair', 'on the table', 'outside'], 'under the chair', 'w-xia', '李明', ['衣服 在 椅子 下 边 。'], 'Your coat is under the chair.'],
    ['choose-meaning', 'What is the weather like?', ['cold outside, warm inside', 'hot outside, cold inside', 'cold everywhere'], 'cold outside, warm inside', 'w-waibian', '李明', [bonus('外面', 'wàimian', 'outside'), '很 冷 ， 房间 里 很 热 。'], 'It is very cold outside; inside the room is warm.'],
  ],
  speaking: [0, 7],
  roleplay: {
    title: 'Roleplay: find your things', scene: 'You are Anna in the office. Your phone is behind the computer; your coat is under the chair.',
    turns: [
      { npc: [['你 的 手机 在 哪里 ？'], 'Where is your phone?'],
        prompt: 'Say your phone is behind the computer.',
        choices: [
          [true, ['手机 在 电脑 后 边 。'], 'The phone is behind the computer.', '电脑后边 — position after the noun. Found it.'],
          [false, ['手机 后 边 在 电脑 。'], '(word order error)', '手机后边在电脑 puts the computer behind your phone. The landmark comes first: 电脑后边.'],
        ] },
      { npc: [['你 的 衣服 呢 ？'], 'And your coat?'],
        prompt: 'Say your coat is under the chair.',
        choices: [
          [true, ['衣服 在 椅子 下 边 。'], 'My coat is under the chair.', '椅子下边, exactly right.'],
          [false, ['下 边 椅子 在 衣服 。'], '(word order error)', '下边椅子在衣服 buries the chair under the coat. Thing first, then 在, then place: 衣服在椅子下边.'],
        ] },
    ],
    summary: 'You located your phone and coat — position words after the noun, every time.',
  },
  writing: ['上', '下', '前', '后'],
  quiz: [
    ['choose-meaning', '桌子上 means…', ['on the table', 'under the table', 'the table is big'], 'on the table', 'w-shang'],
    ['fill-blank', '猫在椅子 ___ 边。(under the chair)', ['下', '上', '外'], '下', 'w-xia'],
    ['choose-meaning', '外边 means…', ['outside', 'inside', 'behind'], 'outside', 'w-waibian'],
    ['choose-pinyin', '里 (inside) is pronounced…', ['lǐ', 'lì', 'lí'], 'lǐ', 'w-li'],
    ['choose-meaning', 'In 前边 and 后边, 边 means…', ['side', 'table', 'room'], 'side', 'w-bian'],
  ],
});

const L23 = m2Lesson({
  n: 23, titleZh: '早上六点起床', canDo: 'Talk about your daily routine: getting up, meals, sleep and rest.',
  grammarId: 'g-daily-routine',
  culture: '早上好 is polite but textbook-like among colleagues. A quick 早 or 早啊 with a nod is the normal office greeting. Save the full form for formal or first meetings.',
  dialogueTitle: 'Dialogue: morning routines',
  scene: 'Monday morning in the office. Anna and Li Ming compare routines. Bonus words: 早餐 zǎocān = breakfast (the menu word), 咖啡 kāfēi = coffee.',
  dialogue: [
    ['李明', ['早 ！ 你 今天 起床 很 早 。'], 'Morning! You got up very early today.'],
    ['Anna', ['我 早上 六 点 起床 。 七 点 吃 早饭 。'], 'I get up at six in the morning. I eat breakfast at seven.'],
    ['李明', ['你 早饭 吃 什么 ？'], 'What do you eat for breakfast?'],
    ['Anna', ['我 吃 面包 ， 喝', bonus('咖啡', 'kāfēi', 'coffee'), '。'], 'I eat bread and drink coffee.'],
    ['李明', ['我 早上 不 吃', bonus('早餐', 'zǎocān', 'breakfast (menu word)'), '， 中午 吃 午饭 。'], 'I do not eat breakfast in the morning; I eat lunch at noon.'],
    ['Anna', ['你 晚上', { w: '几', spokenPinyin: 'jí', sandhiNote: 'Two 3rd tones in a row: the first is spoken as a 2nd tone — 几点 jí diǎn.' }, '点 吃 晚饭 ？'], 'What time do you eat dinner in the evening?'],
    ['李明', ['我 晚上 七 点 吃 晚饭 ， 十 一 点 去 睡 了 。'], 'I eat dinner at seven in the evening, and go to bed at eleven.'],
    ['Anna', ['十 一 点 很 晚 ！ 我 十 点 睡觉 ， 睡 八 个 小时 。 星期 六 我 休息 。'], 'Eleven is very late! I go to bed at ten and sleep eight hours. On Saturdays I rest.'],
  ],
  grammar: {
    title: 'Grammar: your day, in time order',
    explain: 'Routines run time first, then action: 我早上六点起床 (morning, six o\'clock, get up). 早 zǎo alone is both the greeting (morning!) and early: 起床很早. Its partner 晚 wǎn is late: 十一点很晚. Meals are 早饭/午饭/晚饭; menus and hotels write 早餐 for breakfast. 睡觉 shuìjiào names the activity (sleep), while announcing bedtime people say 我去睡了 (I am going to bed now) — 我要睡觉 sounds like a child protesting. 睡 alone takes a duration: 睡八个小时. 休息 xiūxi is to rest or take a break.',
    pattern: 'time + 起床/吃早饭/吃午饭/吃晚饭/睡觉 · 我去睡了 (announcing bedtime)',
    examples: [
      [['我 六 点 起床 ， 七 点 吃 早饭 。'], 'I get up at six and eat breakfast at seven.'],
      [['我 晚上 十 点 睡觉 。'], 'I go to bed at ten in the evening.'],
      [['星期 六 我 休息 ，', BU4, '上班 。'], 'On Saturdays I rest and do not go to work.'],
    ],
    drills: [
      ['fill-blank', '我晚上十点 ___。(go to bed)', ['睡觉', '起床', '早饭'], '睡觉', { dictId: 'w-shuijiao' }],
      ['choose-meaning', 'A colleague says 早！ in the morning. It means…', ['Morning!', 'Too early!', 'Breakfast!'], 'Morning!', { dictId: 'w-zao', explainEn: 'Among colleagues, 早 alone is the normal greeting.' }],
    ],
  },
  listening: [
    ['choose-meaning', 'When does she get up?', ['six in the morning', 'seven in the morning', 'ten in the evening'], 'six in the morning', 'w-qichuang', 'Anna', ['我 早上 六 点 起床 。'], 'I get up at six in the morning.'],
    ['choose-meaning', 'What does he eat?', ['no breakfast, lunch at noon', 'bread and coffee', 'dinner at seven'], 'no breakfast, lunch at noon', 'w-wufan', '李明', ['我 早上 不 吃 早饭 ， 中午 吃 午饭 。'], 'I do not eat breakfast in the morning; I eat lunch at noon.'],
    ['choose-meaning', 'When does he go to bed?', ['eleven, very late', 'ten, eight hours', 'seven in the evening'], 'eleven, very late', 'w-wan-2', '李明', ['我 十 一 点 去 睡 了 。'], 'I go to bed at eleven.'],
  ],
  speaking: [1, 7],
  roleplay: {
    title: 'Roleplay: your routine', scene: 'Li Ming asks about your day. You get up at six and go to bed at ten.',
    turns: [
      { npc: [['你 几 点 起床 ？'], 'What time do you get up?'],
        prompt: 'Say you get up at six in the morning.',
        choices: [
          [true, ['我 早上 六 点 起床 。'], 'I get up at six in the morning.', 'Time first, then action. A routine you can set a clock by.'],
          [false, ['我 起床 早上 六 点 。'], '(word order error)', '我起床早上六点 gets up before the morning arrives. Chinese runs time first: 早上六点起床.'],
        ] },
      { npc: [['你 几 点 睡觉 ？'], 'What time do you go to bed?'],
        prompt: 'Say you go to bed at ten and sleep eight hours.',
        choices: [
          [true, ['我 十 点 睡觉 ， 睡 八 个 小时 。'], 'I go to bed at ten and sleep eight hours.', '睡觉 for bedtime, 睡 plus duration for the eight hours. Perfect.'],
          [false, ['我 睡觉 十 点 。'], '(word order error)', '我睡觉十点 sleeps the ten o clock itself. Time before action: 十点睡觉.'],
        ] },
    ],
    summary: 'You described your whole day — up at six, meals, bed at ten.',
  },
  writing: ['早', '晚', '睡', '休'],
  quiz: [
    ['choose-meaning', '起床 means…', ['to get up', 'to go to bed', 'to rest'], 'to get up', 'w-qichuang'],
    ['choose-meaning', '午饭 means…', ['lunch', 'breakfast', 'dinner'], 'lunch', 'w-wufan'],
    ['fill-blank', '我七点吃 ___。(breakfast)', ['早饭', '晚饭', '睡觉'], '早饭', 'w-zaofan'],
    ['choose-pinyin', '休息 (to rest) is pronounced…', ['xiūxi', 'xiùxi', 'shūxi'], 'xiūxi', 'w-xiuxi'],
    ['choose-meaning', '十一点很晚 means…', ['Eleven is very late', 'Eleven is very early', 'I sleep at eleven'], 'Eleven is very late', 'w-wan-2'],
  ],
});

const L24 = m2Lesson({
  n: 24, titleZh: '我学中文', canDo: 'Talk about school stages and learning Chinese characters.',
  grammarId: 'g-xue-du',
  culture: '读书 can mean reading or being in school, which confuses learners. For the physical act, 看书 is clear. For attending school, 上学 or 上大学 names the stage precisely.',
  dialogueTitle: 'Dialogue: school and characters',
  scene: 'Anna and Li Ming talk about their families at school, and Anna learning characters. Bonus words: 图书馆 túshūguǎn = library, 作业 zuòyè = homework.',
  dialogue: [
    ['李明', ['我 妹妹 在 中学 读书 ， 是 中学生 。'], 'My younger sister studies at a middle school; she is a middle-school student.'],
    ['Anna', ['我 哥哥 的 女儿 是 小学生 ， 在 小学 上学 。'], 'My older brother\'s daughter is a primary-school student; she goes to primary school.'],
    ['李明', ['小学生 有 很 多', bonus('作业', 'zuòyè', 'homework'), '吗 ？'], 'Do primary-school students have a lot of homework?'],
    ['Anna', ['不 多 。 大学生 呢 ？'], 'Not much. What about university students?'],
    ['李明', ['我 朋友 是 大学生 ， 在 大学 学 中文 ， 也 在', bonus('图书馆', 'túshūguǎn', 'library'), '读书 。'], 'My friend is a university student. He studies Chinese at university and reads in the library.'],
    ['Anna', ['我 也 学 中文 。 我 读 中文 书 ， 写 汉字 。'], 'I study Chinese too. I read Chinese books and write characters.'],
    ['李明', ['你 认识 多少 汉字 ？'], 'How many characters do you know?'],
    ['Anna', ['我 认识', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 3rd tone is spoken yì: 一百 yì bǎi.' }, '百 个 字 。 汉字 很 好玩儿 ！'], 'I know a hundred characters. Characters are fun!'],
  ],
  grammar: {
    title: 'Grammar: 学 a subject, 读 a book',
    explain: 'School climbs 小学 (primary) → 中学 (middle) → 大学 (university), and students add 生: 小学生, 中学生, 大学生. For learning a subject, speech uses 学 + subject: 学中文, 学汉语. 学习 is broader and more formal — 我在学习 sounds like a report. 读 dú reads a specific text: 读中文书, 读这个字. 读书 dúshū is the set phrase for reading or being in school: 在中学读书, 在图书馆读书. 汉字 are Chinese characters; 字 is a single character or word: 一百个字, a hundred characters.',
    pattern: '小学/中学/大学 + 生 · 学 + subject · 读 + book · 读书 (reading / in school)',
    examples: [
      [['我 在 大学 学 中文 。'], 'I study Chinese at university.'],
      [['我 读 这 本 书 。'], 'I am reading this book.'],
      [['这个 汉字 我', BU4, '认识 。'], 'I do not know this character.'],
    ],
    drills: [
      ['fill-blank', '我读这 ___ 书。(this book)', ['本', '件', '只'], '本', { dictId: 'w-shu', explainEn: 'Books take the measure word 本.' }],
      ['choose-meaning', '中学生 means…', ['middle-school student', 'Chinese student', 'university student'], 'middle-school student', { dictId: 'w-zhongxuesheng' }],
    ],
  },
  listening: [
    ['choose-meaning', 'Where does his sister study?', ['at a middle school', 'at a primary school', 'at university'], 'at a middle school', 'w-zhongxue', '李明', ['我 妹妹 在 中学 读书 。'], 'My younger sister studies at a middle school.'],
    ['choose-meaning', 'How many characters does she know?', ['a hundred', 'fifty', 'ten'], 'a hundred', 'w-zi', 'Anna', ['我 认识', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 3rd tone is spoken yì: 一百 yì bǎi.' }, '百 个 字 。'], 'I know a hundred characters.'],
    ['choose-meaning', 'What does his friend study?', ['Chinese at university', 'homework at school', 'characters at home'], 'Chinese at university', 'w-daxuesheng', '李明', ['我 朋友 是 大学生 ， 在 大学 学 中文 。'], 'My friend is a university student; he studies Chinese at university.'],
  ],
  speaking: [5, 7],
  roleplay: {
    title: 'Roleplay: learning Chinese', scene: 'Li Ming asks about your Chinese. You study Chinese, read Chinese books, and know a hundred characters.',
    turns: [
      { npc: [['你 学 什么 ？'], 'What do you study?'],
        prompt: 'Say you study Chinese and read Chinese books.',
        choices: [
          [true, ['我 学 中文 ， 我 读 中文 书 。'], 'I study Chinese and read Chinese books.', '学中文, 读中文书 — subject with 学, book with 读.'],
          [false, ['我 中文 学 。'], '(word order error)', '我中文学 puts Chinese before the learning. Verb first: 我学中文.'],
        ] },
      { npc: [['你 认识 多少 汉字 ？'], 'How many characters do you know?'],
        prompt: 'Say you know a hundred characters.',
        choices: [
          [true, ['我 认识', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 3rd tone is spoken yì: 一百 yì bǎi.' }, '百 个 字 。'], 'I know a hundred characters.', '一百个字, measure word in place. A hundred down, a lifetime to go.'],
          [false, ['我 认识', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 3rd tone is spoken yì: 一百 yì bǎi.' }, '百 字 个 。'], '(measure word error)', '一百字个 leaves 个 stranded at the end. Number, measure, noun: 一百个字.'],
        ] },
    ],
    summary: 'You talked about school stages and your hundred characters.',
  },
  writing: ['学', '书', '字', '读'],
  quiz: [
    ['choose-meaning', '小学 means…', ['primary school', 'middle school', 'university'], 'primary school', 'w-xiaoxue'],
    ['choose-meaning', '大学生 means…', ['university student', 'big student', 'teacher'], 'university student', 'w-daxuesheng'],
    ['fill-blank', '我 ___ 中文。(study Chinese)', ['学', '读', '写'], '学', 'w-xue'],
    ['choose-pinyin', '汉字 (Chinese character) is pronounced…', ['Hànzì', 'Hánzì', 'Hànzī'], 'Hànzì', 'w-hanzi'],
    ['choose-meaning', '读书 can mean…', ['reading, or being in school', 'writing homework', 'teaching'], 'reading, or being in school', 'w-dushu'],
  ],
});

const L25 = m2Lesson({
  n: 25, titleZh: '他们是我的朋友', canDo: 'Talk about other people: he, she, they, we, and male and female.',
  grammarId: 'g-pronouns',
  culture: '我们 may or may not include the listener. 咱们 always includes them, so 咱们走吧 warmly means let\'s go together. It is especially common in northern speech and team talk.',
  dialogueTitle: 'Dialogue: who is who in the photo?',
  scene: 'Li Ming shows Anna a photo of his university friends. Bonus words: 咱们 zánmen = we (including you), 对象 duìxiàng = partner.',
  dialogue: [
    ['Anna', ['这 是 你 的 朋友 们 吗 ？'], 'Are these your friends?'],
    ['李明', ['是 。 他们 是 我 的 大学 同学 。'], 'Yes. They are my university classmates.'],
    ['Anna', ['她 是 谁 ？ 他 呢 ？'], 'Who is she? And him?'],
    ['李明', ['她 是 我', bonus('对象', 'duìxiàng', 'partner'), '， 是 女 老师 。 他 是 男 老师 。'], 'She is my partner; she is a teacher. He is a teacher too. (lit. female teacher / male teacher)'],
    ['Anna', ['她们 呢 ？'], 'And them? (the women)'],
    ['李明', ['她们 是 我 的 朋友 。 我们 星期 六 去', name('上海', 'Shànghǎi'), '玩 。'], 'They are my friends. We are going to Shanghai on Saturday to have fun.'],
    ['Anna', [bonus('咱们', 'zánmen', 'we (including you)'), '也 去 吗 ？'], 'Are we going too? (you and me)'],
    ['李明', ['去 ！ 我 有 两 只 猫 ， 它们 是 朋友 。'], 'Yes! I have two cats; they are friends.'],
  ],
  grammar: {
    title: 'Grammar: 他 / 她 / 它 all sound like tā',
    explain: 'Spoken Chinese has one tā for he, she and it; writing splits it into 他 (he), 她 (she) and 它 (it, for things and animals). Add 们 men for plurals of people: 他们 (they, men or mixed), 她们 (they, women), 我们 (we), 朋友们 (friends). 它们 is the exception for groups of animals or things. 男 nán (male) and 女 nǚ (female) go before nouns: 男老师, 女老师, 男朋友, 女朋友. 我们 may or may not include the listener; 咱们 always does — 咱们走吧 is a warm let us go together.',
    pattern: '他/她/它 tā · + 们 = plural · 男/女 + noun · 我们 vs 咱们',
    examples: [
      [['她 是 女 老师 ， 他 是 男 老师 。'], 'She is a teacher; he is a teacher. (lit. female/male teacher)'],
      [['它 是 我 的 猫 ， 它 很 小 。'], 'It is my cat; it is very small.'],
      [['我们 是 朋友 ，', bonus('咱们', 'zánmen', 'we (including you)'), '星期 六 去 玩 。'], 'We are friends; let us go out on Saturday.'],
    ],
    drills: [
      ['fill-blank', '___ 是我的猫。(It is my cat.)', ['它', '他', '她'], '它', { dictId: 'w-ta-2', explainEn: 'Animals and things take 它; people take 他 or 她.' }],
      ['choose-meaning', '她们 means…', ['they (women)', 'they (men or mixed)', 'we'], 'they (women)', { dictId: 'w-tamen-3' }],
    ],
  },
  listening: [
    ['choose-meaning', 'Who are they?', ['she is a teacher, he is a teacher', 'she is his sister, he is his brother', 'they are students'], 'she is a teacher, he is a teacher', 'w-nv', '李明', ['她 是 女 老师 ， 他 是 男 老师 。'], 'She is a teacher; he is a teacher.'],
    ['choose-meaning', 'What are they doing on Saturday?', ['going to Shanghai to have fun', 'studying Chinese', 'looking at photos'], 'going to Shanghai to have fun', 'w-women', '李明', ['我们 星期 六 去', name('上海', 'Shànghǎi'), '玩 。'], 'We are going to Shanghai on Saturday to have fun.'],
    ['choose-meaning', 'How many cats does he have?', ['two, and they are friends', 'one small cat', 'no cats'], 'two, and they are friends', 'w-tamen-2', '李明', ['我 有 两 只 猫 ， 它们 是 朋友 。'], 'I have two cats; they are friends.'],
  ],
  speaking: [3, 5],
  roleplay: {
    title: 'Roleplay: who is she?', scene: 'You are Anna looking at the photo. His partner is a teacher; on Saturday you all go to Shanghai.',
    turns: [
      { npc: [['她 是 谁 ？'], 'Who is she?'],
        prompt: 'Say she is his partner and a teacher.',
        choices: [
          [true, ['她 是 你', bonus('对象', 'duìxiàng', 'partner'), '， 是 女 老师 。'], 'She is your partner; she is a teacher.', '她 with the female radical, 对象 for partner. Written Chinese approves.'],
          [false, ['他 是 你', bonus('对象', 'duìxiàng', 'partner'), '。'], '(wrong written pronoun)', 'Spoken, nobody would notice — tā is tā. Written, 他 turns his girlfriend into a man. She is 她.'],
        ] },
      { npc: [['你们 星期 六 去 哪里 ？'], 'Where are you all going on Saturday?'],
        prompt: 'Say you are going to Shanghai to have fun.',
        choices: [
          [true, ['我们 星期 六 去', name('上海', 'Shànghǎi'), '玩 。'], 'We are going to Shanghai on Saturday to have fun.', 'Time before the trip: 星期六去上海玩. Weekend sorted.'],
          [false, ['我们 去', name('上海', 'Shànghǎi'), '玩 星期 六 。'], '(word order error)', '去上海玩星期六 tacks Saturday on the end, English-style. Time comes before the action.'],
        ] },
    ],
    summary: 'You sorted he, she, they and we — one sound, three written forms.',
  },
  writing: ['他', '她', '男', '女'],
  quiz: [
    ['choose-meaning', '他 means…', ['he / him', 'she / her', 'it'], 'he / him', 'w-ta'],
    ['choose-meaning', '她 means…', ['she / her', 'he / him', 'they'], 'she / her', 'w-ta-3'],
    ['fill-blank', '___ 是我的朋友。(They, the women)', ['她们', '他们', '我们'], '她们', 'w-tamen-3'],
    ['choose-pinyin', '我们 (we) is pronounced…', ['wǒmen', 'wǒmēn', 'wòmén'], 'wǒmen', 'w-women'],
    ['choose-meaning', '们 in 朋友们 does what?', ['makes it plural (friends)', 'makes it polite', 'means female'], 'makes it plural (friends)', 'w-men'],
  ],
});

const L26 = m2Lesson({
  n: 26, titleZh: '在超市买东西', canDo: 'Shop in a supermarket, find things, and read prices.',
  grammarId: 'g-kan-kanjian',
  culture: 'Prices are written in 元, but spoken in 块, with 毛 for ten-cent units: 五块五. Reading a price tag aloud with 元 sounds like a newsreader, not a shopper.',
  dialogueTitle: 'Dialogue: supermarket run',
  scene: 'Anna shops with Li Ming in a big supermarket. Bonus words: 便利店 biànlìdiàn = convenience store, 打折 dǎzhé = on discount.',
  dialogue: [
    ['李明', ['这 家 超市 很 大 。 你 想 买 什么 ？'], 'This supermarket is big. What do you want to buy?'],
    ['Anna', ['我 想 买 牛奶 ， 也 想 买 鸡蛋 。'], 'I want to buy milk, and eggs too.'],
    ['李明', ['牛奶 在 水果 后 边 。 鸡蛋 在 牛奶 下 边 。'], 'The milk is behind the fruit. The eggs are under the milk.'],
    ['Anna', ['我 看见 牛奶 了 。 苹果 五 元 吗 ？'], 'I can see the milk now. Are the apples five yuan? (reading the price tag)'],
    ['李明', ['是 ， 五 块 。 今天 水果', bonus('打折', 'dǎzhé', 'on discount'), '。'], 'Yes, five kuai. Fruit is on discount today.'],
    ['Anna', ['我 想 找', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 1st tone is spoken yì: 一家 yì jiā.' }, '家', bonus('便利店', 'biànlìdiàn', 'convenience store'), '， 也 想 看 衣服 。'], 'I want to find a convenience store, and look at clothes too.'],
    ['李明', ['超市 外边 有', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 1st tone is spoken yì: 一家 yì jiā.' }, '家 店 ， 九 点 开 。'], 'There is a shop outside the supermarket; it opens at nine.'],
    ['Anna', ['这 件 衣服', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 1st tone is spoken yì: 一千 yì qiān.' }, '千 块 ， 太 贵 了 ！'], 'This item of clothing is a thousand yuan — too expensive!'],
  ],
  grammar: {
    title: 'Grammar: 看 (look) vs 看见 (actually see)',
    explain: '看 kàn is the action of looking; 看见 kànjiàn means the sight actually reached you — the same split as 听 and 听见. 我在找牛奶 (I am looking for the milk) but 我看见了 (I see it now). 找 zhǎo is to look for something you want to find. 开 kāi opens things and shops: 这家店九点开 (this shop opens at nine); you already know 开车, to drive. Prices are written with 元 but spoken in 块: the tag says 五元, people say 五块. Big prices climb 百 (hundred) then 千 qiān (thousand): 一千块.',
    pattern: '找 + thing · 看见了 (spotted it) · shop + time + 开 · written 元, spoken 块',
    examples: [
      [['你 看见 我 的 手机 了 吗 ？'], 'Have you seen my phone?'],
      [['这 家 店 九 点 开 。'], 'This shop opens at nine.'],
      [['苹果 五 元 ， 鸡蛋 十 元 。'], 'Apples five yuan, eggs ten yuan. (as written on the tags)'],
    ],
    drills: [
      ['fill-blank', '我 ___ 牛奶了。(I spotted the milk.)', ['看见', '听见', '说话'], '看见', { dictId: 'w-kanjian', explainEn: '看见 means it actually reached your eyes.' }],
      ['fill-blank', '这件衣服一 ___ 块。(a thousand yuan)', ['千', '本', '只'], '千', { dictId: 'w-qian' }],
    ],
  },
  listening: [
    ['choose-meaning', 'Where is the milk?', ['behind the fruit', 'under the eggs', 'outside the supermarket'], 'behind the fruit', 'w-niunai', '李明', ['牛奶 在 水果 后 边 。'], 'The milk is behind the fruit.'],
    ['choose-meaning', 'How much are the apples?', ['five yuan', 'ten yuan', 'a thousand yuan'], 'five yuan', 'w-yuan', 'Anna', ['苹果 五 元 。'], 'The apples are five yuan.'],
    ['choose-meaning', 'What does he think of the clothes?', ['a thousand yuan, too expensive', 'on discount today', 'very cheap'], 'a thousand yuan, too expensive', 'w-qian', '李明', ['这 件 衣服', { w: '一', spokenPinyin: 'yì', sandhiNote: '一 before a 1st tone is spoken yì: 一千 yì qiān.' }, '千 块 ， 太 贵 了 ！'], 'This item of clothing is a thousand yuan — too expensive!'],
  ],
  speaking: [1, 3],
  roleplay: {
    title: 'Roleplay: supermarket list', scene: 'You are Anna in the supermarket. You want milk and eggs; apples are five yuan.',
    turns: [
      { npc: [['你 想 买 什么 ？'], 'What do you want to buy?'],
        prompt: 'Say you want to buy milk, and eggs too.',
        choices: [
          [true, ['我 想 买 牛奶 ， 也 想 买 鸡蛋 。'], 'I want to buy milk, and eggs too.', '想买 twice, list complete. Breakfast is saved.'],
          [false, ['我 买 想 牛奶 。'], '(word order error)', '我买想牛奶 buys first and wants later. 想 goes before the verb: 我想买牛奶.'],
        ] },
      { npc: [['苹果 多少 钱 ？'], 'How much are the apples?'],
        prompt: 'Say five yuan, the way people say it.',
        choices: [
          [true, ['五 块 。'], 'Five yuan.', '五块, spoken style. The tag can keep its 元.'],
          [false, ['五 元 块 。'], '(mixed price systems)', '五元块 reads the tag and the spoken form at once. Pick one: written 五元, spoken 五块.'],
        ] },
    ],
    summary: 'You shopped a supermarket — found the milk, read the tags, said the prices like a local.',
  },
  writing: ['超', '找', '看', '果'],
  quiz: [
    ['choose-meaning', '超市 means…', ['supermarket', 'convenience store', 'bookshop'], 'supermarket', 'w-chaoshi'],
    ['choose-meaning', '牛奶 means…', ['milk', 'egg', 'fruit'], 'milk', 'w-niunai'],
    ['fill-blank', '我 ___ 牛奶了。(I can see the milk now.)', ['看见', '看', '找'], '看见', 'w-kanjian'],
    ['choose-meaning', '元 is used for prices…', ['in writing; speech says 块', 'only in speech', 'only for thousands'], 'in writing; speech says 块', 'w-yuan'],
    ['choose-pinyin', '千 (thousand) is pronounced…', ['qiān', 'qián', 'jiān'], 'qiān', 'w-qian'],
  ],
});

const L27 = m2Lesson({
  n: 27, titleZh: '我和朋友去上海', canDo: 'Connect people with 和 and 跟, give things, and say all, still and right.',
  grammarId: 'g-he-gei',
  culture: '和 connects nouns and appears in writing. For with a person, speech prefers 跟: 我跟你说, 跟朋友去. Using 和 everywhere is correct but slightly bookish.',
  dialogueTitle: 'Dialogue: plans and favours',
  scene: 'In the office, Anna asks Li Ming for help and talks about a Shanghai trip. Bonus words: 跟 gēn = with (a person), 帮忙 bāngmáng = to help.',
  dialogue: [
    ['李明', [name('Anna', 'Anna'), '， 你 有 事 吗 ？'], 'Anna, is something up? (lit. Do you have a matter?)'],
    ['Anna', ['有 事 。 你 能', bonus('帮忙', 'bāngmáng', 'to help'), '吗 ？ 我 想 给 妈妈 打电话 。'], 'Yes. Can you help? I want to call my mum.'],
    ['李明', ['你 妈妈 和 爸爸 在 家 吗 ？'], 'Are your mum and dad at home?'],
    ['Anna', ['对 ， 他们 都 在 家 。'], 'Right, they are both at home.'],
    ['李明', ['你 还 想 去', name('上海', 'Shànghǎi'), '吗 ？'], 'Do you still want to go to Shanghai?'],
    ['Anna', ['想 。 我', bonus('跟', 'gēn', 'with (a person)'), '朋友 去 ， 也 见 我 哥哥 。'], 'Yes. I am going with a friend, and seeing my older brother too.'],
    ['李明', ['你 哥哥 也 在', name('上海', 'Shànghǎi'), '吗 ？'], 'Is your brother in Shanghai too?'],
    ['Anna', ['在 。 我们 都 很 高兴 。'], 'Yes. We are all very happy.'],
  ],
  grammar: {
    title: 'Grammar: 和, 跟, 给, 还, 都 — small words, big jobs',
    explain: '和 hé connects nouns: 妈妈和爸爸, 我和朋友. It does not connect whole sentences like English and. For with a person in speech, 跟 gēn is more common: 我跟朋友去上海. 给 gěi gives: 给妈妈打电话 (call mum, lit. give mum a phone call), 请给我水 (please give me water). 还 hái is still or also: 你还想去吗 (do you still want to go). 都 dōu (all, both) sits before the verb or adjective, never before the subject: 他们都在家, 我们都很高兴. 对 duì is right or correct, and 见 jiàn is to meet or see a person: 见我哥哥. 事 shì is a matter: 有事 (something is up), 没事 (no problem).',
    pattern: 'noun + 和 + noun · 跟 + person + verb · 给 + person + thing · subject + 都 + verb',
    examples: [
      [['我 和 朋友 去', name('上海', 'Shànghǎi'), '。'], 'My friend and I are going to Shanghai.'],
      [['请 给 我 水 。'], 'Please give me some water.'],
      [['他们 都 来 了 。'], 'They have all come.'],
    ],
    drills: [
      ['fill-blank', '我们 ___ 很高兴。(We are all happy.)', ['都', '和', '给'], '都', { dictId: 'w-dou', explainEn: '都 goes before the adjective, after the subject.' }],
      ['choose-meaning', '你有事吗？ asks…', ['Is something up?', 'Are you busy tomorrow?', 'Do you have a job?'], 'Is something up?', { dictId: 'w-shi-2' }],
    ],
  },
  listening: [
    ['choose-meaning', 'What does she want to do?', ['call her mum', 'go to Shanghai', 'help Li Ming'], 'call her mum', 'w-gei', 'Anna', ['我 想 给 妈妈 打电话 。'], 'I want to call my mum.'],
    ['choose-meaning', 'Where are her parents?', ['both at home', 'both in Shanghai', 'both at work'], 'both at home', 'w-dou', 'Anna', ['他们 都 在 家 。'], 'They are both at home.'],
    ['choose-meaning', 'What is he asking?', ['Do you still want to go to Shanghai?', 'Do you want to go home?', 'Is your brother happy?'], 'Do you still want to go to Shanghai?', 'w-hai', '李明', ['你 还 想 去', name('上海', 'Shànghǎi'), '吗 ？'], 'Do you still want to go to Shanghai?'],
  ],
  speaking: [1, 5],
  roleplay: {
    title: 'Roleplay: ask for help, make plans', scene: 'You are Anna. Something is up, you need help, and you are going to Shanghai with a friend to see your brother.',
    turns: [
      { npc: [['你 有 事 吗 ？'], 'Is something up?'],
        prompt: 'Say yes, and ask if he can help.',
        choices: [
          [true, ['有 事 。 你 能', bonus('帮忙', 'bāngmáng', 'to help'), '吗 ？'], 'Yes. Can you help?', '有事, then the ask. Direct and polite.'],
          [false, ['没事 ， 有 事 。'], '(contradiction)', '没事，有事 — no problem, big problem. Pick one; Li Ming cannot help a riddle.'],
        ] },
      { npc: [['你', bonus('跟', 'gēn', 'with (a person)'), '谁 去', name('上海', 'Shànghǎi'), '？'], 'Who are you going to Shanghai with?'],
        prompt: 'Say you are going with a friend, and seeing your brother too.',
        choices: [
          [true, ['我', bonus('跟', 'gēn', 'with (a person)'), '朋友 去 ， 也 见 我 哥哥 。'], 'I am going with a friend, and seeing my older brother too.', '跟朋友去, then the plan. Trip and family, one sentence each.'],
          [false, ['我 去', bonus('跟', 'gēn', 'with (a person)'), '朋友', name('上海', 'Shànghǎi'), '。'], '(word order error)', '我去跟朋友上海 goes, withs a friend, then Shanghai. 跟朋友 comes before the going: 我跟朋友去上海.'],
        ] },
    ],
    summary: 'You asked for help and made plans — 和, 跟, 给, 还, 都 all doing their jobs.',
  },
  writing: ['和', '对', '给', '都'],
  quiz: [
    ['choose-meaning', '妈妈和爸爸 means…', ['mum and dad', 'mum with dad', 'mum or dad'], 'mum and dad', 'w-he-2'],
    ['choose-meaning', '对！ as a reply means…', ['Right!', 'Sorry!', 'Really?'], 'Right!', 'w-dui'],
    ['fill-blank', '请 ___ 我水。(Please give me water.)', ['给', '和', '都'], '给', 'w-gei'],
    ['choose-meaning', '你还想去吗？ asks…', ['Do you still want to go?', 'Do you want to go again?', 'Where do you want to go?'], 'Do you still want to go?', 'w-hai'],
    ['fill-blank', '他们 ___ 在家。(They are all at home.)', ['都', '还', '见'], '都', 'w-dou'],
  ],
});

const L28 = m2Lesson({
  n: 28, titleZh: '我有点儿累', canDo: 'Say a bit, some and half, and soften requests with 一下.',
  grammarId: 'g-youdianr-yidianr',
  culture: '有点儿 usually precedes adjectives with a slightly negative feel: 有点累, a bit tired. 一点儿 follows verbs or comparatives: 慢一点儿. Swapping them is a classic learner tell.',
  dialogueTitle: 'Dialogue: tired, hungry, sharing',
  scene: 'After work, Anna and Li Ming share dumplings. Bonus words: 累 lèi = tired, 慢 màn = slow.',
  dialogue: [
    ['李明', [name('Anna', 'Anna'), '， 你 今天', bonus('累', 'lèi', 'tired'), '吗 ？'], 'Anna, are you tired today?'],
    ['Anna', ['我 有点儿', bonus('累', 'lèi', 'tired'), '。 我 想 休息 一下 。'], 'I am a bit tired. I want to rest a little.'],
    ['李明', ['我们 吃 一些 饺子 ， 好 吗 ？'], 'Shall we eat some dumplings?'],
    ['Anna', ['好 。 有些 菜 很 好吃 ， 有些 不 好吃 。'], 'OK. Some dishes are very tasty, some are not.'],
    ['李明', ['有的 人 喜欢 吃 饺子 ， 有的 人 喜欢 吃 面条儿 。'], 'Some people like dumplings, some people like noodles.'],
    ['Anna', ['我 吃 一半 饺子 ， 你 吃 一半 。'], 'I will eat half the dumplings, you eat half.'],
    ['李明', ['好 。 你 喝 一点儿 茶 吗 ？'], 'OK. Would you like a little tea?'],
    ['Anna', ['喝 。 茶 有点儿 热 ，', bonus('慢', 'màn', 'slow'), '一点儿 喝 。'], 'Yes. The tea is a bit hot; drink it a bit more slowly.'],
  ],
  grammar: {
    title: 'Grammar: 有点儿 before, 一点儿 after',
    explain: '有点儿 yǒudiǎnr goes before an adjective, usually something slightly negative: 有点儿累 (a bit tired), 有点儿热 (a bit hot), 有点儿贵 (a bit expensive). 一点儿 yìdiǎnr goes after a verb or adjective: 喝一点儿茶 (drink a little tea), 慢一点儿 (a bit slower), 便宜一点儿 (a bit cheaper). Swapping them is the classic learner tell. 一些 yìxiē is some before a noun: 一些饺子. 有些 yǒuxiē and 有的 yǒude split a group: 有些菜好吃, 有的人喜欢饺子. 一半 yíbàn is half: 一半饺子. 一下 yíxià after a verb softens it: 休息一下, 看一下 — a quick little do of something.',
    pattern: '有点儿 + adjective · verb/adjective + 一点儿 · 一些 + noun · 有些/有的 + group · verb + 一下',
    examples: [
      [['我 有点儿', bonus('累', 'lèi', 'tired'), '， 想 休息 一下 。'], 'I am a bit tired; I want to rest a little.'],
      [['这 件 衣服 便宜 一点儿 。'], 'This item of clothing is a bit cheaper.'],
      [['有些 人 喜欢 喝 茶 ， 有些 人 喜欢 喝 水 。'], 'Some people like tea, some people like water.'],
    ],
    drills: [
      ['fill-blank', '我 ___ 累。(a bit tired)', ['有点儿', '一点儿', '一半'], '有点儿', { dictId: 'w-youdianr', explainEn: 'Before an adjective: 有点儿累.' }],
      ['fill-blank', '慢 ___ 。(a bit slower)', ['一点儿', '有点儿', '有的'], '一点儿', { dictId: 'w-yidianr', explainEn: 'After the adjective: 慢一点儿.' }],
    ],
  },
  listening: [
    ['choose-meaning', 'How does she feel?', ['a bit tired, wants to rest', 'very hungry', 'a bit hot'], 'a bit tired, wants to rest', 'w-youdianr', 'Anna', ['我 有点儿', bonus('累', 'lèi', 'tired'), '， 想 休息 一下 。'], 'I am a bit tired; I want to rest a little.'],
    ['choose-meaning', 'How do they share the dumplings?', ['half each', 'she eats them all', 'some today, some tomorrow'], 'half each', 'w-yiban', 'Anna', ['我 吃 一半 饺子 ， 你 吃 一半 。'], 'I will eat half the dumplings, you eat half.'],
    ['choose-meaning', 'What does she say about the dishes?', ['some are tasty, some are not', 'all are tasty', 'none are tasty'], 'some are tasty, some are not', 'w-youxie', 'Anna', ['有些 菜 很 好吃 ， 有些 不 好吃 。'], 'Some dishes are very tasty, some are not.'],
  ],
  speaking: [1, 5],
  roleplay: {
    title: 'Roleplay: a bit tired, half each', scene: 'You are Anna after work: a bit tired, sharing dumplings half and half.',
    turns: [
      { npc: [['你', bonus('累', 'lèi', 'tired'), '吗 ？'], 'Are you tired?'],
        prompt: 'Say you are a bit tired and want to rest a little.',
        choices: [
          [true, ['我 有点儿', bonus('累', 'lèi', 'tired'), '， 想 休息 一下 。'], 'I am a bit tired; I want to rest a little.', '有点儿 before 累, 一下 softening 休息. Textbook-perfect, life-sized.'],
          [false, ['我 一点儿', bonus('累', 'lèi', 'tired'), '。'], '(swapped pair)', '我一点儿累 swaps the pair. Before an adjective it is 有点儿: 我有点儿累.'],
        ] },
      { npc: [['你 吃 多少 饺子 ？'], 'How many dumplings will you eat?'],
        prompt: 'Say you will eat half, and he eats half.',
        choices: [
          [true, ['我 吃 一半 ， 你 吃 一半 。'], 'I will eat half, you eat half.', '一半 each. Diplomacy, dumpling-style.'],
          [false, ['我 一半 吃 饺子 。'], '(word order error)', '我一半吃饺子 sends half of you to eat. 一半 is the amount, after the verb: 我吃一半.'],
        ] },
    ],
    summary: 'You were a bit tired, rested a little, and split the dumplings half and half.',
  },
  writing: ['些', '半', '点', '下'],
  quiz: [
    ['fill-blank', '我 ___ 累。(a bit tired)', ['有点儿', '一点儿', '一些'], '有点儿', 'w-youdianr'],
    ['fill-blank', '喝 ___ 茶。(a little tea)', ['一点儿', '有点儿', '有的'], '一点儿', 'w-yidianr'],
    ['choose-meaning', '一半 means…', ['half', 'some', 'a little'], 'half', 'w-yiban'],
    ['choose-meaning', '一些饺子 means…', ['some dumplings', 'half the dumplings', 'a bit of dumpling'], 'some dumplings', 'w-yixie'],
    ['choose-meaning', '休息一下 means…', ['rest a little', 'rest tomorrow', 'rest at home'], 'rest a little', 'w-yixia'],
  ],
});

const L29 = m2Lesson({
  n: 29, titleZh: '你什么时候去？', canDo: 'Ask when, say ordinals and half past, and say what you are doing right now.',
  grammarId: 'g-shihou-zhengzai',
  culture: '日 belongs in written dates and 星期日. Spoken dates use 号: 五号, and counting days uses 天: 三天. Saying 五日 in chat sounds like reading a document aloud.',
  dialogueTitle: 'Dialogue: weekend plans',
  scene: 'Anna plans a Saturday trip to Shanghai. Bonus phrase: 下周 xià zhōu = next week.',
  dialogue: [
    ['李明', ['你 星期天 有 时间 吗 ？'], 'Do you have time on Sunday?'],
    ['Anna', ['星期日 我 休息 。 星期 六 我 去', name('上海', 'Shànghǎi'), '。'], 'On Sunday I rest. On Saturday I go to Shanghai.'],
    ['李明', ['你 什么 时候 去 ？'], 'When are you going?'],
    ['Anna', ['我 上午 九 点 半 去 。'], 'I go at half past nine in the morning.'],
    ['李明', ['你 现在 正在 做 什么 ？'], 'What are you doing right now?'],
    ['Anna', ['我 正在 工作 。 白天 工作 ， 晚上 休息 。'], 'I am working. I work in the daytime and rest in the evening.'],
    ['李明', ['你 是 我 的 第 一 个', { w: '外', gloss: 'foreign (in 外国朋友)' }, '国 朋友 。'], 'You are my first foreign friend.'],
    ['Anna', ['谢谢 ！', bonus('下周', 'xià zhōu', 'next week'), '见 ！'], 'Thanks! See you next week!'],
  ],
  grammar: {
    title: 'Grammar: 什么时候, 第, 正在, 半',
    explain: '什么时候 shénme shíhou asks when: 你什么时候去. 第 dì makes ordinals: 第一个 (the first one), 第一课 (lesson one), 第二天 (the second day). 正在 zhèngzài marks an action in progress: 我正在工作. Speech often shortens it to 在 + verb + 呢: 我在吃饭呢 — same meaning, more casual. 半 bàn is half: 九点半 (half past nine), 一半 (half of something, last lesson). 白天 báitiān is the daytime, partner to 晚上. Sunday is 星期天 in speech and 星期日 in writing; 日 alone belongs in written dates — spoken dates use 号.',
    pattern: '什么时候 + verb · 第 + number + measure · 正在 + verb (casual: 在 + verb + 呢) · hour 点半',
    examples: [
      [['你 什么 时候 有 时间 ？'], 'When do you have time?'],
      [['我 在 吃 饭 呢 。'], 'I am eating right now. (casual form of 正在吃饭)'],
      [['今天 是 十 二 月 五 日 。'], 'Today is 5 December. (written form; spoken: 十二月五号)'],
    ],
    drills: [
      ['fill-blank', '你 ___ 时候去？(When are you going?)', ['什么', '怎么', '哪个'], '什么', { dictId: 'w-shihou' }],
      ['fill-blank', '上午九点 ___ 。(half past nine)', ['半', '分', '号'], '半', { dictId: 'w-ban', explainEn: '点半 is half past the hour.' }],
    ],
  },
  listening: [
    ['choose-meaning', 'What does she do on Sunday?', ['rests', 'goes to Shanghai', 'works'], 'rests', 'w-xingqitian', 'Anna', ['星期天 我 休息 。'], 'On Sunday I rest.'],
    ['choose-meaning', 'When does she go to Shanghai?', ['Saturday, half past nine in the morning', 'Sunday, nine in the evening', 'next week'], 'Saturday, half past nine in the morning', 'w-ban', 'Anna', ['星期 六 上午 九 点 半 去', name('上海', 'Shànghǎi'), '。'], 'I go to Shanghai on Saturday at half past nine in the morning.'],
    ['choose-meaning', 'What is she doing now?', ['working', 'eating', 'resting'], 'working', 'w-zhengzai', 'Anna', ['我 正在 工作 。 白天 工作 ， 晚上 休息 。'], 'I am working. I work in the daytime and rest in the evening.'],
  ],
  speaking: [2, 5],
  roleplay: {
    title: 'Roleplay: when, and what now', scene: 'You are Anna. Shanghai on Saturday at half past nine; right now you are working.',
    turns: [
      { npc: [['你 什么 时候 去', name('上海', 'Shànghǎi'), '？'], 'When are you going to Shanghai?'],
        prompt: 'Say Saturday, half past nine in the morning.',
        choices: [
          [true, ['我 星期 六 上午 九 点 半 去 。'], 'I go on Saturday at half past nine in the morning.', 'Day, part of day, time, then go. Big to small, as always.'],
          [false, ['我 去', name('上海', 'Shànghǎi'), '星期 六 九 点 半 。'], '(word order error)', '我去上海星期六九点半 travels first and checks the calendar later. Time before action.'],
        ] },
      { npc: [['你 正在 做 什么 ？'], 'What are you doing right now?'],
        prompt: 'Say you are working.',
        choices: [
          [true, ['我 正在 工作 。'], 'I am working.', '正在工作, action in progress. Short and true.'],
          [false, ['我 工作 正在 。'], '(word order error)', '我工作正在 puts the in-progress after the work, like a label that fell off. 正在 goes before the verb.'],
        ] },
    ],
    summary: 'You fixed a departure time and reported live from your desk.',
  },
  writing: ['第', '半', '日', '时'],
  quiz: [
    ['choose-meaning', '什么时候 asks…', ['when', 'where', 'how'], 'when', 'w-shihou'],
    ['choose-meaning', '星期天 means…', ['Sunday', 'Saturday', 'weekday'], 'Sunday', 'w-xingqitian'],
    ['fill-blank', '第 ___ 个朋友。(the first friend)', ['一', '半', '日'], '一', 'w-di'],
    ['choose-meaning', '我正在工作 means…', ['I am working right now', 'I work every day', 'I want to work'], 'I am working right now', 'w-zhengzai'],
    ['choose-meaning', '九点半 means…', ['half past nine', 'nine thirty in the evening only', 'half of nine'], 'half past nine', 'w-ban'],
  ],
});

const L30 = m2Lesson({
  n: 30, titleZh: '我在这里', canDo: 'Find people and places, travel alone, and put all thirty lessons to work.',
  grammarId: 'g-place-words',
  culture: '这里 and 那里 are neutral and safe. 这儿 and 那儿 carry northern flavour and appear constantly in Beijing speech. Southern speakers often keep the 里 forms.',
  dialogueTitle: 'Dialogue: Anna travels alone',
  scene: 'Saturday in Shanghai. Anna travelled alone by high-speed rail and meets Li Ming for lunch — thirty lessons, working in the wild. Bonus words: 高铁 gāotiě = high-speed rail, 谢啦 xiè la = thanks (casual, to a friend).',
  dialogue: [
    ['李明', [name('Anna', 'Anna'), '， 你 在 哪儿 ？'], 'Anna, where are you?'],
    ['Anna', ['我 在 这里 。 我 坐', bonus('高铁', 'gāotiě', 'high-speed rail'), '来', name('上海', 'Shànghǎi'), '了 。'], 'I am here. I came to Shanghai by high-speed rail.'],
    ['李明', ['我 在 这儿 。 那里 有 商店 。'], 'I am here. There is a shop over there.'],
    ['Anna', ['我 看见 你 了 ！ 你 在 那边 ， 我 在 这边 。'], 'I see you! You are over there, I am on this side.'],
    ['李明', ['对 ！ 我们 去 那边 吃 午饭 吧 。'], 'Right! Let us go over there for lunch.'],
    ['Anna', ['好 。 我 想 吃 饺子 ， 也 想 喝 一点儿 茶 。'], 'OK. I want dumplings, and a little tea too.'],
    ['李明', ['你 中文 很 好 ！ 你', { w: '一', spokenPinyin: 'yí', sandhiNote: '一 before a 4th tone is spoken yí: 一个 yí gè.' }, '个 人 来', name('上海', 'Shànghǎi'), '， 很 好 ！'], 'Your Chinese is very good! You came to Shanghai alone — well done!'],
    ['Anna', [bonus('谢啦', 'xiè la', 'thanks (casual)'), '！ 我 喜欢', name('上海', 'Shànghǎi'), '， 也 喜欢 这里 。'], 'Thanks! I like Shanghai, and I like it here.'],
  ],
  grammar: {
    title: 'Grammar: here, there, and which side',
    explain: 'Place words come in pairs. Neutral, safe everywhere: 这里 (here), 那里 (there), 哪里 (where). Northern and casual: 这儿, 那儿, 哪儿 — Li Ming says 这儿, Anna says 这里, and both are right; pick one style and stay with it. 这边 and 那边 are this side and that side, for pointing across a street or a room: 你在那边, 我在这边. All of them follow 在: 我在这里, 你在哪儿. And that is the full survival kit: 请问, 商店在哪儿, 这个多少钱, 谢谢 — thirty lessons, ready to use.',
    pattern: '在 + 这里/那里 (neutral) · 在 + 这儿/那儿/哪儿 (northern) · 这边 vs 那边 (this/that side)',
    examples: [
      [['请问 ， 商店 在 哪儿 ？'], 'Excuse me, where is the shop?'],
      [['我 在 那儿 ， 你 来 吧 。'], 'I am over there; come on over.'],
      [['我们 去 这边 吃 午饭 吧 。'], 'Let us eat lunch on this side.'],
    ],
    drills: [
      ['fill-blank', '你在 ___？(Where are you? northern style)', ['哪儿', '这里', '那边'], '哪儿', { dictId: 'w-nar', explainEn: '哪儿 is the northern where; 哪里 is the neutral form.' }],
      ['choose-meaning', '我们去那边吧 means…', ['Let us go over there', 'We are over there', 'Where shall we go?'], 'Let us go over there', { dictId: 'w-nabian' }],
    ],
  },
  listening: [
    ['choose-meaning', 'Where is Anna?', ['here, arrived by high-speed rail', 'still on the train', 'at home'], 'here, arrived by high-speed rail', 'w-zheli', 'Anna', ['我 在 这里 。 我 坐', bonus('高铁', 'gāotiě', 'high-speed rail'), '来', name('上海', 'Shànghǎi'), '了 。'], 'I am here. I came to Shanghai by high-speed rail.'],
    ['choose-meaning', 'Where is Li Ming?', ['here, with a shop over there', 'in the shop', 'on the train'], 'here, with a shop over there', 'w-zher', '李明', ['我 在 这儿 。 那里 有 商店 。'], 'I am here. There is a shop over there.'],
    ['choose-meaning', 'How did Anna travel?', ['alone to Shanghai', 'with her brother', 'with Li Ming'], 'alone to Shanghai', 'w-nar', '李明', ['你', { w: '一', spokenPinyin: 'yí', sandhiNote: '一 before a 4th tone is spoken yí: 一个 yí gè.' }, '个 人 来', name('上海', 'Shànghǎi'), '， 很 好 ！'], 'You came to Shanghai alone — well done!'],
  ],
  speaking: [1, 7],
  roleplay: {
    title: 'Roleplay: final exam, real life', scene: 'You are Anna in Shanghai, alone, meeting Li Ming. No textbook — just you and thirty lessons.',
    turns: [
      { npc: [['你 在 哪儿 ？'], 'Where are you?'],
        prompt: 'Say you are here, and came to Shanghai by high-speed rail.',
        choices: [
          [true, ['我 在 这里 。 我 坐', bonus('高铁', 'gāotiě', 'high-speed rail'), '来', name('上海', 'Shànghǎi'), '了 。'], 'I am here. I came to Shanghai by high-speed rail.', '在这里, 坐高铁来. Lesson 9 and lesson 30, shaking hands.'],
          [false, ['我 在', name('上海', 'Shànghǎi'), '来', bonus('高铁', 'gāotiě', 'high-speed rail'), '了 。'], '(word order error)', '我在上海来高铁了 arrives by a train that is still coming. Vehicle before 来: 坐高铁来上海.'],
        ] },
      { npc: [['我们 去 哪儿 吃 午饭 ？'], 'Where shall we go for lunch?'],
        prompt: 'Say let us go over there; you want dumplings.',
        choices: [
          [true, ['我们 去 那边 吃 午饭 吧 。 我 想 吃 饺子 。'], 'Let us go over there for lunch. I want dumplings.', '去那边吃午饭, order placed before you even sit down. Course complete.'],
          [false, ['我们 午饭 去 那边 吃 吧 。'], '(word order error)', '我们午饭去那边吃吧 sends lunch out first. Go, then eat: 去那边吃午饭.'],
        ] },
    ],
    summary: 'You travelled alone, found your friend, and ordered lunch — thirty lessons of Chinese, working in the wild.',
  },
  writing: ['边', '里', '这', '那'],
  quiz: [
    ['choose-meaning', '哪儿 means…', ['where (northern style)', 'here', 'over there'], 'where (northern style)', 'w-nar'],
    ['choose-meaning', '这儿 means…', ['here (northern style)', 'there', 'this side'], 'here (northern style)', 'w-zher'],
    ['fill-blank', '我们去 ___ 吃午饭吧。(over there)', ['那边', '哪儿', '这里'], '那边', 'w-nabian'],
    ['choose-pinyin', '这里 (here) is pronounced…', ['zhèlǐ', 'zhèlī', 'zèlǐ'], 'zhèlǐ', 'w-zheli'],
    ['choose-meaning', '那里 means…', ['there', 'here', 'where'], 'there', 'w-nali-2'],
  ],
});

const m2Batch2 = [L13, L14, L15, L16, L17, L18, L19, L20, L21];
const m2Batch3 = [L22, L23, L24, L25, L26, L27, L28, L29, L30];


// ---- write outputs ----
mkdirSync(join(root, 'content/lessons'), { recursive: true });
const lessons = [...stage0, L1, L2, L3, ...m2Batch1, ...m2Batch2, ...m2Batch3];
for (const l of lessons) writeFileSync(join(root, `content/lessons/${l.lessonId}.json`), JSON.stringify(l, null, 1));
if (existsSync(join(root, 'content/lessons/sample-01.json'))) rmSync(join(root, 'content/lessons/sample-01.json'));

const coursePlan = {
  schemaVersion: 1, contentVersion: CONTENT_VERSION,
  standard: 'HSK 3.0 (2025 syllabus), level 1: 300 words',
  note: 'Allocation for M2 batch production. All 30 lessons are authored (M2 batch 1: L4-L12, batch 2: L13-L21, batch 3: L22-L30).',
  lessons: planIds.map((p, i) => ({
    lessonId: `hsk1-${String(i + 1).padStart(2, '0')}`, order: i + 1, titleEn: p.titleEn,
    status: 'authored', wordIds: p.wordIds,
    words: p.wordIds.map((id) => byId.get(id).hanzi),
  })),
};
writeFileSync(join(root, 'content/course-plan.json'), JSON.stringify(coursePlan, null, 1));

const course = {
  schemaVersion: 1, contentVersion: CONTENT_VERSION,
  standard: 'HSK 3.0 (2025 syllabus), level 1: 300 words, 246 recognition characters',
  stages: [
    { stage: 'stage0', titleEn: 'Stage 0: Pronunciation that works', lessons: stage0.map((l) => ({ lessonId: l.lessonId, file: `lessons/${l.lessonId}.json`, titleEn: l.titleEn, titleZh: l.titleZh, canDoEn: l.canDoEn })) },
    { stage: 'hsk1', titleEn: 'HSK 1: Survival Chinese (30 lessons)', lessons: coursePlan.lessons.map((p) => {
      const authored = lessons.find((l) => l.lessonId === p.lessonId);
      return {
        lessonId: p.lessonId, titleEn: p.titleEn, status: p.status,
        ...(p.status === 'authored' && authored
          ? { file: `lessons/${p.lessonId}.json`, titleZh: authored.titleZh, canDoEn: authored.canDoEn } : {}),
      };
    }) },
  ],
};
writeFileSync(join(root, 'content/course.json'), JSON.stringify(course, null, 1));

// backfill dictionary introducedIn + audioId; word audio placeholders
for (const p of coursePlan.lessons) for (const id of p.wordIds) byId.get(id).introducedIn = p.lessonId;
for (const e of dict) {
  e.audioId = `aud-w-${e.dictId.slice(2)}`;
  const prevWord = audioEntries[e.audioId];
  if (prevWord?.status === 'generated' && prevWord.text === e.hanzi) continue;
  audioEntries[e.audioId] = {
    file: null, status: 'planned', provider: 'azure-ai-speech', voice: null, speaker: null,
    text: e.hanzi, spokenPinyin: SANDHI[e.dictId]?.spokenPinyin ?? e.pinyin,
    format: 'mp3 mono 40kbps VBR 24kHz',
  };
}
writeFileSync(join(root, 'content/dict/hsk1-dict.json'), JSON.stringify(dictFile, null, 1));
writeFileSync(join(root, 'content/audio/manifest.json'), JSON.stringify({
  schemaVersion: 1,
  spec: existingManifest?.spec ?? 'Run python3 tools/gen-audio.py --write-manifest after authoring to assign dual voices (A zh-CN-XiaoxiaoNeural / B zh-CN-YunxiNeural) and hash-cache keys; --dry-run estimates without a key. Azure paid tier S0 only (F0 has no redistribution grant).',
  entries: audioEntries,
}, null, 1));
console.log(`authored ${lessons.length} lessons, plan covers ${allPlanned.length} words, audio placeholders ${Object.keys(audioEntries).length}`);
console.log(planIds.map((p, i) => `${i + 1}. ${p.titleEn} (${p.wordIds.length})`).join('\n'));
