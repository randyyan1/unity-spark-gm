'use strict';

// Compiles every script referenced by index.html (including src/ui/**) to catch syntax errors fast.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

test('every src script referenced in index.html parses without syntax errors', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const srcs = [...html.matchAll(/src="(src\/[^"]+)"/g)].map(m => m[1]);
  assert(srcs.length > 0, 'expected scripts in index.html');
  for (const src of srcs) {
    const code = fs.readFileSync(path.join(ROOT, src), 'utf8');
    assert.doesNotThrow(() => new vm.Script(code, { filename: src }), `syntax error in ${src}`);
  }
});
