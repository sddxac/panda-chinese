import { describe, expect, it } from 'vitest';
import { normalizeChannel, updateCheckAllowed } from '../src/platform/channel';

describe('distribution channel', () => {
  it('normalizes unknown/absent values to web', () => {
    expect(normalizeChannel(undefined)).toBe('web');
    expect(normalizeChannel('')).toBe('web');
    expect(normalizeChannel('PLAY')).toBe('web');
    expect(normalizeChannel('play')).toBe('play');
    expect(normalizeChannel('direct')).toBe('direct');
  });

  it('only direct channel may check for updates in-app', () => {
    expect(updateCheckAllowed('direct')).toBe(true);
    expect(updateCheckAllowed('play')).toBe(false);
    expect(updateCheckAllowed('web')).toBe(false);
  });
});
