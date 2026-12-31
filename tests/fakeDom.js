'use strict';

// A small DOM for Node tests. It is enough to load the page scripts, draw a screen, and open a pop-up.

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

function decode(text) {
  return String(text).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (all, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[body] || all;
  });
}

function camel(name) {
  return name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function kebab(name) {
  return name.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`);
}

class ClassList {
  constructor(el) { this.el = el; }
  _list() { return (this.el.getAttribute('class') || '').split(/\s+/).filter(Boolean); }
  _write(list) { this.el.setAttribute('class', list.join(' ')); }
  contains(name) { return this._list().includes(name); }
  add(...names) { const list = this._list(); names.forEach(n => { if (n && !list.includes(n)) list.push(n); }); this._write(list); }
  remove(...names) { this._write(this._list().filter(n => !names.includes(n))); }
  toggle(name, force) {
    const on = force == null ? !this.contains(name) : !!force;
    if (on) this.add(name); else this.remove(name);
    return on;
  }
}

class Style {
  constructor() { this._props = {}; }
  setProperty(name, value) { this._props[name] = String(value); }
  getPropertyValue(name) { return this._props[name] || ''; }
  removeProperty(name) { const prev = this._props[name] || ''; delete this._props[name]; return prev; }
  get cssText() {
    return Object.entries(this._props).map(([k, v]) => `${k}:${v}`).join(';');
  }
  set cssText(value) {
    this._props = {};
    String(value || '').split(';').forEach(part => {
      const at = part.indexOf(':');
      if (at > 0) this.setProperty(part.slice(0, at).trim(), part.slice(at + 1).trim());
    });
  }
}

function makeStyle() {
  const style = new Style();
  return new Proxy(style, {
    get(target, prop) {
      if (prop in target || typeof prop === 'symbol') return target[prop];
      return target.getPropertyValue(kebab(String(prop)));
    },
    set(target, prop, value) {
      if (prop === 'cssText') target.cssText = value;
      else if (prop in target) target[prop] = value;
      else target.setProperty(kebab(String(prop)), value);
      return true;
    }
  });
}

class Node {
  constructor(doc, type) {
    this.ownerDocument = doc;
    this.nodeType = type;
    this.parentNode = null;
    this.childNodes = [];
  }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  get nextSibling() {
    if (!this.parentNode) return null;
    const i = this.parentNode.childNodes.indexOf(this);
    return this.parentNode.childNodes[i + 1] || null;
  }
  contains(other) {
    for (let n = other; n; n = n.parentNode) if (n === this) return true;
    return false;
  }
  appendChild(child) {
    if (child.nodeType === 11) {
      [...child.childNodes].forEach(n => this.appendChild(n));
      return child;
    }
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  append(...nodes) {
    nodes.forEach(n => this.appendChild(typeof n === 'string' ? this.ownerDocument.createTextNode(n) : n));
  }
  removeChild(child) {
    const i = this.childNodes.indexOf(child);
    if (i >= 0) {
      this.childNodes.splice(i, 1);
      child.parentNode = null;
    }
    return child;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  replaceChildren(...nodes) {
    [...this.childNodes].forEach(n => this.removeChild(n));
    this.append(...nodes);
  }
  replaceWith(...nodes) {
    const parent = this.parentNode;
    if (!parent) return;
    const i = parent.childNodes.indexOf(this);
    this.remove();
    nodes.forEach((n, k) => {
      const node = typeof n === 'string' ? this.ownerDocument.createTextNode(n) : n;
      if (node.parentNode) node.parentNode.removeChild(node);
      node.parentNode = parent;
      parent.childNodes.splice(i + k, 0, node);
    });
  }
  get textContent() {
    if (this.nodeType === 3) return this.data;
    return this.childNodes.map(n => n.textContent).join('');
  }
  set textContent(value) {
    if (this.nodeType === 3) { this.data = String(value); return; }
    this.replaceChildren(this.ownerDocument.createTextNode(String(value)));
  }
}

class TextNode extends Node {
  constructor(doc, data) {
    super(doc, 3);
    this.data = String(data);
  }
}

class Element extends Node {
  constructor(doc, tag) {
    super(doc, 1);
    this.tagName = String(tag).toUpperCase();
    this.attributes = Object.create(null);
    this.classList = new ClassList(this);
    this.style = makeStyle();
    this.scrollTop = 0;
    this.scrollLeft = 0;
    this.value = '';
    this._html = '';
  }
  get id() { return this.getAttribute('id') || ''; }
  set id(value) { this.setAttribute('id', value); }
  get className() { return this.getAttribute('class') || ''; }
  set className(value) { this.setAttribute('class', value); }
  get children() { return this.childNodes.filter(n => n.nodeType === 1); }
  get dataset() {
    const el = this;
    return new Proxy({}, {
      get(_, prop) {
        if (typeof prop !== 'string') return undefined;
        const value = el.getAttribute(`data-${kebab(prop)}`);
        return value == null ? undefined : value;
      },
      set(_, prop, value) {
        el.setAttribute(`data-${kebab(prop)}`, value);
        return true;
      },
      deleteProperty(_, prop) {
        el.removeAttribute(`data-${kebab(prop)}`);
        return true;
      }
    });
  }
  get innerHTML() { return this.childNodes.map(serialize).join(''); }
  set innerHTML(html) {
    [...this.childNodes].forEach(n => this.removeChild(n));
    parseInto(this.ownerDocument, this, String(html ?? ''));
  }
  get outerHTML() { return serialize(this); }
  getAttribute(name) {
    const key = String(name).toLowerCase();
    return Object.prototype.hasOwnProperty.call(this.attributes, key) ? this.attributes[key] : null;
  }
  setAttribute(name, value) {
    const key = String(name).toLowerCase();
    this.attributes[key] = String(value);
    if (key === 'value') this.value = String(value);
  }
  removeAttribute(name) { delete this.attributes[String(name).toLowerCase()]; }
  hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, String(name).toLowerCase()); }
  matches(selector) { return matchesSelector(this, selector); }
  closest(selector) {
    for (let n = this; n && n.nodeType === 1; n = n.parentElement) {
      if (n.matches(selector)) return n;
    }
    return null;
  }
  querySelector(selector) { return queryAll(this, selector)[0] || null; }
  querySelectorAll(selector) { return queryAll(this, selector); }
  insertAdjacentHTML(position, html) {
    const wrap = this.ownerDocument.createElement('div');
    wrap.innerHTML = html;
    const nodes = [...wrap.childNodes];
    if (position === 'afterbegin') {
      nodes.reverse().forEach(n => {
        if (this.firstChild) {
          n.parentNode = this;
          this.childNodes.unshift(n);
        } else this.appendChild(n);
      });
    } else if (position === 'beforeend') {
      nodes.forEach(n => this.appendChild(n));
    } else {
      throw new Error(`insertAdjacentHTML ${position} is not supported`);
    }
  }
  focus() { this.ownerDocument.activeElement = this; }
  blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body; }
  addEventListener() {}
  removeEventListener() {}
  getContext(kind) {
    if (kind !== '2d') return null;
    return {
      canvas: this,
      fillRect() {}, clearRect() {}, drawImage() {}, setTransform() {},
      fillText() {}, measureText: () => ({ width: 0 }),
      beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, fill() {}, stroke() {},
      save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
      createLinearGradient: () => ({ addColorStop() {} }),
      getImageData: () => ({ data: [] }),
      putImageData() {}
    };
  }
  toBlob(done) { if (done) done(null); }
  get tBodies() { return this.children.filter(c => c.tagName === 'TBODY'); }
  get tHead() { return this.children.find(c => c.tagName === 'THEAD') || null; }
  get rows() {
    const out = [];
    const take = el => {
      el.children.forEach(c => {
        if (c.tagName === 'TR') out.push(c);
        else if (c.tagName === 'THEAD' || c.tagName === 'TBODY' || c.tagName === 'TFOOT') take(c);
      });
    };
    take(this);
    return out;
  }
  get cells() { return this.children.filter(c => c.tagName === 'TD' || c.tagName === 'TH'); }
  get selectedOptions() {
    return this.tagName === 'SELECT' ? this.querySelectorAll('option').filter(o => o.hasAttribute('selected') || o.value === this.value) : [];
  }
}

function serialize(node) {
  if (node.nodeType === 3) return node.data.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (node.nodeType !== 1) return '';
  const tag = node.tagName.toLowerCase();
  const attrs = Object.entries(node.attributes).map(([k, v]) => ` ${k}="${String(v).replace(/"/g, '&quot;')}"`).join('');
  if (VOID.has(tag)) return `<${tag}${attrs}>`;
  return `<${tag}${attrs}>${node.childNodes.map(serialize).join('')}</${tag}>`;
}

