# M0-3 M1 实施清单

目标：最快跑通“阶段 0 + HSK 1 第 1–3 课”的可交互原型，真机（Android APK + Web）双端可体验完整学习闭环：学课 → 点词查义 → 跟读录音 → 角色扮演 → 描红 → 小测 → 次日 FSRS 复习 → 备份导出。M1 不做第 4–30 课内容，不做 ASR 识别实现（只留接口+降级），不做账号/付费/繁体。

规模标记：S 小 / M 中 / L 大。顺序即依赖顺序，每步有验收标准，不过不进下一步。

## M1.0 地基（先证明管线，再写功能）

- [x] S 建项目骨架：Vite+TS+Preact、hash 路由、手机竖屏布局壳（今日/课程/复习/我的 四页签）、PWA manifest+Service Worker 壳缓存。
- [x] S 内容管线：`schema/` 三份 Schema 落地，`tools/validate-content.ts` 能校验一份手写样例课并对故意写错的 token 拼接报错。
- [x] M 数据来源核实：确认 2025 大纲 HSK 1 的 300 词表可用转录与授权；生成 `hsk1-dict.json`（300 词）与 `characters.json`（246 字）初版，credits.json 同步。核实结论写回架构文档。
- [x] S IndexedDB 层：db.ts 建表+迁移框架，repositories 读写，meta/settings 单例；用假数据验证刷新不丢、升级不丢。
- [x] S 授权页：credits.json 驱动渲染，含 CC BY-SA/Arphic/MIT/词表来源/TTS 授权占位。
- 验收：Web 本地跑起空壳四页签；validate 对样例课全过；词典 300 词可查。

M1.0 同步记录（2026-12-29）：项目定名 PandaChinese，目录 ~/workspace/panda-chinese/，包名 com.pandachinese.app（M1.4 建壳），IndexedDB 名 panda-chinese。词表采用 itsyujay/hsk3-vocabulary（CC BY 4.0，2025 大纲口径，实测 300 词/246 字），详见 01 文档。validate 局部模式对样例课全过、全量模式按预期报并集不足；单测 19 个全过；build:web 成功，dist 44K。待用户确认后进入 M1.1 写阶段 0 与第 1–3 课。

## M1.1 课程引擎与点词查义（核心体验）

- [x] M 课程目录与加载：course.json 清单、按课懒加载 JSON 入 IndexedDB、contentVersion 检查。
- [x] L LessonPlayer：按 block.type 分发渲染 dialogue/vocab/grammar/listening/quiz 五类（speaking/roleplay/writing 在 M1.2–1.3），block 进度落 progress 表，中途退出可续学。
- [x] M TokenText 组件：拼音/汉字双行对齐、声调颜色、拼音显示三模式（常显/点显/隐藏）、点词弹窗（词义/拼音/构成字/例句/收藏建卡）。
- [x] M 词典搜索页：汉字/无调拼音/英文三路搜索，结果点开同弹窗。
- [x] M 阶段 0 内容：发音单元（声母韵母总览、四声与声调对立对、拼音拼读、听音辨调练习），用同一引擎 block 表达，不写专用页面。
- [x] M 第 1–3 课内容（原创对话+讲解）：L1 你好/自我介绍，L2 数字/年龄/电话，L3 家人/“的”/有。每课含对话、生词、语法、听力、小测，token 预分词完整。
- 验收：从目录进 L1 全程点词可查、收藏后复习页出现新卡；阶段 0 可完整走完；validate 全过（含不超纲检查）。

