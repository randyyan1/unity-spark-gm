'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

test('committed match-web was built from the current unity/Assets commit', () => {
  const result = spawnSync(process.execPath, ['scripts/check-unity-sync.js'], {
    cwd: ROOT,
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr || result.stdout || 'check-unity-sync.js failed');
});