function parseAttrs(source) {
  const attrs = [];
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m;
  while ((m = re.exec(source))) attrs.push([m[1], m[2] ?? m[3] ?? m[4] ?? '']);
  return attrs;
}

function parseInto(doc, parent, html) {
  let i = 0;
  const stack = [parent];
  const top = () => stack[stack.length - 1];
  while (i < html.length) {
    if (html[i] !== '<') {
      const next = html.indexOf('<', i);
      const text = html.slice(i, next < 0 ? html.length : next);
      if (text) top().appendChild(doc.createTextNode(decode(text)));
      i = next < 0 ? html.length : next;
      continue;
    }
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    if (html.startsWith('</', i)) {
      const end = html.indexOf('>', i + 2);
      const tag = html.slice(i + 2, end < 0 ? html.length : end).trim().toLowerCase();
      i = end < 0 ? html.length : end + 1;
      for (let s = stack.length - 1; s > 0; s--) {
        if (stack[s].tagName.toLowerCase() === tag) {
          stack.length = s;
          break;
        }
      }
      continue;
    }
    const end = html.indexOf('>', i + 1);
    if (end < 0) break;
    let raw = html.slice(i + 1, end).trim();
    i = end + 1;
    const self = raw.endsWith('/');
    if (self) raw = raw.slice(0, -1).trim();
    const space = raw.search(/\s/);
    const tag = (space < 0 ? raw : raw.slice(0, space)).toLowerCase();
    if (!tag) continue;
    const el = doc.createElement(tag);
    if (space >= 0) parseAttrs(raw.slice(space)).forEach(([k, v]) => el.setAttribute(k, decode(v)));
    top().appendChild(el);
    if (!self && !VOID.has(tag)) stack.push(el);
  }
}