M1.1 同步记录（2026-12-29）：课程引擎落地（course.json 目录含 30 课结构、按课懒加载入 IndexedDB、contentVersion 检查）；LessonPlayer 渲染 dialogue/vocab/grammar/listening/quiz，speaking/roleplay 为占位预览（M1.2 激活），block 进度落 progress 表可续学；TokenText 双行对齐/声调颜色/拼音三模式/点词底部弹窗收藏建卡（writing 不自动建）；词典搜索页（汉字/无调拼音/英文），词典首次启动入 IndexedDB。阶段 0 四单元（四声与买/卖、四声对立对、j/q/x 与 zh/ch/sh 与 z/c/s 英文类比、韵母拼读、最小对立对听辨），newWordIds 为空、validate 对 stage0 豁免不超纲（发音预览词正式引入在对应 HSK 课）。第 1–3 课原创成人场景（新同事咖啡馆自我介绍、交换电话/微信、家人闲聊；咖啡/微信为 bonus 词不在 300 表内、带拼音释义不进生词），每课 dialogue+vocab+grammar+listening+speaking 占位+roleplay 数据+quiz。30 课排课草案 content/course-plan.json 全覆盖 300 词，validate 校验排课并集与已著课一致，introducedIn 全量回填。音频无文件：播放按钮用设备 speechSynthesis 临时兜底并明确标注，manifest 预留 provider/voice/text/spokenPinyin，M1.2 用官方付费 TTS（Azure Neural 方向，生成前核授权允许打包分发）。验证：validate 局部全过（7 课/300 词/246 字）、单测 26/26、build:web 成功 dist 292K（主包 gzip 约 44K，课时分包懒加载）；无头浏览器不可用，preview 冒烟首页与课时分包 200，点词/收藏/续学由单测覆盖。

## M1.2 音频、录音与角色扮演

- [x] M 音频管线脚本：tools/gen-audio.py（hash 缓存/增量/断点续跑、双人声、--dry-run 无密钥估算、ffmpeg -16 LUFS/40kbps 后处理）；375 audioId 构成与 30 课外推写回 01 文档。实际生成待用户 Azure S0 密钥入保险库后一键运行（见同步记录）。
- [x] M 播放抽象：Web 用 Audio 元素懒加载；APK 走原生 playClip 桥；generation 防串话、语速调节、播放中离开页面自动停。
- [x] M 录音对比：speaking block 跟读——原音播放、录音（Web MediaRecorder / APK 原生桥）、回放对比、自评三档；权限被拒时明确提示且可跳过，不卡流程。
- [x] S ASR 接口与降级：asr.ts 定义 recognize() 协议，V1 全部返回 unavailable 并降级自评 UI；桥接 recognizeSpeech 原生侧先返回 unavailable。
- [x] M Roleplay 引擎：分支图状态机、选回应+反馈、答错重试、选后跟读录音、结束小结；L1–3 各一个角色扮演场景。
- 验收：断网（Web 已缓存/APK）下对话音频、录音对比、角色扮演全可用；录音权限拒绝路径可走通。（临时语音阶段已跑通交互；正式音频与真机验证待密钥生成后/M1.4。）

M1.2 同步记录（2026-12-29）：管线+录音+角色扮演激活完成，未生成正式音频（等 Azure S0 密钥）、未打包 APK。Azure 授权核查结论：Product Terms 付费档条款允许预置神经语音输出含商业用途，S0 可打包分发、F0 不行，须披露合成语音（credits 已写），详见 01 文档。375 audioId = 300 词典词 + 阶段0 22 + L1–3 句 53；dry-run 去重 368 次合成约 967 字符；30 课外推约 852 条/25 分钟/8.2MB，APK≤45MB 充足、词典音频全量打包。双人声 Xiaoxiao（A/词典）+Yunxi（B），可配置。播放器重听/0.75x 保音高/离页停/generation 防串扰；录音对比全流程（权限拒绝可跳过）；ASR unavailable 降级自评；roleplay 状态机可续玩落 progress。验证：validate 局部全过、单测 33/33（新增播放/roleplay/录音降级/ASR/dry-run 7 个）+ gen-audio.py Python 单测 4 个、build:web 成功。密钥到位后：AZURE_SPEECH_KEY/REGION 注入环境 → npm run audio:generate → 抽听变调/yāo → manifest 回填实测复核包体。

## M1.3 书写与 FSRS 复习闭环

