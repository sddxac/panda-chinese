# M0-1 技术架构与目录结构

项目名 **PandaChinese**（副标题 Learn Chinese for Adults；儿童版小熊猫 Little Panda 的成人系列，2026-12-29 定名，原暂名 Hanzi Path 废弃）。状态：M0 已确认，M1.0 已完成（同步记录见 03 文档），待确认后进入 M1.1 写第 1–3 课。

## 已锁定决策

- V1 = 阶段 0 发音入门 + HSK 1 共 30 课；垂直切片先做核心引擎 + 阶段 0 + 第 1–3 课（M1），真机验证后再批量做剩余 27 课（M2）。
- 简体中文 + 英文界面；免费、无广告、无账号、离线优先。
- 一套前端代码双端交付：Web（PWA，手机竖屏优先、响应式兼容桌面）+ Android APK（复用小熊猫 WebView 壳思路，新包名、新签名）。
- 数据与引擎解耦：课程/对话/语法/角色扮演全部 JSON Schema 驱动，UI 组件不硬编码课程内容。
- 预分词 token 数组驱动点词查义，前端不做实时分词。
- IndexedDB 存词典、笔顺、进度、FSRS 卡片、错词本；localStorage 只存极小偏好（如主题），大数据禁止入内。
- 音频低码率人声，Web 按课懒加载，APK 控包体。
- 录音回放对比为必选离线能力；ASR 只预留桥接接口，降级为录音自评，不阻塞闭环。

## HSK 标准选定（写死）

采用 **HSK 3.0 的 2025 考试大纲**一级：300 词、246 个认读字、书写字为一级与二级合计 100 个。理由：这是现行考试口径，且 300 词正好对应 30 课 × 每课约 10 个新词，节奏对成人友好。

注意区分三套数字，避免混用：HSK 2.0 一级 150 词；2021 国家标准 GF0025-2021 一级 500 词/300 字；2025 考试大纲一级 300 词/246 字。本项目只用第三套，App 内标注 "HSK 3.0 (2025 syllabus)"，不暗示官方认证。

数据来源核实结论（M1.0，2026-12-29）：采用 itsyujay/hsk3-vocabulary（github.com/itsyujay/hsk3-vocabulary，数据版本 2026.11.7）。其 README/LICENSE 明示：数据（全部 JSON/CSV）CC BY 4.0，可用于 App（含商业），署名行 "HSK 3.0 word data: hsk3-vocabulary by Yujay (hanzidrill.com/open-data), CC BY 4.0."；词表/级别/拼音/词性源自 2025 大纲，英文释义与例句为该数据集自写（非 CC-CEDICT，故无 ShareAlike 传染）；音频单独 CC BY-NC 4.0，本项目不用。实测下载一级文件：正好 300 词、无重复、无缺释义；字表 char_level 一级正好 246 字；书写字 100 个在上游标为二级（1–2 级共用），其中 95 个在一级认读字内。已生成 content/dict/hsk1-dict.json（300 条）与 characters.json（246 条），credits.json 同步署名。备选核查：bezlant/hsk-3-vocabulary 同为 2025 口径 300 词但 CC BY-SA 4.0（释义源自 CC-CEDICT）；drkameleon/complete-hsk-vocabulary 为 MIT 但其 2025 口径（newest）一级去重后 294 词、2021 口径（new）506 词，均与 300 不符，不采用；ofou/hsk 为官方查询系统镜像（MIT 声明，但上游为官方数据、无英文释义），仅作交叉核对参考。注：官方大纲本身未开放授权，本项目依赖的是上述 CC BY 数据集的转录与自写释义，App 内不暗示官方认证。

## 前端框架