function splitSelectors(selector) {
  const parts = [];
  let buf = '';
  let depth = 0;
  for (const ch of selector) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(buf.trim());
      buf = '';
    } else buf += ch;
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

function parseSimple(simple) {
  const out = { tag: null, id: null, classes: [], attrs: [], not: [] };
  const re = /(\*)|([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([^\]]+)\]|:not\(([^)]+)\)/g;
  let m;
  while ((m = re.exec(simple))) {
    if (m[2]) out.tag = m[2].toUpperCase();
    else if (m[3]) out.id = m[3];
    else if (m[4]) out.classes.push(m[4]);
    else if (m[5]) {
      const attr = m[5].trim();
      const eq = attr.match(/^([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))$/);
      if (eq) out.attrs.push([eq[1].toLowerCase(), eq[2] ?? eq[3] ?? eq[4]]);
      else out.attrs.push([attr.toLowerCase(), null]);
    } else if (m[6]) out.not.push(parseSimple(m[6].trim()));
  }
  return out;
}

function matchSimple(el, simple) {
  if (el.nodeType !== 1) return false;
  const spec = typeof simple === 'string' ? parseSimple(simple) : simple;
  if (spec.tag && el.tagName !== spec.tag) return false;
  if (spec.id && el.id !== spec.id) return false;
  if (spec.classes.some(c => !el.classList.contains(c))) return false;
  if (spec.attrs.some(([name, value]) => (value == null ? !el.hasAttribute(name) : el.getAttribute(name) !== value))) return false;
  if (spec.not.some(n => matchSimple(el, n))) return false;
  return true;
}