- [x] M Writing block：米字格、笔顺动画、描红模式、凭记忆写模式、逐笔顺序判定（容错：笔画数与方向为主，不苛求形状）；仅书写字默认开启。
- [x] M FSRS 接入：ts-fsrs 封装、学完建卡（meaning/listening/pinyin-tone；writing 卡默认不入队，仅开启书写强化或练过描红时建）、到期队列、每日新词上限与预计复习量显示。
- [x] M 复习页：四类卡各自题型渲染、四档评级、答错写错词本、reviewLog 落库；错词本页（未攻克/已攻克、连对两次移出）。
- [x] S 今日页：连续天数、今日目标（新课/复习量）、四技能进度（听/说/读/写分开）。
- 验收：学完 L1 后次日（改系统时间模拟）复习队列正确出现到期卡；评级后 due 按 FSRS 推进；错词本攻克逻辑正确。

M1.3 同步记录（2026-12-29）：笔顺合并文件 content/strokes/hsk1-strokes.json 生成（246/246 全覆盖、ASCII 键 u597d、486KiB/gzip 199KiB、懒加载入 IndexedDB characters 层，Arphic 授权文本随包）；L1–3 加 writing block，contentVersion 2026-12-29-m1.3。米字格 Watch/Trace/Recall 三模式，宽容判定（起 220/终 260/方向余弦 0.1/路径覆盖 55%@200，错序检测，连错 2 次闪现提示；全量模拟抖动 ±100 通过 99.4%、提前画下一笔全拦）。FSRS 闭环：学完 vocab 建三卡、writing 仅强化开启或描红后建（单测证明）、每日新词 6 上限按已开始扣减、sibling burying、复习页进度条+四卡面+四档评分间隔预览+学习步同场回队、7 天 forecast；错词本答错自动 Again、连对 2 次已攻克、可手动移回。今日页 streak/到期数/继续上一课/每日目标/听·说·读·写四维真实计数。验证：validate 局部全过（含笔顺覆盖检查）、单测 49/49（新增 m13 16 个：判定/提示/FSRS 调度/次日到期/每日上限/建卡规则/错词本/今日统计）、build:web 成功 dist 844K（主包 gzip 61K，笔顺懒加载 chunk gzip 204K）。真机描红手感待 M1.4。未打包 APK、未发布、未生成音频（等 Azure S0 密钥）。

## M1.4 双端打包与真机验证

- [x] M Android 壳：复用小熊猫 MainActivity 精简（砍 PdfBox/ML Kit/绘本导入），新包名 `com.pandachinese.app`、新 keystore（密码环境变量）、竖屏、桥接清单全实现（ASR 返回 unavailable）。
- [x] S 构建脚本：build:web / build:apk / validate / test 四命令，版本号单一来源，APK 包体实测记录。
- [x] S 备份：导出/导入 JSON（Web 下载/选择文件，APK 桥接文件选择/分享），导入前校验+摘要确认。
- [x] M 自动化测试：引擎/FSRS/校验逻辑 Vitest 全过；关键流程冒烟（进课、点词、收藏、复习评级）。
- [x] M 真机清单（用户手机 + Web）：docs/real-device-checklist.md 逐项可勾选（安装、离线首课、点词收藏、音频/重听/0.75x、录音权限、角色扮演、描红、复习、错词本、备份、检查更新、授权页、Web 同流程）。真机实测待用户执行，问题攒批修。
- 验收：APK 已构建签名可安装（真机学完 L1+一次复习待用户实测确认）；Web 版冒烟通过；包体与音频实测数据见同步记录。

## M1 明确不做

第 4–30 课内容、ASR 真识别、声调评分、AI 对话、繁体、账号同步、付费、OCR 查词、导入文本。以上分别归 M2/V2/V3，M1 只留接口与数据位。

## M1 完成后的决策点

