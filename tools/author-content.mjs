// Authoring script for M1.1 content. Generates lesson JSON, course.json,
// course-plan.json (30-lesson allocation draft), audio manifest placeholders,
// and backfills dictionary introducedIn/audioId. Content itself is original;
// word list from hsk1-dict.json (itsyujay, CC BY 4.0).
// Run: node tools/author-content.mjs  (then npm run validate)
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT_VERSION = '2026-12-29-m1.3';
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
const audioEntries = {};
function S(id, speaker, tokens, en) {
  const zh = tokens.map((t) => t.t).join('');
  const audioId = `aud-${id}`;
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

// ---- write outputs ----
mkdirSync(join(root, 'content/lessons'), { recursive: true });
const lessons = [...stage0, L1, L2, L3];
for (const l of lessons) writeFileSync(join(root, `content/lessons/${l.lessonId}.json`), JSON.stringify(l, null, 1));
if (existsSync(join(root, 'content/lessons/sample-01.json'))) rmSync(join(root, 'content/lessons/sample-01.json'));

const coursePlan = {
  schemaVersion: 1, contentVersion: CONTENT_VERSION,
  standard: 'HSK 3.0 (2025 syllabus), level 1: 300 words',
  note: 'Allocation draft for M2 batch production. Lessons 1-3 are authored; 4-30 are planned themes with fixed word sets.',
  lessons: planIds.map((p, i) => ({
    lessonId: `hsk1-${String(i + 1).padStart(2, '0')}`, order: i + 1, titleEn: p.titleEn,
    status: i < 3 ? 'authored' : 'planned', wordIds: p.wordIds,
    words: p.wordIds.map((id) => byId.get(id).hanzi),
  })),
};
writeFileSync(join(root, 'content/course-plan.json'), JSON.stringify(coursePlan, null, 1));

const course = {
  schemaVersion: 1, contentVersion: CONTENT_VERSION,
  standard: 'HSK 3.0 (2025 syllabus), level 1: 300 words, 246 recognition characters',
  stages: [
    { stage: 'stage0', titleEn: 'Stage 0: Pronunciation that works', lessons: stage0.map((l) => ({ lessonId: l.lessonId, file: `lessons/${l.lessonId}.json`, titleEn: l.titleEn, titleZh: l.titleZh, canDoEn: l.canDoEn })) },
    { stage: 'hsk1', titleEn: 'HSK 1: Survival Chinese (30 lessons)', lessons: coursePlan.lessons.map((p) => ({
      lessonId: p.lessonId, titleEn: p.titleEn, status: p.status,
      ...(p.status === 'authored' ? { file: `lessons/${p.lessonId}.json`, titleZh: [L1, L2, L3][p.order - 1].titleZh, canDoEn: [L1, L2, L3][p.order - 1].canDoEn } : {}),
    })) },
  ],
};
writeFileSync(join(root, 'content/course.json'), JSON.stringify(course, null, 1));

// backfill dictionary introducedIn + audioId; word audio placeholders
for (const p of coursePlan.lessons) for (const id of p.wordIds) byId.get(id).introducedIn = p.lessonId;
for (const e of dict) {
  e.audioId = `aud-w-${e.dictId.slice(2)}`;
  audioEntries[e.audioId] = {
    file: null, status: 'planned', provider: 'azure-ai-speech', voice: null, speaker: null,
    text: e.hanzi, spokenPinyin: SANDHI[e.dictId]?.spokenPinyin ?? e.pinyin,
    format: 'mp3 mono 40kbps VBR 24kHz',
  };
}
writeFileSync(join(root, 'content/dict/hsk1-dict.json'), JSON.stringify(dictFile, null, 1));
writeFileSync(join(root, 'content/audio/manifest.json'), JSON.stringify({
  schemaVersion: 1,
  spec: 'Run python3 tools/gen-audio.py --write-manifest after authoring to assign dual voices (A zh-CN-XiaoxiaoNeural / B zh-CN-YunxiNeural) and hash-cache keys; --dry-run estimates without a key. Azure paid tier S0 only (F0 has no redistribution grant).',
  entries: audioEntries,
}, null, 1));
console.log(`authored ${lessons.length} lessons, plan covers ${allPlanned.length} words, audio placeholders ${Object.keys(audioEntries).length}`);
console.log(planIds.map((p, i) => `${i + 1}. ${p.titleEn} (${p.wordIds.length})`).join('\n'));