- **Vite + TypeScript + Preact**：组件化但体积小（Preact 约 3KB 级），适合课程播放器这类多状态 UI；不用 React 全家桶，不用重型状态库，状态用 Preact signals 或原生 store。
- 路由：hash 路由（`#/lesson/hsk1-01`），兼容 WebView `file://`/assets 加载与 PWA，无服务端重写依赖。
- IndexedDB：`idb` 薄封装（Promise 化），不引入 Dexie 等大库；表结构见下。
- FSRS：`ts-fsrs`（MIT），只用 scheduler，不用 optimizer（V1 用默认参数）。
- 笔顺：复用小熊猫已验证的 Make Me a Hanzi 笔顺数据渲染方式（Canvas/SVG 逐笔动画 + 描红），不引入 hanzi-writer 全量数据包，只打包 HSK 1 的 246 字笔顺子集。
- PWA：Service Worker 预缓存 App 壳，课程 JSON 与音频按课 runtime cache；离线可用，已学课程不依赖网络。
- 测试：Vitest（引擎/FSRS/数据校验逻辑）+ 内容校验脚本（Schema + 交叉引用）；沿用小熊猫的 DOM 测试思路做关键流程冒烟。

为什么不用纯原生 JS 单文件：小熊猫的单 `app.js` 已证明能跑，但成人版有课程引擎、角色扮演图、FSRS、词典四套状态，模块化 TS 更容易保证 M2 批量加课时不改引擎。

## 目录结构

```
panda-chinese/
  package.json
  vite.config.ts
  index.html
  public/
    manifest.webmanifest
    icons/
  src/
    main.tsx                 # 入口、路由挂载
    app/                     # 壳：导航、今日页、设置、授权页
    engine/
      lesson-player.ts       # 课时播放器：按 block 类型分发渲染
      blocks/                # dialogue/vocab/grammar/listening/speaking/roleplay/reading/writing/quiz
      token-text.tsx         # 预分词文本渲染 + 点词弹窗
      dict-popup.tsx         # 类 Pleco 查词弹窗 + 收藏
      roleplay.ts            # 分支图状态机
      audio.ts               # 播放抽象：Web Audio 元素 / 原生桥
      recorder.ts            # 录音抽象：MediaRecorder / 原生桥
      asr.ts                 # ASR 接口 + 降级自评
      fsrs.ts                # ts-fsrs 封装、拆卡、到期队列
      writing.ts             # 米字格描红/凭记忆写/逐笔判定
    data/
      db.ts                  # IndexedDB 打开、迁移、表定义
      repositories.ts        # dict/cards/progress/mistakes 读写
      backup.ts              # 导出/导入 JSON 备份
      content-loader.ts      # 课程包加载、版本检查、入库存
    platform/
      bridge.ts              # AndroidBridge 类型声明 + 能力探测
      web-fallbacks.ts       # Web 端降级实现
    styles/
  content/
    course.json              # 课程目录清单（阶段/课序/版本）
    lessons/
      stage0-01.json ...     # 阶段 0 各单元
      hsk1-01.json ... hsk1-30.json
    dict/
      hsk1-dict.json         # 300 词词典条目（构建时生成）
      characters.json        # 246 字：部首/部件/笔顺引用
    audio/
      manifest.json          # audioId -> 文件/时长/码率
      stage0/ hsk1-01/ ...   # 按课分目录，Web 懒加载单位
    credits.json             # 授权声明数据源（驱动授权页）
  schema/
    lesson.schema.json
    dict.schema.json
    backup.schema.json
  tools/
    validate-content.ts      # Schema + token 拼接 + 引用完整性校验
    build-dict.ts            # 由上游数据生成 dict/characters
    gen-audio.py             # TTS 批量生成 + 响度统一 + 转码
    check-audio-budget.ts    # 音频总量/包体预算检查
  android/
    app/src/main/java/com/pandachinese/app/MainActivity.java
    app/src/main/AndroidManifest.xml
    app/src/main/res/
    build-apk.sh             # 复用小熊猫手写构建链，精简版
  tests/
  docs/                      # 设计文档（本 M0 三件套归档处）
```

