'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

/** Loads the game's data, core, sim and match scripts in index.html order, without a DOM. */
module.exports = function loadGame() {
  const store = {};
  const context = {
    console,
    addEventListener() {},
    setTimeout,
    clearTimeout,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = v; },
      removeItem: k => { delete store[k]; }
    }
  };
  context.window = context;
  vm.createContext(context);
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const [, src] of html.matchAll(/src="(src\/[^"]+)"/g)) {
    if (src.startsWith('src/ui/') || src === 'src/main.js' || src.includes('/court')) continue;
    vm.runInContext(fs.readFileSync(path.join(ROOT, src), 'utf8'), context, { filename: src });
  }
  context.GM.testWindow = context;
  return context.GM;
};
