import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { bonusDialogues, dictEntries, toneDrillItems, wordAudioId } from '../src/data/content';
import { validateBackup, type Backup } from '../src/data/backup';
import { DEFAULT_SETTINGS } from '../src/data/types';
import { loadBundle, validateContent } from '../tools/validate-content';

describe('v0.3.0 bonus content', () => {
  it('18 dialogues / 92 lines, 77 drill items, validator clean', () => {
    expect(bonusDialogues).toHaveLength(18);
    expect(bonusDialogues.reduce((n, d) => n + d.lines.length, 0)).toBe(92);
    expect(toneDrillItems).toHaveLength(77);
    expect(validateContent(loadBundle(), { partial: false })).toEqual([]);
  });

  it('every bonus/drill/male clip file is bundled in public/audio', () => {
    const files = new Set(readdirSync(join(process.cwd(), 'public/audio')));
    const ids: string[] = [];
    for (const d of bonusDialogues) {
      ids.push(d.fullAudioId, ...d.lines.map((l: any) => l.audioId));
    }
    for (const it of toneDrillItems) ids.push(it.audioFemale, it.audioMale);
    for (const e of dictEntries) ids.push(wordAudioId(e, 'male')!);
    expect(new Set(ids).size).toBe(18 + 92 + 154 + 300);
    for (const id of ids) expect(files.has(`${id}.mp3`), id).toBe(true);
    expect(existsSync(join(process.cwd(), 'public/icons/icon-512.png'))).toBe(true);
  });

  it('切 in the jie4/qie4/xie4 set is qiè "close; intimate", not qiē "to cut"', () => {
    const qie = toneDrillItems.find((it: any) => it.hanzi === '切');
    expect(qie.set).toBe('jie4-qie4-xie4');
    expect(qie.pinyin).toBe('qiè');
    expect(qie.en).toContain('亲切');
    expect(qie.en).not.toContain('to cut');
  });

  it('male voice covers all 300 words; female stays the default', () => {
    expect(DEFAULT_SETTINGS.wordVoice).toBe('female');
    for (const e of dictEntries) {
      expect(wordAudioId(e, 'female')).toBe(e.audioId);
      expect(wordAudioId(e, 'male')).toBe(`${e.audioId}-male`);
    }
  });

  it('backup accepts wordVoice and old backups without it', () => {
    const base: Backup = {
      backupVersion: 1,
      exportedAt: new Date().toISOString(),
      cards: [], reviewLog: [], progress: [], mistakes: [],
      settings: [{ key: 'app', value: { ...DEFAULT_SETTINGS, wordVoice: 'male' } }],
      meta: [],
    } as Backup;
    expect(() => validateBackup(base)).not.toThrow();
    const old = structuredClone(base) as any;
    delete old.settings[0].value.wordVoice;
    expect(() => validateBackup(old)).not.toThrow();
    const bad = structuredClone(base) as any;
    bad.settings[0].value.wordVoice = 'robot';
    expect(() => validateBackup(bad)).toThrow(/wordVoice/);
  });
});