包名定为 `com.pandachinese.app`（M1.4 建壳时写死，签名 keystore 新建、密码走环境变量不进仓库——比小熊猫现有脚本更严一档）。

## IndexedDB 表设计

数据库名 `panda-chinese`，版本迁移用递增 version + upgrade 函数，禁止删库重建丢进度。

| Store | keyPath | 索引 | 内容 |
|---|---|---|---|
| `meta` | `key` | — | schemaVersion、contentVersion、installedAt、streak 等单例 |
| `dictionary` | `dictId` | `hanzi`、`pinyinPlain` | 词条：汉字/拼音/词义/词性/HSK 级别/例句引用 |
| `characters` | `char` | — | 单字：拼音/部首/部件/笔顺数据/书写字标记 |
| `lessons` | `lessonId` | `stage`、`order` | 已加载课程 JSON 缓存 + contentVersion |
| `cards` | `cardId` | `due`、`dictId`、`skill`、`state` | FSRS 卡片状态（见 Schema 文档） |
| `reviewLog` | 自增 | `cardId`、`reviewedAt` | 每次复习记录（未来 FSRS 参数优化与统计用） |
| `progress` | `lessonId` | — | 课时完成度、block 级进度、四技能完成标记 |
| `mistakes` | `mistakeId` | `dictId`、`lessonId`、`resolved` | 错词本：错因类型、次数、是否已攻克 |
| `settings` | `key` | — | 每日新词数、拼音显示模式、语速、主题等 |
| `recordings` | `recordingId` | `lessonId` | 用户录音 Blob（可选保留最近 N 条，可一键清除） |

说明：
- 收藏 = 给词建卡（`cards.source = "favorite"`），不单独建收藏表，避免双写不一致。
- 错词本与 FSRS 分工：错词本管“错过什么、错因”，FSRS 管“何时再练”；答错自动入错词本并影响卡片评级，连续答对两次移出未攻克列表。
- 词典/笔顺是只读内容数据，contentVersion 升级时整表替换；cards/progress/mistakes 是用户数据，升级永不覆盖。

## 备份导出/导入

- 导出：单个 JSON 文件，含 `backupVersion`、导出时间、cards、reviewLog、progress、mistakes、settings、meta；不含词典/课程等可再生内容，不含录音 Blob（体积与隐私）。
- 导入：先按 `backup.schema.json` 校验，展示摘要（卡片数、进度课数、导出时间）后由用户确认，整表替换用户数据；校验失败不写任何数据。
- Web 端用下载/文件选择；APK 端走桥接调系统文件选择器与分享。

## Android WebView 桥接清单

复用小熊猫已验证的桥（`AndroidBridge` + `window.__*` 回调模式），按成人版裁剪。所有回调带 requestId/generation 防串话（沿用小熊猫音频 generation 教训）。

复用（改名适配）：
- `isNative()` / `version()`：能力探测与版本。
- `playClip(path, rate)` / `stopAudio()`：原生 MediaPlayer 播 assets 音频，回调 `__clipDone(ok, requestId)`。固定内容音频走原生桥，不依赖 WebView 音频元素加载 assets。
- `startRecord()` / `stopRecord()` / `playRecording(rate)`：原生录音（WebView 内 getUserMedia 不可靠），含权限申请与 `__recError(reason)`。
- 更新三件套：`downloadUpdate(url)` / `cancelUpdateDownload()` / `openInstallSettings()`，GitHub+Gitee 双源竞速逻辑与小熊猫一致。
- `openUrl(url)`：域名白名单；`exitApp()`；返回键 `window.__back()`。

新增：
- `getCapabilities()`：返回 JSON `{asr: bool, recorder: bool, filePicker: bool, ...}`，前端据此降级，不靠猜 UA。
- `recognizeSpeech(requestId, lang, timeoutMs)`：预留 ASR 接口。V1 原生侧可先返回 unavailable，前端降级录音自评；后续接系统 SpeechRecognizer 或离线模型时不改前端协议。回调 `__asrResult(requestId, transcript, confidence)` / `__asrError(requestId, reason)`。
- `pickBackupFile()` / `shareBackup(json)`：备份导入导出。
- `vibrate(ms)`：答题反馈触感（可选，设置可关）。

