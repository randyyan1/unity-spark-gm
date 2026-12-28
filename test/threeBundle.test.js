'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

test('every part of three.js the app uses is in its bundle', () => {
  const entry = fs.readFileSync(path.join(ROOT, 'scripts/three-entry.js'), 'utf8');
  const packed = new Set(entry.slice(entry.indexOf('{')).match(/[A-Z]\w+/g));
  const missing = fs.readdirSync(path.join(ROOT, 'src'), { recursive: true })
    .filter(f => f.endsWith('.js'))
    .flatMap(f => [...fs.readFileSync(path.join(ROOT, 'src', f), 'utf8').matchAll(/\b(?:T|THREE)\.([A-Z]\w+)/g)]
      .filter(m => !packed.has(m[1]))
      .map(m => `${f}: ${m[1]}`));
  assert.deepEqual([...new Set(missing)], []);
});