function matchChain(el, chain) {
  const parts = chain.split(/\s+/).filter(Boolean);
  if (!parts.length) return false;
  if (!matchSimple(el, parts[parts.length - 1])) return false;
  let node = el.parentElement;
  for (let i = parts.length - 2; i >= 0; i--) {
    const piece = parts[i];
    if (piece === '>') continue;
    let found = null;
    while (node) {
      if (matchSimple(node, piece)) { found = node; break; }
      node = node.parentElement;
    }
    if (!found) return false;
    node = found.parentElement;
  }
  return true;
}

function matchesSelector(el, selector) {
  return splitSelectors(selector).some(part => matchChain(el, part.replace(/\s*>\s*/g, ' > ')));
}

function walk(root, visit) {
  root.childNodes.forEach(child => {
    visit(child);
    if (child.nodeType === 1) walk(child, visit);
  });
}

function queryAll(root, selector) {
  const out = [];
  walk(root, node => {
    if (node.nodeType === 1 && matchesSelector(node, selector)) out.push(node);
  });
  return out;
}

function createFakeDom(markup = '') {
  const listeners = { window: [], document: [] };
  const doc = {
    nodeType: 9,
    hidden: false,
    activeElement: null,
    listeners,
    createElement(tag) { return new Element(doc, tag); },
    createElementNS(_ns, tag) { return new Element(doc, tag); },
    createTextNode(data) { return new TextNode(doc, data); },
    createDocumentFragment() { return new Node(doc, 11); },
    getElementById(id) {
      let found = null;
      const look = node => {
        if (found || !node) return;
        if (node.nodeType === 1 && node.id === id) found = node;
        (node.childNodes || []).forEach(look);
      };
      look(doc.documentElement);
      return found;
    },
    querySelector(selector) { return doc.documentElement.querySelector(selector) || (matchesSelector(doc.body, selector) ? doc.body : null); },
    querySelectorAll(selector) {
      const out = [];
      if (matchesSelector(doc.documentElement, selector)) out.push(doc.documentElement);
      return out.concat(doc.documentElement.querySelectorAll(selector));
    },
    createTreeWalker(root, what) {
      const nodes = [];
      const visit = node => {
        if (node.nodeType === 3 && (what == null || what & 4)) nodes.push(node);
        (node.childNodes || []).forEach(visit);
      };
      if (root.nodeType === 3 && (what == null || what & 4)) nodes.push(root);
      else (root.childNodes || []).forEach(visit);
      let i = -1;
      return {
        currentNode: root,
        nextNode() {
          i += 1;
          this.currentNode = nodes[i] || null;
          return this.currentNode;
        }
      };
    },
    addEventListener(type, fn) { listeners.document.push([type, fn]); },
    removeEventListener() {},
    hasFocus() { return true; }
  };

  const html = doc.createElement('html');
  const head = doc.createElement('head');
  const body = doc.createElement('body');
  html.appendChild(head);
  html.appendChild(body);
  doc.documentElement = html;
  doc.head = head;
  doc.body = body;
  doc.activeElement = body;
  html.ownerDocument = doc;
  if (markup) body.innerHTML = markup;

  const windowObj = {
    document: doc,
    addEventListener(type, fn) { listeners.window.push([type, fn]); },
    removeEventListener() {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 800
  };

  return { document: doc, window: windowObj };
}

module.exports = { createFakeDom };
