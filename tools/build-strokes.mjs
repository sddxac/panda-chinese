// Build content/strokes/hsk1-strokes.json: Make Me a Hanzi graphics subset
// for the 246 HSK 1 (2025 syllabus) recognition characters.
//
// Source: github.com/skishore/makemeahanzi graphics.txt, derived from the
// Arphic PL KaitiM GB / Arphic PL UKai fonts, redistributed under the
// Arphic Public License (licence text ships as public/ARPHICPL.TXT).
// Modification notice: subsetted to 246 characters, keys renamed to ASCII
// Unicode hex (u597d), median coordinates rounded to integers; stroke
// paths otherwise unaltered. The LGPL dictionary.txt is NOT used.
//
// Run: node tools/build-strokes.mjs   (downloads graphics.txt once into
// tools/.cache/, which is gitignored; set GRAPHICS_TXT=/path to reuse a
// local copy offline.)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const UPSTREAM = 'https://raw.githubusercontent.com/skishore/makemeahanzi/master/graphics.txt';
const cacheFile = join(root, 'tools/.cache/graphics.txt');

async function loadGraphics() {
  const local = process.env.GRAPHICS_TXT;
  if (local) return readFileSync(local, 'utf8');
  if (existsSync(cacheFile)) return readFileSync(cacheFile, 'utf8');
  console.log(`downloading ${UPSTREAM} …`);
  const res = await fetch(UPSTREAM);
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  const text = await res.text();
  mkdirSync(dirname(cacheFile), { recursive: true });
  writeFileSync(cacheFile, text);
  return text;
}

const characters = JSON.parse(
  readFileSync(join(root, 'content/dict/characters.json'), 'utf8'),
).characters;

const byChar = new Map();
for (const line of (await loadGraphics()).split('\n')) {
  if (!line.trim()) continue;
  const row = JSON.parse(line);
  byChar.set(row.character, row);
}

const keyOf = (ch) => `u${ch.codePointAt(0).toString(16).padStart(4, '0')}`;
const entries = {};
const missing = [];
for (const c of characters) {
  const row = byChar.get(c.char);
  if (!row) { missing.push(c.char); continue; }
  entries[keyOf(c.char)] = {
    strokes: row.strokes,
    medians: row.medians.map((m) => m.map(([x, y]) => [Math.round(x), Math.round(y)])),
  };
}

const out = {
  schemaVersion: 1,
  source: 'Make Me a Hanzi graphics.txt (github.com/skishore/makemeahanzi), derived from Arphic PL KaitiM GB / Arphic PL UKai fonts',
  license: 'Arphic Public License (see ARPHICPL.TXT shipped with the app)',
  modification: 'Subsetted to the 246 HSK 1 recognition characters; keys are ASCII Unicode hex (u597d); median coordinates rounded to integers; stroke paths unaltered.',
  coordinateSpace: '1024x1024 grid, y flipped: render with transform scale(1,-1) translate(0,-900)',
  count: Object.keys(entries).length,
  missing,
  entries,
};

mkdirSync(join(root, 'content/strokes'), { recursive: true });
const file = join(root, 'content/strokes/hsk1-strokes.json');
writeFileSync(file, JSON.stringify(out));
const bytes = Buffer.byteLength(JSON.stringify(out));
console.log(`wrote ${file}`);
console.log(`covered ${out.count}/${characters.length} characters, missing: ${missing.join(' ') || 'none'}`);
console.log(`size ${(bytes / 1024).toFixed(0)} KiB, avg ${(bytes / Math.max(1, out.count) / 1024).toFixed(2)} KiB/char`);
