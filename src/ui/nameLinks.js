(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // Turns every player's name in running text into a link to that player's page, so a name works the same wherever it is.

  const SKIP = 'button, a, select, option, textarea, input, svg, h2, .no-links, .pcard, [onclick]:not(tr)';
  const WORD = /[\p{L}][\p{L}\p{M}'’.-]*/gu;

  let known = { key: '', ids: new Map() };

  function nameMap(state) {
    const pools = [state.players, state.draftClass || [], state.worldProPlayers || []];
    // Players join and leave through these lists, so their lengths and last members show when the map is out of date.
    const key = pools.map(l => `${l.length}:${l[0]?.id}:${l[l.length - 1]?.id}`).join('|');
    if (known.key !== key) known = { key, ids: new Map(pools.flat().map(p => [p.name, p.id])) };
    return known.ids;
  }

  function find(text, ids) {
    const words = [...text.matchAll(WORD)];
    const hits = [];
    for (let i = 0; i < words.length - 1; i++) {
      for (let n = 3; n >= 2; n--) {
        const last = words[i + n - 1];
        if (!last) continue;
        const from = words[i].index;
        // A name at the end of a sentence or before 's.
        const raw = text.slice(from, last.index + last[0].length);
        const name = [raw, raw.replace(/\.$/, ''), raw.replace(/['’]s?$/, '')].find(x => ids.has(x));
        if (!name) continue;
        hits.push({ from, name });
        i += n - 1;
        break;
      }
    }
    return hits;
  }

  function linkPlayers(root) {
    const state = GM.core.peekState();
    if (!root || !state) return;
    const ids = nameMap(state);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const work = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.data.length < 5 || !node.data.includes(' ')) continue;
      const hits = find(node.data, ids);
      if (hits.length && !node.parentElement.closest(SKIP)) work.push([node, hits]);
    }
    work.forEach(([node, hits]) => {
      const parts = document.createDocumentFragment();
      let at = 0;
      hits.forEach(({ from, name }) => {
        parts.append(node.data.slice(at, from));
        const link = document.createElement('button');
        link.className = 'name-link';
        link.dataset.ctxPlayer = ids.get(name);
        link.textContent = name;
        link.addEventListener('click', e => {
          e.stopPropagation();
          GM.actions.openPlayerModal(ids.get(name));
        });
        parts.append(link);
        at = from + name.length;
      });
      parts.append(node.data.slice(at));
      node.replaceWith(parts);
    });
  }

  GM.ui.linkPlayers = linkPlayers;
})(window.GM = window.GM || {});
