import { useEffect, useRef, useState } from 'preact/hooks';
import credits from '../../content/credits.json';
import { bonusDialogues, course, ensureSeeded } from '../data/content';
import {
  getAllProgress, getSettings, saveSettings, searchDictionary,
} from '../data/repositories';
import type { DictEntry, Settings } from '../data/types';
import { LessonPlayer } from '../engine/LessonPlayer';
import { ReviewPage } from '../engine/ReviewPage';
import { TodayPage } from './TodayPage';
import { DataCard } from './DataCard';
import { MockExamPage } from './MockExamPage';
import { BonusDialoguesPage, ToneDrillPage } from './BonusPages';
import { examInProgress, requestExamExit, subscribeExamGuard } from '../engine/mock-exam';
import { DictPopup } from '../engine/DictPopup';
import { SettingsController } from './settings-controller';
import { getBridge, openExternal, type BridgeCallbacks } from '../platform/bridge';

// Bottom nav: icon + English first (zero-basis friendly, no big hanzi).
// Inline SVG, stroke=currentColor so the active tab colours icon+label.
const iconProps = {
  width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none',
  stroke: 'currentColor', 'stroke-width': 1.8,
  'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true,
} as const;
const TABS = [
  { route: 'today', en: 'Today', icon: (
    <svg {...iconProps}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>) },
  { route: 'courses', en: 'Courses', icon: (
    <svg {...iconProps}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a2 2 0 0 0-2-2H6.5A2.5 2.5 0 0 0 4 4.5z" /><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" /></svg>) },
  { route: 'dictionary', en: 'Dictionary', icon: (
    <svg {...iconProps}><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>) },
  { route: 'review', en: 'Review', icon: (
    <svg {...iconProps}><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></svg>) },
  { route: 'me', en: 'Me', icon: (
    <svg {...iconProps}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" /></svg>) },
] as const;

function routeFromHash(): string {
  return location.hash.replace('#/', '') || 'today';
}

export function App() {
  const [route, setRoute] = useState(routeFromHash());
  const settingsCtl = useRef<SettingsController>();
  if (!settingsCtl.current) {
    settingsCtl.current = new SettingsController(getSettings, saveSettings);
  }
  const [settingsState, setSettingsState] = useState(settingsCtl.current.state);
  const settings = settingsState.settings;
  const [popupWord, setPopupWord] = useState<string | null>(null);
  const [progressMap, setProgressMap] = useState<Record<string, any>>({});
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<DictEntry[]>([]);
  const [examActive, setExamActive] = useState(examInProgress());
  const [progressError, setProgressError] = useState(false);
  const [searchError, setSearchError] = useState(false);

  const refreshSeq = useRef(0);
  const refresh = () => {
    const seq = ++refreshSeq.current;
    getAllProgress().then((rows) => {
      if (seq !== refreshSeq.current) return; // stale completion
      const m: Record<string, any> = {};
      for (const r of rows as any[]) m[r.lessonId] = r;
      setProgressError(false);
      setProgressMap(m);
    }).catch(() => { if (seq === refreshSeq.current) setProgressError(true); });
  };

  useEffect(() => subscribeExamGuard(setExamActive), []);
  useEffect(() => settingsCtl.current!.subscribe(setSettingsState), []);

  useEffect(() => {
    const onHash = () => {
      // Exam in progress (web): browser back / back-gesture changes
      // the URL directly, bypassing the hardware-back guard and tab
      // bar. Pull the URL back to the exam and open the quit
      // confirmation instead of unmounting the paper. Setting the
      // hash re-fires hashchange with route 'mock', which falls
      // through to normal handling — no loop. Choosing Quit clears
      // the guard first (phase leaves 'exam'), so leaving then works.
      if (examInProgress() && routeFromHash() !== 'mock') {
        location.hash = '#/mock';
        requestExamExit();
        return;
      }
      setRoute(routeFromHash()); refresh();
    };
    addEventListener('hashchange', onHash);
    ensureSeeded().then(refresh).catch(() => setProgressError(true));
    void settingsCtl.current!.load();
    return () => removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!query.trim()) { setResults([]); return; }
    let alive = true;
    const t = setTimeout(() => {
      searchDictionary(query)
        .then((r) => { if (alive) { setSearchError(false); setResults(r); } })
        .catch(() => { if (alive) setSearchError(true); });
    }, 150);
    // Cleanup also invalidates an in-flight search: clearing the
    // timer alone let a slow older query overwrite newer results.
    return () => { alive = false; clearTimeout(t); };
  }, [query]);

  // Serialised saves + rollback to last committed + no editing
  // before a successful load (review6 #1, settings-controller.ts).
  const update = (patch: Partial<Settings>) => { settingsCtl.current!.update(patch); };

  const lessonMatch = route.match(/^lesson\/(.+)$/);
  const bonusMatch = route.match(/^bonus(?:\/(.+))?$/);
  const tab = lessonMatch || bonusMatch || route === 'mock' || route === 'drill' ? 'courses' : route;

  // Android hardware back button (native shell calls window.__back):
  // lesson -> course list, credits -> Me, other tabs -> Today, Today -> exit.
  useEffect(() => {
    (globalThis as BridgeCallbacks).__back = () => {
      // Exam in progress: back opens the quit confirmation, never
      // silently discards the paper (review Major 1).
      if (route === 'mock' && requestExamExit()) return true;
      if (bonusMatch?.[1]) location.hash = '#/bonus';
      else if (lessonMatch || bonusMatch || route === 'mock' || route === 'drill') location.hash = '#/courses';
      else if (route === 'credits' || route === 'privacy') location.hash = '#/me';
      else if (route !== 'today') location.hash = '#/today';
      else getBridge()?.exitApp?.();
      return true;
    };
  }, [route]);

  return (
    <div class="shell">
      <header>
        <h1><img class="brand-icon" src="icons/icon-192.png" alt="" width={34} height={34} /> PandaDuo</h1>
        <div class="sub">Learn Chinese for Adults · HSK 3.0 (2025 syllabus)</div>
      </header>
      <main>
        {progressError && (
          <div class="card"><p class="feedback bad" role="alert">
            Could not load your saved progress — storage may be unavailable, so lesson status may be missing.{' '}
            <button class="chip-btn" onClick={refresh}>Retry</button></p></div>
        )}
        {lessonMatch ? (
          <LessonPlayer lessonId={lessonMatch[1]} settings={settings}
            onWord={setPopupWord} onExit={() => { location.hash = '#/courses'; }} />
        ) : route === 'mock' ? (
          <MockExamPage />
        ) : bonusMatch ? (
          <BonusDialoguesPage dialogueId={bonusMatch[1]} />
        ) : route === 'drill' ? (
          <ToneDrillPage />
        ) : route === 'today' ? (
          <TodayPage />
        ) : route === 'courses' ? (
          <>
          {course.stages.map((s: any) => (
            <div class="card" key={s.stage}>
              <h2>{s.titleEn}</h2>
              {s.lessons.map((l: any) => {
                const p = progressMap[l.lessonId];
                return l.file ? (
                  <a class="lesson-row" key={l.lessonId} href={`#/lesson/${l.lessonId}`}>
                    <span class="lesson-main">
                      <span class="lesson-title">{l.titleEn}</span>
                      {l.titleZh && <span class="lesson-zh muted small">{l.titleZh}</span>}
                    </span>
                    <span class="lesson-status">
                      {p?.status === 'completed' ? '✓ done' : p ? '▶ in progress' : ''}
                    </span>
                  </a>
                ) : (
                  <div class="lesson-row planned" key={l.lessonId}>
                    <span class="lesson-main">
                      <span class="lesson-title">{l.titleEn}</span>
                      {l.titleZh && <span class="lesson-zh muted small">{l.titleZh}</span>}
                    </span>
                    <span class="lesson-status muted">coming soon</span>
                  </div>
                );
              })}
            </div>
          ))}
          <div class="card">
            <h2>HSK 1 Mock Exam · 模拟考</h2>
            <p class="muted small">Three full practice papers: listening 20 + reading 20,
              scored out of 200, 120 to pass. Best attempted after the 30 lessons.</p>
            <p><a class="primary-link" href="#/mock">Open mock exams →</a></p>
          </div>
          <div class="card">
            <h2>Bonus Dialogues · 生活对话</h2>
            <p class="muted small">{bonusDialogues.length} everyday scenes — ordering food, paying by
              QR code, taxis, hotels, bargaining and more, the way people
              actually talk.</p>
            <p><a class="primary-link" href="#/bonus">Open bonus dialogues →</a></p>
          </div>
          <div class="card">
            <h2>Tone Drill · 声调练习</h2>
            <p class="muted small">Four tones and the tricky initials j/q/x,
              zh/ch/sh, z/c/s — minimal pairs in female and male voices.</p>
            <p><a class="primary-link" href="#/drill">Open tone drill →</a></p>
          </div>
          </>
        ) : route === 'dictionary' ? (
          <div class="card">
            <h2>Dictionary · 词典</h2>
            <p class="muted small">Search 300 HSK 1 words by characters, pinyin (no tones needed) or English.</p>
            <input class="search" type="search" placeholder="你好 / nihao / hello"
              value={query} onInput={(e) => setQuery((e.target as HTMLInputElement).value)} />
            {results.map((e) => (
              <button class="vocab-row" key={e.dictId} onClick={() => setPopupWord(e.dictId)}>
                <span class="vocab-hanzi">{e.hanzi}</span>
                <span class="vocab-py">{e.pinyin}</span>
                <span class="vocab-en">{e.senses[0]}</span>
              </button>
            ))}
            {searchError && <p class="feedback bad" role="alert">Dictionary search failed — storage may be unavailable. Try again.</p>}
            {!searchError && query.trim() && results.length === 0 && <p class="muted">No matches in the HSK 1 list.</p>}
          </div>
        ) : route === 'review' ? (
          <ReviewPage onWord={setPopupWord} />
        ) : route === 'privacy' ? (
          <div class="card">
            <h2>Privacy Policy</h2>
            {/* Same static page Play listing links to (public/privacy.html,
                deployed at <web-base>/privacy.html). Iframe keeps the APK
                WebView on the local origin with working back navigation. */}
            <iframe src="privacy.html" title="Privacy Policy"
              style={{ width: '100%', height: '70dvh', border: '0' }} />
          </div>
        ) : route === 'credits' ? (
          <div class="card">
            <h2>Licenses &amp; Credits</h2>
            {(credits as any).items.map((c: any) => (
              <div class="credit" key={c.name}>
                <div><strong>{c.name}</strong> <span class="lic">{c.license}</span></div>
                <div>{c.credit}</div>
                {c.url && (
                  <button class="credit-link" onClick={() => openExternal(c.url)}>{c.url}</button>
                )}
                {c.note && <div class="muted">{c.note}</div>}
              </div>
            ))}
          </div>
        ) : (
          <>
            <div class="card">
              <h2>Settings</h2>
              {settingsState.loadError && (
                <p class="feedback bad" role="alert">{settingsState.loadError}{' '}
                  <button class="chip-btn" onClick={() => void settingsCtl.current!.load()}>Retry</button>
                </p>
              )}
              {settingsState.saveError && <p class="feedback bad" role="alert">{settingsState.saveError}</p>}
              <label class="row"><span>New words per day (5–6 recommended)</span>
                <input disabled={!settingsState.loaded} type="number" min={1} max={20} value={settings.dailyNewWords}
                  onChange={(e) => update({ dailyNewWords: Number((e.target as HTMLInputElement).value) || 6 })} />
              </label>
              <label class="row"><span>Writing reinforcement (adds writing cards)</span>
                <input disabled={!settingsState.loaded} type="checkbox" checked={settings.writingReinforcement}
                  onChange={(e) => update({ writingReinforcement: (e.target as HTMLInputElement).checked })} />
              </label>
              <label class="row"><span>Gentle vibration (writing done / review cleared)</span>
                <input disabled={!settingsState.loaded} type="checkbox" checked={settings.haptics}
                  onChange={(e) => update({ haptics: (e.target as HTMLInputElement).checked })} />
              </label>
              <label class="row"><span>Dictionary word voice</span>
                <select disabled={!settingsState.loaded} value={settings.wordVoice}
                  onChange={(e) => update({ wordVoice: (e.target as HTMLSelectElement).value as Settings['wordVoice'] })}>
                  <option value="female">Female ♀</option>
                  <option value="male">Male ♂</option>
                </select>
              </label>
              <label class="row"><span>Pinyin display</span>
                <select disabled={!settingsState.loaded} value={settings.pinyinMode}
                  onChange={(e) => update({ pinyinMode: (e.target as HTMLSelectElement).value as Settings['pinyinMode'] })}>
                  <option value="always">Always</option>
                  <option value="tap">Tap to show</option>
                  <option value="hidden">Hidden</option>
                </select>
              </label>
            </div>
            <DataCard
              onImportStart={() => settingsCtl.current!.suspendForReplace()}
              onImportFailed={() => { void settingsCtl.current!.loadAfterReplace(); }}
              onImported={() => { refresh(); void settingsCtl.current!.loadAfterReplace(); }} />
            <div class="card"><h2>Licenses &amp; Credits</h2>
              <p><a href="#/credits">View licenses and data sources</a></p>
              <p><a href="#/privacy">Privacy Policy</a></p></div>
          </>
        )}
      </main>
      <nav class="tabs" aria-hidden={examActive || undefined}>
        {TABS.map((t) => (
          <a key={t.route} href={`#/${t.route}`} aria-label={t.en}
            aria-disabled={examActive || undefined}
            tabIndex={examActive ? -1 : undefined}
            onClick={examActive ? (e) => e.preventDefault() : undefined}
            class={`${tab === t.route || ((route === 'credits' || route === 'privacy') && t.route === 'me') ? 'active' : ''}${examActive ? ' disabled' : ''}`}>
            <span class="tab-icon">{t.icon}</span>
            <span class="tab-label">{t.en}</span>
          </a>
        ))}
      </nav>
      {popupWord && <DictPopup dictId={popupWord} wordVoice={settings.wordVoice}
        onClose={() => { setPopupWord(null); refresh(); }} />}
    </div>
  );
}