真机体验后由用户拍板：① 课时节奏与题量是否合适；② 音频音质/包体是否接受；③ 是否进入 M2 批量生成剩余 27 课。M2 内容生产走同一管线：模板化生成对话/例句草稿 → token 化与词表校验 → 音频批量生成 → 人工抽查，不改引擎。

M1.4 同步记录（2026-12-29）：Android 壳落地 android/（包名 com.pandachinese.app、竖屏、minSdk 24/targetSdk 34、WebView 只加载本地 assets/www 经虚拟域名 pandachinese.local 拦截、远程请求一律拒绝、无远程 JS；桥接 getCapabilities/playClip/stopAudio/原生录音/recognizeSpeech 返回 unavailable/备份分享与文件选择/openUrl 域名白名单/exitApp/返回键/检查更新双源预留接口——仓库未建返回 not-configured 不编造链接；无 PdfBox/ML Kit/绘本导入；桥接不接受任意路径/URL，playClip 仅 audio/<ascii>.mp3）。新 keystore：keystore/panda-chinese.keystore（别名 pandachinese，keystore/ 全目录 gitignore，密码经 PANDA_KEYSTORE_PASS 环境变量或 keystore/keystore-password.txt 注入，绝不进仓库/日志；用户须自行备份两者）。备份导出/导入：src/data/backup.ts + 我的页数据卡，导出 cards/reviewLog/progress/mistakes/settings/meta（不含词典课程与录音 blob），导入先 schema 校验+摘要确认再单事务替换，contentVersion 等内容种子 meta 不被旧备份覆盖；Web 下载/文件选择，APK 分享面板/文档选择器。版本单一来源 version.json（0.1.0/versionCode 1，package.json 须一致、Manifest 构建时替换、我的页显示）。构建一条命令 npm run build:apk（tools/build-apk.sh：前端构建→assets 同步→aapt2/javac/d8→zipalign→apksigner→release/ + ~/workspace/your_files/panda-chinese.apk）；真实音频换入即重跑同一命令（gen-audio 写 public/audio，vite 自动带入 dist）。实测（真实音频已生成并打入）：375 条音频共 3.7MB/12.5 分钟，APK 4,328,520 字节（约 4.2MB），apksigner verify v2/v3 通过，包名/versionCode/versionName 经 aapt2 dump 确认；Web dist 4,755,447 字节（PWA 离线，APK 内不注册 SW 防旧壳缓存）。验证：validate 局部全过、单测 54/54（新增 m14 备份往返/坏文件拒绝/meta 保护 5 个）、vite preview 冒烟首页/音频 manifest/mp3/sw 均 200。真机清单 docs/real-device-checklist.md 待用户上机逐项实测。未发布、未建仓库、未推送。

## 后续计划：Google Play 上架（用户 2026-12-29 补充，只上 PandaChinese）

M1.4 直装 APK 先供真机测试；后续发布构建预留 `play` 渠道：
- [x] Target API 对齐 Google Play 最新要求（API 36；当前直装包 targetSdk 34，play 渠道升级并回归测试）。
- [x] play 渠道构建时剥离应用内自更新代码与 `REQUEST_INSTALL_PACKAGES` 权限（直装渠道保留双源自更新；play 渠道更新走 Play 商店）。
- [x] 支持输出 `.aab`（Android App Bundle）格式。
- [x] 一页极简静态英文 Privacy Policy 挂在 Web 版里（Play 上架必填 URL；内容口径：无账号、无广告、学习数据仅存本机 IndexedDB、录音不出设备、备份由用户自行导出）。

