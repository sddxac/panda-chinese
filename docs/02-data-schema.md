# M0-2 核心数据 JSON Schema

状态：M0 已确认，M1.0 已落地 schema/ 三份文件并含 2026-12-29 四项修正（strokesRef ASCII 化、Sentence.zh、FSRS 收紧、变调字段）。所有课程内容以 JSON 交付，构建时用 JSON Schema（draft 2020-12）+ 自定义交叉校验把关；校验不过不打包。

## 通用约定

- ID 全局唯一、稳定不变（改内容不改 ID，保住用户进度与卡片）：课 `hsk1-01`、词 `w-nihao`（拼音 slug，冲突加后缀）、句 `hsk1-01-dlg-01`、音频 `aud-hsk1-01-dlg-01`。
- 所有中文文本以预分词 token 数组存储，禁止存整句字符串再前端分词。
- 英文为界面与讲解语言；中文只出现在学习内容字段。
- 每份内容文件带 `schemaVersion` 与 `contentVersion`，引擎按版本兼容读取。

## 预分词 Token 与 Sentence

```jsonc
// Token：一个词或标点
{
  "t": "你好",              // 显示文本（汉字或标点）
  "dictId": "w-nihao",      // 词典索引；标点/专名可缺省
  "pinyin": "nǐ hǎo",       // 本句中的实际读音（多音字以此处为准）
  "gloss": "hello",         // 本句语境义（可与词典义不同）
  "spokenPinyin": "ní hǎo", // 可选：变调后实际读音（你好/不是/一个），音频按自然变调生成
  "sandhiNote": "3rd+3rd tone: first becomes 2nd", // 可选：英文变调说明，防初学者以为标音有误
  "tone": [3, 3]            // 每字声调，驱动声调颜色；轻声为 0
}

// Sentence：一句话 = token 数组 + 整句信息
{
  "id": "hsk1-01-dlg-01",
  "zh": "你好！",              // 原文对照，校验 tokens.map(t=>t.t).join('') === zh
  "tokens": [
    { "t": "你好", "dictId": "w-nihao", "pinyin": "nǐ hǎo", "gloss": "hello", "tone": [3, 3] },
    { "t": "！", "tone": [] }
  ],
  "en": "Hello!",
  "audioId": "aud-hsk1-01-dlg-01",
  "speaker": "A"            // 对话中区分角色，可选
}
```

渲染规则：拼音行由 token.pinyin 拼接、汉字行由 token.t 拼接，两行天然对齐；隐藏拼音只是不渲染拼音行。点任意带 dictId 的 token → 查 `dictionary` 表弹窗（词义/拼音/例句/收藏按钮）。

校验规则：token.t 拼接必须等于 Sentence.zh 原文字段（防漏字）；dictId 必须存在于词典；audioId 必须存在于音频 manifest。

## 词典条目 DictionaryEntry

```jsonc
{
  "dictId": "w-nihao",
  "hanzi": "你好",
  "pinyin": "nǐ hǎo",
  "pinyinPlain": "nihao",          // 搜索索引（无声调、无空格）
  "pos": "interjection",           // 词性（英文）
  "senses": ["hello", "hi"],       // 英文释义，源自 CC-CEDICT 时受 CC BY-SA 约束
  "hskLevel": 1,
  "hskStandard": "HSK3.0-2025",    // 词表口径写死
  "characters": ["你", "好"],       // 构成字，链到 characters 表
  "exampleSentenceIds": ["hsk1-01-dlg-01"],
  "audioId": "aud-w-nihao",
  "introducedIn": "hsk1-01"        // 首次出现的课，复习解锁依据
}
```

## 单字 CharacterEntry

```jsonc
{
  "char": "好",
  "pinyin": ["hǎo", "hào"],        // 全部读音，常用在前
  "radical": "女",
  "components": ["女", "子"],
  "meaningHint": "good; to like",  // 英文速记义
  "strokeCount": 6,
  "strokesRef": "hsk1-strokes.json#u597d", // 246 字合并单文件 + Unicode 十六进制键，ASCII 文件名防 aapt2/URL 编码坑
  "isWritingChar": true,           // 是否 100 个书写字之一
  "hskLevel": 1
}
```

## 单课 Lesson

