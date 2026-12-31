'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createFakeDom } = require('./fakeDom');

const ROOT = path.join(__dirname, '..');

function pageMarkup() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const body = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  return (body ? body[1] : '').replace(/<script[\s\S]*?<\/script>/gi, '');
}

function stubCanvasApis(context) {
  context.MutationObserver = class {
    observe() {}
    disconnect() {}
  };
  context.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  context.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4 };
  context.requestAnimationFrame = fn => setTimeout(() => fn(Date.now()), 0);
  context.cancelAnimationFrame = id => clearTimeout(id);
  context.matchMedia = context.window.matchMedia;
  context.getComputedStyle = context.window.getComputedStyle;
  context.indexedDB = {
    open() {
      const req = { result: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
      setTimeout(() => req.onerror && req.onerror(), 0);
      return req;
    }
  };
  context.URL = URL;
  context.Blob = typeof Blob === 'function' ? Blob : class {};
  context.performance = performance;
  context.location = { hash: '', href: 'http://localhost/' };
  context.navigator = { clipboard: { writeText: async () => {} }, userAgent: 'node' };
  context.fetch = async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0), json: async () => ({}) });
}

/** Loads every src script in index.html order, including src/ui, against a fake DOM. */
module.exports = function loadUi() {
  const store = {};
  const { document, window } = createFakeDom(pageMarkup());
  const context = {
    console,
    document,
    window,
    addEventListener: window.addEventListener.bind(window),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; }
    }
  };
  stubCanvasApis(context);
  context.window = Object.assign(window, context);
  context.window.window = context.window;
  context.window.document = document;
  context.globalThis = context.window;
  vm.createContext(context.window);

  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const loaded = [];
  for (const [, src] of html.matchAll(/src="([^"]+)"/g)) {
    if (src === 'src/main.js') continue;
    if (src.startsWith('vendor/')) continue;
    const file = path.join(ROOT, src);
    if (!fs.existsSync(file)) throw new Error(`index.html script is missing: ${src}`);
    vm.runInContext(fs.readFileSync(file, 'utf8'), context.window, { filename: src });
    loaded.push(src);
  }
  context.window.GM.testWindow = context.window;
  context.window.GM.testDocument = document;
  context.window.GM.loadedScripts = loaded;
  return context.window.GM;
};