Play 渠道预留同步记录（2026-12-29，用户确认现在做）：双渠道构建落地——`npm run build:apk` = direct 直装 APK（targetSdk 34，保留双源自更新预留接口），`npm run build:play` = play AAB（targetSdk/compileSdk 36）；渠道经 VITE_PANDA_CHANNEL 注入前端（src/platform/channel.ts，我的页 play 显示 "Updates via Google Play" 不显示检查更新）与生成式 BuildConfig.CHANNEL 注入壳（getCapabilities 报 channel/updateCheck，checkUpdate 在 play 返回 play-store 不走网络）。工具链：共享 toolchain 只有 android-34，已从官方 dl.google.com 下载 platform-36_r02 + build-tools_r36、GitHub 下载 bundletool 1.18.3 到项目本地 toolchain/（gitignored，不污染儿童项目）。play 剥离证明：bundletool dump manifest 显示 targetSdk 36、权限仅 INTERNET/ACCESS_NETWORK_STATE/RECORD_AUDIO；direct aapt2 dump permissions 同三项——两渠道均无 REQUEST_INSTALL_PACKAGES（Manifest 注释写明将来直装自更新需要时只加 direct）。AAB：release/panda-chinese-v0.1.0-play.aab 4,134,733 字节，bundletool validate 通过、jarsigner 同一 keystore 签名（upload key）验证通过、375 条音频在包内，已复制 your_files。direct 重打 4,332,685 字节（包名/versionCode 不变，体积微增来自渠道/隐私页代码），apksigner v2+v3 通过。API 36 行为自查：edge-to-edge（target>=35 时壳给 WebView 加系统栏 insets padding，direct 不双垫）、预测返回（API 33+ 注册 OnBackInvokedCallback 走同一 JS __back）、无通知/无原生 .so（16KB 页无影响）、RECORD_AUDIO 运行时权限不变——真机项已补入 real-device-checklist play 节。Privacy Policy：public/privacy.html 极简英文静态页（无账号/无广告/无追踪/数据仅本机/录音不出设备/备份自控/合成语音披露，联系邮箱 TODO 待用户填、未编造），dist/privacy.html preview 冒烟 200，应用内我的页→Privacy Policy 入口（iframe 本地页）；上架时把 Web 版部署后的 privacy.html URL 填入 Play Console。验证：validate 局部 OK、单测 56/56（新增 channel 2 个）。未发布、未上架、未建仓库；AAB 真机安装需经 Play 内部测试轨道（或 bundletool build-apks 本地装）验证。

## M2 前收口（2026-12-29，真机 M1.4 通过后）

- [x] UI 三处：顶部 header padding-top 28px+safe-area-inset-top（全页共享 header，APK 内 env=0 与 play 原生 insets 不双垫）；底部导航改内联 SVG 图标+英文标签（去掉大号中文，56px 热区）；课程列表中文副标题移至英文标题正下方，右侧只留 ✓ done/▶ in progress/coming soon。
- [x] Playwright 手机端 E2E：390×844 触摸模拟，e2e/smoke.spec.ts 跑通进 L1→点词弹窗收藏→复习评分→刷新 IndexedDB 持久化（cards/progress/reviewLog 计数+收藏态），截图 6 张（今日/课程/L1 对话/点词弹窗/复习/我的）。npm run test:e2e，浏览器项目本地 .playwright-browsers；不进默认 npm test，CI 独立 job。
- [x] GitHub 准备：仓库 https://github.com/sddxac/panda-chinese ；.gitignore 覆盖 keystore/密码/.env/缓存/dist/release/toolchain/node_modules/Playwright 产物；全仓密钥形态扫描无残留；.github/workflows/ci.yml push/PR 跑 validate+test，另 E2E 独立 job（Node 24）。
- 重打：direct APK 与 play AAB 均 BUILD_OK、375 条音频在包内。

推送记录（2026-12-29）：全量推送 https://github.com/sddxac/panda-chinese ，472 文件含 375 条音频，main commit 2b29ff5a（空仓先以本地 README 初始化 fddced7c 为 parent）；经 GitHub Git Data API + 保险库 token 通道推送，keystore/密钥/缓存未入仓（远端 tree 核查无 keystore 文件）。CI 首次触发：e2e job 通过，validate-and-test 因 vitest 误收 e2e/smoke.spec.ts 失败，已加 test.exclude 修复并重推。