明确不搬：PdfBox、ML Kit OCR、绘本导入——成人版 V1 不需要，砍掉可显著减小包体；V3 做拍照查词时再评估。

安全边界：WebView 只加载本地 assets，不加载远程 JS；桥接方法不接受任意路径/任意 URL（音频路径限 assets 内、openUrl 白名单、更新 URL 限双源域名）。

## 音频与包体预算

- 格式：**MP3 单声道 40kbps VBR、24kHz**（兼容性优先于 Opus：老 WebView/MediaPlayer 对 Opus 支持不一致）。响度统一约 -16 LUFS，人声清晰优先。
- 估算：40kbps ≈ 5KB/秒。V1 音频总量目标 ≤ 90 分钟 ≈ 27MB；APK 总包体目标 ≤ 45MB。M1 做完 3 课后实测单课音频量并外推 30 课，超预算先降码率到 32kbps 或削减重复例句音频（同词只录一次、例句复用）。
- Web 端：按课懒加载音频目录，Service Worker 缓存已学课；首屏只下 App 壳 + 目录清单。
- APK 端：V1 音频全打包保证真离线；若 M2 外推超预算，改为“前 10 课打包 + 后续课内下载数据包”，不在 M1 预先复杂化。
- TTS 声音授权：生成前确认所用语音可商用/可分发，授权信息写入 credits.json；固定内容全部预生成打包，不依赖设备 TTS 兜底（设备无中文语音包是小熊猫踩过的坑）。

## 双端构建思路

```
npm run validate        # 内容 Schema + 引用完整性 + 音频预算，CI 与本地同命令
npm run build:web       # Vite 构建 -> dist/（PWA），部署 GitHub Pages + Gitee 镜像
npm run build:apk       # build:web 产物同步到 android assets -> 手写构建链
                        # aapt2 + javac + d8 + zipalign + apksigner（无 Gradle，同小熊猫）
npm test                # Vitest + 内容校验
```

- 版本号单一来源：`package.json` version + versionCode 递增，构建时注入 Web 与 APK，测试不硬编码版本号（小熊猫教训）。
- 更新：Web 版刷新即新；APK 版沿用小熊猫双源竞速检查（version.json 小文件竞速、APK 只从胜出源下载一次），首页有检查更新按钮 + 启动横幅。
- 发布物：GitHub/Gitee Releases 双发，稳定下载链接各一；keystore 与密码永不进仓库。

## 授权页（M1 内置）

`content/credits.json` 驱动设置页 "Licenses & Credits"，至少含：CC-CEDICT（CC BY-SA 4.0）、Make Me a Hanzi 笔顺（Arphic Public License）与字典部分（LGPL）、ts-fsrs（MIT）、HSK 词表来源与版本说明、TTS 语音授权、原创内容声明。授权文本随包附带，不只放链接。


## M1.2 音频管线与 Azure 授权核查（2026-12-29）

### Azure 授权结论：S0 付费档可打包分发，F0 不行

- 官方依据（Microsoft Product Terms，Azure 服务条款，2026-12-22 抓取版）Foundry Tools and Content Safety → Text-to-Speech (TTS) Services：
  - "TTS Service output use rights: For Customers of the paid tier TTS Service only, Customer may use the audio output of prebuilt neural voices generated using the TTS Service, including for commercial purposes."（仅付费档客户可用预置神经语音的合成音频，含商业用途；打包进 App 离线分发属于该使用。）
  - "Customer Data submitted to TTS Services"：客户须对提交文本拥有全部权利（本项目对话/例句原创、词表 CC BY，满足）。
  - "Limit on Customer use of service output"：不得用输出创建/训练/改进同类或竞品服务。
  - 来源：https://www.microsoft.com/licensing/terms/product/MicrosoftAzureServices/all
