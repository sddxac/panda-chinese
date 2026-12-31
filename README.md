# PandaChinese — Learn Chinese for Adults

Adult counterpart to Little Panda Chinese (小熊猫学中文). Goal: gradual
real Chinese communication, not literacy only. V1 = Stage 0 pronunciation
+ HSK 1 (30 survival lessons), HSK 3.0 2025 exam syllabus level 1
(300 words, 246 recognition characters). Simplified Chinese + English UI.
Free, no ads, no account, offline-first. One frontend (phone portrait,
PWA/responsive) delivering Web + Android APK (`com.pandachinese.app`).

Repository: https://github.com/sddxac/panda-chinese

Status: **v0.3.0** (2026-12-31; v0.2.2 in Play closed testing): Stage 0 +
all 30 HSK 1 lessons (300 words), tap-to-define, recording comparison,
roleplay, stroke tracing, FSRS review loop, backup export/import, and
3 full mock-exam papers (listening 20 + reading 20, 200 points, 120 to
pass; see `docs/mock-exam-notes.md`). v0.3.0 adds 18 bonus life
dialogues (92 lines + full-conversation reads), a tone/initials drill
(77 minimal pairs, dual voice), a female/male dictionary word-voice
setting (300 words each), and the new panda icon — 1,554 audio clips
total, all offline. Direct APK + Play AAB channels. Design docs in
`docs/`; real-device checklist in `docs/real-device-checklist.md`.

## Commands

```
npm run validate       # content validation, partial mode (M1)
npm run validate:full  # full mode: 30-lesson union must equal 300 words (M2)
npm test               # vitest: engine, FSRS, backup, validator, IndexedDB
npm run test:e2e       # Playwright mobile smoke (390x844): L1 -> tap-define
                       # favourite -> review rating -> reload persistence.
                       # First run: PLAYWRIGHT_BROWSERS_PATH=.playwright-browsers \
                       #   npx playwright install chromium
                       # Screenshots: SCREENSHOT_DIR=<dir> npm run test:e2e
npm run build:web      # tsc + vite build -> dist/ (deployable PWA)
npm run build:apk      # direct channel: signed sideload APK (targetSdk 34)
npm run build:play     # play channel: signed .aab for Google Play (targetSdk 36)
npm run dev            # local dev server
npm run audio:dry-run  # TTS plan/estimate, no key, no API call
npm run audio:generate # Azure S0 TTS via Secure Vault connector (uksouth);
                       # key never in code/env/logs. See tools/gen-audio.py
node tools/build-dict.mjs [wordsJson] [charsJson]  # regenerate dictionary
node tools/build-strokes.mjs                       # regenerate stroke data
```

## Channels: direct vs play

`build:apk` (direct) keeps the dual-source in-app update check;
`build:play` produces `release/panda-chinese-v<version>-play.aab`
(targetSdk 36, no in-app self-update, no REQUEST_INSTALL_PACKAGES in
either channel) signed with the same keystore as the Play upload key.
Channel is injected via `VITE_PANDA_CHANNEL` + generated
`BuildConfig.CHANNEL`. Play builds need the project-local `toolchain/`
(android-36 platform, build-tools 36, bundletool; gitignored).
Privacy policy: `public/privacy.html` (deployed at `<web>/privacy.html`,
linked in-app from Me; contact email TODO before submission).

## APK build & signing

`npm run build:apk` (tools/build-apk.sh) is one command: frontend
build → `dist/` staged as `assets/www` → aapt2/javac/d8 → zipalign →
apksigner → `release/panda-chinese-v<version>.apk` plus a copy at
`~/workspace/your_files/panda-chinese.apk`. Real audio swap-in is the
same command: `gen-audio.py` writes `public/audio/*.mp3`, vite copies
it into `dist/`, so `npm run audio:generate && npm run build:apk`
bundles the real clips. Version single source: `version.json`
(package.json must match; AndroidManifest is substituted at build).

Signing keystore: `keystore/panda-chinese.keystore` (alias
`pandachinese`), password from `$PANDA_KEYSTORE_PASS` or
`keystore/keystore-password.txt`. The whole `keystore/` directory is
gitignored — back up both files; losing them means future APKs cannot
update over installed ones. Toolchain: JDK 17 + Android SDK build-tools
34 from `../kids-tv-learning/toolchain` (override with
`PANDA_TOOLCHAIN`).

## Data & licences

HSK 3.0 word data: hsk3-vocabulary by Yujay (hanzidrill.com/open-data),
CC BY 4.0. Word list from the HSK 3.0 exam syllabus (2025), Center for
Language Education and Cooperation. Stroke graphics: Make Me a Hanzi
(Arphic Public License). Pronunciation audio: synthetic voices
(Microsoft Azure AI Speech, paid tier). Full credits in
`content/credits.json` and the in-app Licenses page. HSK is a
trademark of its owner; this app is not affiliated with CLEC or
Chinese Testing International.