```jsonc
{
  "schemaVersion": 1,
  "contentVersion": "2026-12-29",
  "lessonId": "hsk1-01",
  "stage": "hsk1",                  // stage0 | hsk1
  "order": 1,
  "titleEn": "Hello! Introducing yourself",
  "titleZh": "你好！介绍自己",
  "canDoEn": "Greet someone and say your name and nationality.",
  "newWordIds": ["w-nihao", "w-wo", "w-jiao", "..."],   // 约 10 个
  "newCharIds": ["你", "好", "我", "..."],
  "grammarPointIds": ["g-shi-copula"],
  "blocks": [ /* Block 数组，顺序即学习流程 */ ],
  "checkpoint": { /* 课末验收，见 quiz block */ }
}
```

### Block 类型（判别联合，`type` 字段区分）

| type | 用途 | 关键字段 |
|---|---|---|
| `dialogue` | 场景对话先行 | `sceneEn`、`sentences: Sentence[]`、可选 `imageRef` |
| `vocab` | 生词学字 | `wordIds`、每词展示模式（拼音先显后隐） |
| `grammar` | 语法点 | `grammarPointId`、`explainEn`（英文讲解）、`pattern`（句型模板）、`examples: Sentence[]`、`drills`（替换练习） |
| `listening` | 听力 | `items[]`：`audioId` + 题型（选词/选意/听写关键词）+ 选项 + 答案 |
| `speaking` | 跟读 | `sentenceIds`、录音对比开关、ASR 比对开关（可降级自评） |
| `roleplay` | 分支角色扮演 | 见下节图结构 |
| `reading` | 分级短文 | `paragraphs: Sentence[][]`、理解题 |
| `writing` | 描红/书写 | `charIds`、模式（trace 描红 / recall 凭记忆）、逐笔判定开关 |
| `quiz` | 小测/验收 | `items[]` 混合题型，覆盖本课新词与语法 |

每课标准流程：dialogue → vocab → grammar → listening → speaking/roleplay → writing（可选）→ quiz。阶段 0 用同一引擎，block 以发音练习为主（听音辨调、拼音拼读），不另写一套播放器。

题目 item 通用形：`{ id, kind, promptEn?, sentence?, audioId?, options?, answer, explainEn? }`，kind 枚举：`choose-word`、`choose-meaning`、`choose-pinyin`、`tone-choice`、`dictation`、`sentence-order`、`fill-blank`。答错自动写错词本（带 dictId 与错因 kind）。

## 角色扮演 Roleplay 图

```jsonc
{
  "type": "roleplay",
  "id": "hsk1-01-rp-01",
  "sceneEn": "You meet a new colleague. Greet her and introduce yourself.",
  "startNodeId": "n1",
  "nodes": [
    {
      "id": "n1",
      "speaker": "npc",
      "sentence": { /* Sentence：你好！你叫什么名字？ */ },
      "next": "n2"
    },
    {
      "id": "n2",
      "speaker": "learner",
      "promptEn": "Say your name.",
      "choices": [
        {
          "id": "c1",
          "sentence": { /* 我叫大卫。 */ },
          "correct": true,
          "feedbackEn": "Natural and polite.",
          "next": "n3"
        },
        {
          "id": "c2",
          "sentence": { /* 你叫大卫。 */ },
          "correct": false,
          "feedbackEn": "你 means 'you' — you just gave her your name!",
          "next": "n2"            // 答错留在本节点重试，不惩罚跳出
        }
      ],
      "speakMode": "choice-then-record"  // 先选后跟读录音；或 free-record 自由说
    },
    { "id": "n3", "speaker": "npc", "sentence": { /* 很高兴认识你！ */ }, "next": "end" },
    { "id": "end", "speaker": "system", "summaryEn": "You greeted and introduced yourself in Chinese." }
  ]
}
```

校验规则：startNodeId 存在；所有 next 指向存在节点；每个节点从 start 可达；除 end 外无死胡同；learner 节点至少一个 correct choice。

## FSRS 拆卡

一个词拆多张卡、按技能分别排期（借 Yutu 思路，自研实现）：

- `meaning`：看汉字 → 想词义/拼音（阅读识别）
- `listening`：听音频 → 选词/选义
- `pinyin-tone`：看汉字 → 选正确拼音声调
- `writing`：看拼音+词义 → 写汉字（仅书写字/用户开启时建卡）

