'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const Module = require('module');

// Electron itself is not needed to check which files the match may read.
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { protocol: {} } : load(name, ...rest));
const { fileFor } = require('../electron/unityMatch');
Module._load = load;

test('the Unity match is only served from its own folder', () => {
  const root = path.join(__dirname, 'web');
  assert.equal(fileFor('bm-match://game/Build/web.wasm', root), path.join(root, 'Build', 'web.wasm'));
  assert.equal(fileFor('bm-match://game/..%2f..%2fpackage.json', root), null);
  assert.equal(fileFor('bm-match://game/../../package.json', root), path.join(root, 'package.json'));
});