- 免费档 F0 没有上述授权（条款明说 paid tier only）；F0 生成的音频不得随包分发，升级 S0 也不追溯。**生成必须用 Standard S0 资源**，哪怕用免费试用额度抵扣 S0 消费，档位仍是 S0（Microsoft Q&A 2026-12-10 官方论坛答复：S0 生成的 MP3 可商业嵌入 Android 应用离线分发；来源 https://learn.microsoft.com/en-us/answers/questions/6098306/title-commercial-and-permanent-usage-rights-for-az ）。
- 合成语音披露：Microsoft Enterprise AI Services Code of Conduct 要求披露 AI 生成内容、含合成语音的合成性质，不得让用户误以为真人。本项目 credits 页已写明 "generated with synthetic text-to-speech voices (Microsoft Azure AI Speech...)... not recordings of real people"，临时设备语音阶段同样明确标注。条款未规定必须署名 Microsoft 品牌，披露合成性质即可。
- 自定义/个人语音（Custom Neural Voice）有额外的语音人才授权与限制访问要求，本项目不用，只用预置神经语音。
- 未证实/保留项：条款原文未逐字写 "redistribute/embed in app"，结论由 "use ... including for commercial purposes" + 官方 Q&A 对同场景（MP3 嵌入 APK 离线播放）的明确答复支撑；订阅取消后已生成文件继续分发，官方 Q&A 说可以，但 Product Terms 无逐字条款——生成时留存当期条款快照与生成记录（manifest hash/voice）备查。如需书面确认，可对 S0 资源开 Azure 支持工单问授权澄清。

### 管线（tools/gen-audio.py，无密钥可干跑）

- 双人声：speaker A（Anna/学习者句/旁白/词典词）= zh-CN-XiaoxiaoNeural 女声；speaker B（李明/NPC 男声）= zh-CN-YunxiNeural 男声；均可配置（脚本顶部或 PANDA_VOICE_FEMALE/MALE 环境变量；更沉稳男声备选 zh-CN-YunyangNeural）。单句生词女声 -10% 语速更清晰；句子 0%。
- hash 缓存：sha256(provider|voice|rate|format|text)，原始合成缓存在 content/audio/.cache/<hash>.mp3（不进仓库）；增量/断点续跑：已缓存跳过、失败逐条报告重跑续上、改局部课文只重生成变化条目；同文本+同音色去重（375 条 → 368 次合成）。
- 后处理：ffmpeg loudnorm 两遍归一 -16 LUFS，单声道 24kHz 约 40kbps MP3，ASCII 文件名 public/audio/<audioId>.mp3；manifest 回填 file/durationSec/sizeBytes/hash，运行时清单 public/audio/manifest.json 供播放器懒加载。
- 密钥存 Muse 安全保险库（连接 custom.azure-speech，区域 uksouth），经 custom connector surrogate 通道在 helper `~/workspace/custom-connectors/custom.azure-speech/bin/tts.py` 内注入 Ocp-Apim-Subscription-Key 头；gen-audio.py 只把 SSML 经 stdin 交给 helper，脚本/环境变量/代码/日志均无真实密钥。`--dry-run` 不调用 API。并发 `--jobs`（默认 8），失败逐条记录、重跑按 hash 缓存断点续跑。

### M1 真实音频生成记录（2026-12-29）