CI 修复记录：vitest exclude 移至独立 vitest.config.ts（vite.config.ts 的 test 字段过不了 tsc，e2e webServer 构建失败），另移除误入仓的 tools/__pycache__ 并加 gitignore。最终 main 688c0209，471 文件，CI run 52612459135 双 job success。

## Code Review 修复轮（2026-12-29，外部 review main@2b29ff5）

- C1 备份校验加固：validateBackup 全记录校验（必需字段/completedBlockIds、严格 ISO 日期拒绝 not-a-date、数值范围、settings 结构、主键唯一性拒绝静默覆盖）；旧格式 migrateBackup 显式迁移后校验；applyBackup 清空前再完整校验，坏文件绝不破坏现有数据。schema/backup.schema.json 同步收紧。
- C2 privacy.html 联系邮箱填 lilangbaozi@gmail.com（mailto）。
- M1 每日新词额度按 firstReviewedAt（首次真正学习）计，不用 createdAt；旧卡从 reviewLog 推导；已占额度词的剩余技能卡不重复扣额度。
- M2 burySiblings 改剩余卡数最多优先（同级按到期），A/B/C 各3卡输出 ABCABCABC。
- M3 评分原子化：读卡/计算/写卡/写日志（+错词本）同一 IndexedDB 事务；per-card in-flight 锁 + ReviewPage 同步防重入/禁用按钮/显式报错。
- M4 录音生命周期：RecordCompare 卸载 dispose、MainActivity onPause/onStop 停录音/取消待启动权限/释放并 __recStopped 通知前端重置。
- M5 录音按 recordingId（lesson:sentence）隔离原生文件，前端切句失效旧播放。
- M6 原生 __recStarted/__recError 显式回传、onRequestPermissionsResult 处理、永久拒绝 denied-permanent 状态 + 系统设置引导（openAppSettings），不阻塞跳过/自评。
- Minor：audio.ts play() 取消查 generation 防误触发 TTS；openFd try-with-resources。
- M7/M8 PWA：构建生成版本化 precache（tools/precache.mjs + vite 插件，含哈希 JS/CSS，public/sw.js 删除）；音频缓存只写完整 200，206 不入缓存，Range 基于缓存切片响应。
- M2 趣味规范预接入：lesson schema 可选 cultureNote（20-40 词，validate 校验），L1-L3 已补（吃了吗/微信/亲属称谓），对话页底部极简卡片；L1-L3 角色扮演选错反馈改生活化冷幽默；Haptics 极轻 12ms 仅描红完成与复习队列清空两节点，设置可开关（默认开），原生 vibrate 桥 + VIBRATE 权限，Web navigator.vibrate 降级。
- 验证：validate 局部 OK；单测 72/72（新增 review-fixes 16 个）；Playwright E2E 冒烟通过；双渠道重打 BUILD_OK（direct APK 4,336,781 字节，play AAB 4,140,197 字节，375 音频在包内，权限 INTERNET/网络状态/录音/VIBRATE）。本地 commit，未推送，待用户确认后推。

## 二次 Review 精准收口（2026-12-29，2b29ff5 → db95b46 复审）

