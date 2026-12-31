import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Regression guard for the tab-bar-under-nav-bar bug (Realme GT6,
// 3-button navigation): the shell must always listen for system-bar
// insets (not gated on targetSdk) and hand them to the page as CSS
// variables, because env(safe-area-inset-*) is 0 in Android WebView.
const java = readFileSync(
  'android/app/src/main/java/com/pandachinese/app/MainActivity.java', 'utf8');
const css = readFileSync('src/styles/app.css', 'utf8');

describe('system-bar insets avoidance', () => {
  it('shell reads modern systemBars insets without a targetSdk gate', () => {
    expect(java).toContain('WindowInsets.Type.systemBars()');
    expect(java).toContain('setOnApplyWindowInsetsListener');
    expect(java).not.toContain('targetSdkVersion >= 35');
  });

  it('shell injects native inset CSS variables', () => {
    expect(java).toContain('--native-inset-top');
    expect(java).toContain('--native-inset-bottom');
  });

  it('css takes the max of env() and the native variables', () => {
    expect(css).toContain(
      '--inset-bottom: max(env(safe-area-inset-bottom, 0px), var(--native-inset-bottom, 0px))');
    expect(css).toContain('nav.tabs');
    expect(css).toMatch(/nav\.tabs \{[^}]*padding-bottom: var\(--inset-bottom\)/);
    expect(css).toMatch(/main \{[^}]*calc\(96px \+ var\(--inset-bottom\)\)/);
  });
});