- 生成时间 2026-12-29T19:56:52Z；provider Microsoft Azure AI Speech 预置神经语音；档位 Standard S0（付费）；区域 uksouth；音色 A/女声/词典词 zh-CN-XiaoxiaoNeural（词典词 -10%）、B/男声/NPC zh-CN-YunxiNeural。
- 授权依据（当期条款）：Microsoft Product Terms（Azure 服务条款，2026-12-22 抓取版）付费档 TTS 客户可用预置神经语音音频输出、含商业用途，F0 不含此授权；合成语音性质已在 credits 披露。来源 https://www.microsoft.com/licensing/terms/product/MicrosoftAzureServices/all 。生成记录同步存 `content/audio/manifest.json` 的 `generation` 字段。
- 结果：375/375 条生成成功、0 失败（去重 368 次合成、约 967 计费字符；先试生成你好句/电话 yāo 句/男声 NPC 句 3 条验证 200 与可解码后全量）。实测总大小 3.88MB、总时长 747.8 秒（12.5 分钟）：词典词 300 条 2.95MB/567.0 秒，阶段 0 22 条 0.22MB/42.6 秒，L1–3 53 条 0.71MB/138.2 秒。全部 24kHz 单声道 MP3 40kbps；volumedetect 粗检 375 条无削波（峰值最高 -0.7dB）、无近静音（mean 最低 -24.1dB）。
- 30 课外推修正：词典 2.95 + 阶段 0 0.22 + 课时句 0.71×10 ≈ **10.3MB / 约 33 分钟**（高于 M1.2 估算 8.2MB，因单条实际时长含垫音长于模型），APK ≤45MB 预算仍充足。
- 抽查状态：你好变调（ní hǎo）、电话号码一读 yāo、男女双人声均合成成功且 SSML/spokenPinyin 标注齐全，但听感**待用户真机抽听确认**；如 yāo/变调不对，在 manifest 条目加 ssmlText phoneme 后单条 `--only <audioId> --force` 重生成。
- 变调与特殊读法：Azure 按汉字自然读（含你好 ní hǎo 类变调），spokenPinyin 为参考；电话号码一读 yāo 需生成后抽听确认，必要时在 manifest 条目加 ssmlText（支持 phoneme 标签，hash 覆盖）重生成单条。

### 375 个 audioId 构成与 30 课包体估算（dry-run 实测）

- 构成：**300 个词典词**（aud-w-*，全 300 词表）+ 阶段 0 句/词 22 条 + HSK1 第 1–3 课句 53 条（对话/语法例句/听力/角色扮演）。即已含全量词典词音频，不是只有前三课。
- 当前量：375 条、去重后 368 次合成、约 967 计费字符；估算时长约 6.6 分钟、约 2.2MB（40kbps）。
- 外推 30 课：课时句按 53 条/3 课 ×10 = 530 条 + 阶段 0 22 + 词典 300 = **约 852 条、约 25 分钟、约 8.2MB**。APK ≤45MB 预算充足（音频约占 18%），词典词音频（约 1.4MB）全量打包无压力，无需按课懒加载下载；Web 端仍按文件懒加载播放。估算模型：3.6 汉字/秒+每条 0.35 秒垫音，生成后以 manifest 实测时长/大小复核。

### 播放/录音/角色扮演（M1.2 已激活）

- AudioPlayer 统一抽象：原生桥 playClip（APK）→ HTMLAudio 懒加载（Web）→ 临时设备语音（明确标注）；重听、0.75x/1x 保音高变速、离开页面/切 block 自动停、generation token 防回调串扰。
- 录音对比：原音→录音（Web MediaRecorder / APK 原生桥 startRecord/stopRecord/playRecording 预留）→回放对比→自评三档/跳过；权限拒绝明确提示且可跳过不卡进度；录音 Blob 存 IndexedDB recordings 表。
- ASR：recognize() 协议预留，V1 返回 unavailable 降级自评，绝不伪造分数；原生桥 recognizeSpeech 回调约定见 bridge.ts。
- Roleplay：分支图状态机（NPC 播放可重听/0.75x → 选句答错英文反馈重试 → 选对跟读录音 → 结束总结），状态 JSON 落 progress 表可续玩。

## M1.3 书写与 FSRS 复习闭环（2026-12-29）