```jsonc
// cards 表一条
{
  "cardId": "w-nihao:meaning",       // dictId + skill，确定性 ID，防重复建卡
  "dictId": "w-nihao",
  "skill": "meaning",                // meaning | listening | pinyin-tone | writing
  "source": "lesson",                // lesson | favorite | mistake
  "introducedIn": "hsk1-01",
  // ts-fsrs 状态（原样存取，不自创字段语义）
  "due": "2026-12-31T08:00:00.000Z",
  "stability": 2.31,
  "difficulty": 5.12,
  "elapsedDays": 0,
  "scheduledDays": 2,
  "reps": 1,
  "lapses": 0,
  "state": 2,                        // 0 New 1 Learning 2 Review 3 Relearning
  "lastReview": "2026-12-29T08:00:00.000Z",
  "suspended": false                 // 用户可暂停某卡，不删除历史
}
```

建卡时机：学完一课的 vocab block 后，为本课新词建 meaning+listening+pinyin-tone 三卡；**writing 卡默认不自动入队**，仅用户开启“书写强化”或实际练过该字描红时建卡。点词收藏立即建卡；错词本攻克过程复用已有卡不重复建。
每日队列：到期卡优先，新卡受每日新词上限（**默认 6 词**，推荐 5–6 词 ≈ 15–18 卡）控制，首页显示预计复习量，防复习债。**同词错峰（sibling burying）**：同一词的不同技能卡不在同一次复习里连续出现（纯函数 burySiblings + 单测，M1.0 已落地）。
评级：Again/Hard/Good/Easy 四档映射 ts-fsrs Rating；选择题答错自动 Again 并写错词本，答对由用户自评或按反应时间建议 Good。

```jsonc
// reviewLog 表一条
{
  "cardId": "w-nihao:meaning",
  "reviewedAt": "2026-12-29T08:00:00.000Z",
  "rating": 3,                       // 1 Again 2 Hard 3 Good 4 Easy
  "stateBefore": 1,
  "dueAfter": "2026-12-31T08:00:00.000Z",
  "durationMs": 4200
}
```

## 进度与错词

```jsonc
// progress 表一条（每课）
{
  "lessonId": "hsk1-01",
  "status": "in-progress",           // not-started | in-progress | completed
  "blockProgress": { "hsk1-01-blk-dialogue": "done" },
  "skillsDone": { "listening": true, "speaking": false, "reading": true, "writing": false },
  "checkpointScore": null,
  "completedAt": null,
  "updatedAt": "2026-12-29T08:00:00.000Z"
}

// mistakes 表一条
{
  "mistakeId": "m-20261229-001",
  "dictId": "w-mai-buy",
  "lessonId": "hsk1-05",
  "kind": "tone-choice",             // 错因 = 题目 kind
  "detailEn": "Confused mǎi (buy) with mài (sell)",
  "count": 2,
  "correctStreak": 0,                // 连对 2 次 -> resolved
  "resolved": false,
  "lastAt": "2026-12-29T08:00:00.000Z"
}
```

## 内容校验清单（validate-content 必须全过）

1. 每文件过对应 JSON Schema。
2. token 拼接 = 整句文本；dictId/audioId/grammarPointId 引用全部存在。
3. 本课 quiz/roleplay 用到的词 ⊆ 已学词 ∪ 本课新词（不超纲考未学词）。
4. roleplay 图可达性与死胡同检查。
5. newWordIds 与词典 introducedIn 一致；30 课新词并集 = 300 词表，无遗漏无重复引入。**局部模式（--partial，M1 阶段默认）**只校验已有课程的引用与不超纲，跳过并集检查；全量模式（M2）才查并集。
6. 音频 manifest 与实际文件一一对应，码率/时长在预算内。
7. credits.json 覆盖所有第三方数据来源。
8. 排课草案 course-plan.json 覆盖 300 词恰一次，已著课 newWordIds 与排课一致，词典 introducedIn 与引入课一致。
9. 不超纲规则：quiz 严格只考已引入+本课新词；roleplay 可复用本课对话/语法例句中已出现并 gloss 的预览词（如咖啡馆场景的的/有/女儿，正式引入在后续课）；stage0 为发音预览，豁免不超纲（newWordIds 为空）。