- 备份：旧格式迁移严格识别，缺失必需数据表直接拒绝（不再补空数组，{"exportedAt":...} 类非备份文件导入失败且不清空 DB，单测断言数据完好）；补嵌套 roleplay 状态（phase/chosen/attempts/recorded/skipped/feedback/completedAt）与词典引用校验（dictId 须存在、cardId=dictId:skill）。
- FSRS：旧卡无 firstReviewedAt 时回填真实最早学习时间（reviewLog 最早条目 > lastReview > createdAt，rateAndLog/rateCardWithMistakes 事务内读日志），升级后首复习不占今日新词额度（单测）；队列严格到期优先、到期内错峰，新卡仅为分离同词相邻时穿插（单测：积压 B/C + 新 A 不再 B C B C A B C；ABCABCABC 回归保留）。
- 录音：权限弹窗触发 onPause 不清待授权请求（awaitingPermission 区分真切后台，onStop 才全清）；原生排队启动加 generation+前台检查，过期/切走放弃开麦；回调按 requestId 分发（单一 dispatcher 注册表）+ 唯一原生所有者，新请求接管显式重置旧请求（单测：B 启动后 A 不再卡 starting、旧回调无作用、路由停止只重置所有者）；stopRecord 只认所有者。
- PWA SW：移除无条件 skipWaiting/clients.claim（等旧客户端关闭再激活删旧缓存，页面可显式 postMessage SKIP_WAITING）；首次音频 Range 请求拉完整 200 入缓存再切片响应，解决在线听过离线不能听（单测覆盖生成逻辑）。
- 验证：validate 局部 OK；单测 83/83（新增 review2-fixes 11 个）；Playwright E2E 通过；双渠道重打 BUILD_OK（direct APK 4,336,781 字节，play AAB 4,141,679 字节）。

## M2 完成记录（2026-12-29，L4–L30 全量 + 音频 + 最终交付）

- 内容三批本地 commit：batch1 `e840ec0`（L4–L12，含 textbook-vs-native 文档）、batch2 `fb82fb9`（L13–L21）、batch3 `8c7e78c`（L22–L30）；30 课 300 词写满、每词恰引入一次，引擎与 L1–L3 课文未动（细节见 docs/m2-batch{1,2,3}-notes.md）。父链含三次/四次 review 修复（main 远端 `7893d488`）。
- 音频 L4–L30 生成：先 dry-run 核对 494 unique / 4,895 计费字符（540 条新条目去重后），经 custom.azure-speech 保险库通道（Azure AI Speech Standard S0 付费档、region uksouth、双人声 Xiaoxiao 女声 697 条 / Yunxi 男声 218 条）合成，hash 缓存增量——既有 375 条全部缓存命中、未重复调用。0 失败。新增 540 条 MP3 共 7,467,420 字节 / 1,453.4 秒（24.2 分钟）；全量 915 条（300 词典词 + Stage 0 22 + L1–L30 课文 593，覆盖 34 课含 Stage 0）共 11,350,935 字节 / 2,201.2 秒（36.7 分钟），manifest 915/915 generated，generation 记录已更新（2026-12-29T22:53:01Z / S0 / uksouth / 双音色 / 授权依据）。
- 粗检（实测）：ffprobe 全量 915 条均为 mp3 / 24kHz / 单声道 / 40kbps；volumedetect 系统抽样 L4–L30 每 9 条取 1 共 60 条，max_volume −3.9…−0.7 dB（无削波）、mean_volume −23.8…−16.8 dB（无近静音）。听感未编造：变调/yāo/双人声与 L4–L30 抽听待用户真机确认。
- 工具修正：gen-audio.py 汇总分组不再误标 "hsk1 lessons 1-3"（按实际课号标 1-30）、总量按实际条目汇总不再 ×10 外推高估（TOTAL 915 条）；仅汇总文字修正，不改合成逻辑/引擎。tests/m12.test.ts 对应期望文案同步更新。
- 全量验证：`npm run validate` OK（34 课 / 300 词 / 246 字）；`npm run validate:full` OK（30 课 newWordIds 并集 = 300、无重复）；`npm test` 94/94（12 文件）；Playwright E2E 1/1 通过（390×844 冒烟：进 L1→点词收藏→复习评分→刷新持久化）。
- 双渠道构建：`npm run build:apk` BUILD_OK direct，APK 12,048,214 字节（约 11.5MB），包内 915 条 mp3（zip 清单实测）；`npm run build:play` BUILD_OK play，AAB 10,760,731 字节（约 10.3MB），包内 915 条 mp3。两包均已复制 your_files（panda-chinese.apk / panda-chinese-v0.1.0-play.aab）。
- 未决：真机抽听 L4–L30（及变调/yāo）；AAB 真机安装仍需 Play 内部轨道或 bundletool build-apks；未发布/未上架。