### 笔顺数据
- `tools/build-strokes.mjs` 从 Make Me a Hanzi graphics.txt（Arphic Public License，LGPL 的 dictionary.txt 不用）生成合并文件 `content/strokes/hsk1-strokes.json`：246 认读字全覆盖、零缺字，全部 ASCII Unicode 键（u597d），无中文文件名。文件 486KiB（gzip 约 199KiB），平均 1.98KiB/字；Web 为懒加载 chunk（打开书写才下，gzip 约 204KiB），入 IndexedDB characters 层；APK 内压缩后约 +0.2MB，45MB 预算无压力。授权文本 public/ARPHICPL.TXT 随包，credits 已更新为实际子集声明。validate 校验 246 字覆盖与 ASCII 键。
- L1–3 各加 writing block（L1 你好我也 / L2 一二三五六 / L3 人口个有），contentVersion 升 2026-12-29-m1.3。

### 描红判定（宽容，阈值可配置于 src/engine/writing.ts WRITING_TOLERANCE）
- 只查顺序 + 大致方向 + 大致起止位置，不查形状：起点容差 220/1024、终点 260、方向余弦 ≥0.1（约 84° 内）、路径覆盖 ≥55% 点在中心线 200 内；短笔画（点/短提）免方向查。错序检测：所画笔画若明显更像后面某一笔（起止距离和 < 期望笔画的 60%）判错序。
- 全量模拟（246 字 1721 笔）：中心线抖动 ±100 单位（约 10% 框宽）通过率 99.4%，±140 通过 98.5%；提前画下一笔 1475 例全部被拦。连错 2 次自动闪现下一笔提示，答对清除。
- 米字格三模式：Watch 笔顺动画 / Trace 描红（幽灵字形）/ Recall 默写（只给拼音+词义）。完成描红或默写才为含该字的本课新词建 writing 卡。

### FSRS 闭环（src/engine/fsrs.ts + mistakes.ts）
- ts-fsrs 默认参数；学完 vocab block 为本课新词建 meaning/listening/pinyin-tone 三卡（writing 默认不建，仅书写强化开启或实际描红后建，单测证明）。每日新词上限默认 6（设置可调），按“今日已开始的新词”扣减额度；到期优先 + sibling burying 错开同词技能卡；复习页顶部剩余卡数进度条、四类卡面（词义揭晓/听音选义/拼音声调四选一/默写整词）、四档评分带间隔预览、学习步卡片同场回队（最多 2 次）、reviewLog 落库；预计复习量显示今日到期 + 未来 6 天 forecast。
- 错词本：quiz/听力/语法题答错自动入错词本并对对应技能卡标 Again（无卡先建，source=mistake）；答对或复习非 Again 连对计数，连对 2 次移入已攻克；复习 Again 同样计错。错词本页分未攻克/已攻克，可点开词典弹窗、可手动移回。
- 次日到期自动化验证（tests/m13.test.ts 可注入时钟）：第 1 天学 L1（11 词建卡、队列只放 6 词/18 卡、sibling 不相邻）全评 Good → 当日额度耗尽不再放新词 → 第 2 天 18 张学习卡全部到期出现 + 放行下 6 个新词 → 到期卡评 Good 毕业到多日间隔。

### 今日页（src/app/TodayPage.tsx + src/engine/today.ts）
- 顶部：连续天数 streak（复习/进度/录音/描红任一活动日计，今日未学不立刻断）、今日到期复习数、新词进度、错词本未攻克数；“继续上一课”主按钮跳首个未完成课（LessonPlayer 续到首个未完成 block）；每日目标完成度（今日已复习+已开始新词 / 含剩余队列）；未来 7 天到期 forecast。
- 听/说/读/写四维分开展示，口径为真实活动计数：听=听力 block 完成+听力卡复习；说=录音数+角色扮演完成；读=对话/生词/语法/阅读 block 完成+词义/拼音卡复习；写=描红字数+书写卡复习。无数据显 0 + 引导文案，不编造。
