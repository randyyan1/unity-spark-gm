(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // Building blocks shared by every screen. Their looks live in styles/app.css.

  function card(title, body, side = '') {
    return `
      <section class="card">
        ${title ? `<header class="card-head"><h3>${title}</h3>${side ? `<div class="card-side">${side}</div>` : ''}</header>` : ''}
        <div class="card-body">${body}</div>
      </section>
    `;
  }

  function row(left, right = '') {
    return `<div class="row"><div class="row-main">${left}</div>${right ? `<div class="row-side">${right}</div>` : ''}</div>`;
  }

  function stat(value, label, tone = '') {
    return `<div class="stat"><div class="stat-value ${tone}">${value}</div><div class="stat-label">${label}</div></div>`;
  }

  /** Several figures side by side in one band. Items are [value, label, tone, extra html]. */
  function statBand(items) {
    return `<div class="stat-band">${items.map(([value, label, tone = '', extra = '']) => `<div class="stat"><div class="stat-value ${tone}">${value}</div><div class="stat-label">${label}</div>${extra}</div>`).join('')}</div>`;
  }

  function button(label, call, kind = 'plain', disabled = false) {
    return `<button onclick="${call}" ${disabled ? 'disabled' : ''} class="btn btn-${kind}"><span>${label}</span></button>`;
  }

  /** Tab bar with any handler: `call(id)` returns the onclick for one tab. */
  function tabBar(current, items, call) {
    return `<div class="tabs" role="tablist">${items.map(([id, label]) => `<button role="tab" aria-selected="${current === id}" onclick="${call(id)}" class="tab ${current === id ? 'on' : ''}"><span>${label}</span></button>`).join('')}</div>`;
  }

  function tabs(key, current, items) {
    return tabBar(current, items, id => `GM.actions.setTab('${key}', '${id}')`);
  }

  /** `title` shows only where the screen has no neighbours in its side menu group. */
  function page(title, note, tools, body) {
    return `
      <header class="page-head">
        <div class="page-title">${GM.ui.screenSwitch(title)}${note ? `<p>${note}</p>` : ''}</div>
        ${tools || ''}
      </header>
      <div class="page-body">${body}</div>
    `;
  }

  function meter(value, tone) {
    const v = Math.round(GM.core.clamp(value, 0, 100));
    const color = tone || (v >= 70 ? 'bg-emerald-400' : v >= 45 ? 'bg-amber-400' : 'bg-rose-400');
    return `<div class="meter"><div class="${color}" style="width:${v}%"></div></div>`;
  }

  function select(options, current, onchange, extra = '') {
    return `<select ${extra} ${onchange ? `onchange="${onchange}"` : ''} class="control">
      ${options.map(([v, label]) => `<option value="${v}" ${String(v) === String(current == null ? '' : current) ? 'selected' : ''}>${label}</option>`).join('')}
    </select>`;
  }

  function input(id, value, attrs = '') {
    return `<input id="${id}" value="${GM.core.escapeHtml(value == null ? '' : value)}" ${attrs} class="control w-full" />`;
  }

  function field(label, control) {
    return `<label class="field"><span>${label}</span>${control}</label>`;
  }

  // ---- tables ---------------------------------------------------------------

  // The chosen sort is kept per table, so it survives the screen being drawn again.
  const sorts = {};

  /** `rowAttrs[i]` adds attributes, such as a class or onclick, to row i. */
  function table(headers, rows, emptyText = 'Nothing here yet.', rowAttrs = []) {
    if (!rows.length) return empty(emptyText);
    const key = GM.core.escapeHtml(headers.join('|').replace(/<[^>]*>/g, ''));
    return `
      <div class="table-wrap">
        <table class="table" data-key="${key}">
          <thead><tr>${headers.map((h, i) => `<th>${h ? `<button onclick="GM.ui.sortTable(this, ${i})">${h}</button>` : ''}</th>`).join('')}</tr></thead>
          <tbody>${rows.map((cells, i) => `<tr ${rowAttrs[i] || ''}>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
      </div>
    `;
  }

  /** What a cell sorts by: its number if it starts with one, otherwise its text. */
  function sortValue(cell) {
    const holder = cell.querySelector('[data-sort]');
    if (holder) return Number(holder.dataset.sort);
    const control = cell.querySelector('select, input');
    const text = (control ? (control.selectedOptions ? control.selectedOptions[0]?.text || '' : control.value) : cell.textContent).trim();
    const number = text.replace(/,/g, '').match(/^[^\w-]*(-?\d+(\.\d+)?)/);
    return number ? Number(number[1]) : text.toLowerCase();
  }

  function applySort(tableEl) {
    const sort = sorts[tableEl.dataset.key];
    if (!sort) return;
    const body = tableEl.tBodies[0];
    const rows = [...body.rows].map(r => ({ r, v: sortValue(r.cells[sort.col]) }));
    rows.sort((a, b) => {
      if (typeof a.v !== typeof b.v) return typeof a.v === 'number' ? -1 : 1;
      return (a.v < b.v ? -1 : a.v > b.v ? 1 : 0) * sort.dir;
    });
    body.append(...rows.map(x => x.r));
    [...tableEl.tHead.rows[0].cells].forEach((th, i) => {
      if (i === sort.col) th.setAttribute('aria-sort', sort.dir > 0 ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
    });
  }

  function sortTable(buttonEl, col) {
    const tableEl = buttonEl.closest('table');
    const now = sorts[tableEl.dataset.key];
    const numeric = tableEl.tBodies[0].rows[0] && typeof sortValue(tableEl.tBodies[0].rows[0].cells[col]) === 'number';
    sorts[tableEl.dataset.key] = { col, dir: now && now.col === col ? -now.dir : numeric ? -1 : 1 };
    applySort(tableEl);
  }

  /** Puts every table on the page back in the order the user chose. */
  function restoreSorts(rootEl) {
    rootEl.querySelectorAll('table[data-key]').forEach(applySort);
  }

  // ---- small marks ----------------------------------------------------------

  function tag(text, tone = 'slate') {
    return `<span class="tag tag-${tone}">${text}</span>`;
  }

  function moodTag(p) {
    const label = GM.sim.happinessLabel(p);
    return tag(label, { Delighted: 'good', Happy: 'good', Content: 'slate', Unsettled: 'warn', Unhappy: 'bad' }[label]);
  }

  /** How somebody feels about you, in a word (GM.bonds). `kind` is reporter, player, staff or owner. */
  function bondWord(kind, who) {
    const { label, tone } = GM.bonds.word(kind, who);
    return tag(label, tone);
  }

  function empty(text) {
    return `<p class="empty">${text}</p>`;
  }

  // Card grades by overall, as in 2K's card collecting mode.
  const GEMS = [
    [99, 'darkmatter', 'Dark Matter'],
    [97, 'opal', 'Galaxy Opal'],
    [95, 'pinkdiamond', 'Pink Diamond'],
    [92, 'diamond', 'Diamond'],
    [90, 'amethyst', 'Amethyst'],
    [87, 'ruby', 'Ruby'],
    [84, 'sapphire', 'Sapphire'],
    [80, 'emerald', 'Emerald'],
    [76, 'gold', 'Gold'],
    [70, 'silver', 'Silver'],
    [0, 'bronze', 'Bronze']
  ];

  function gem(value) {
    const v = Math.round(Number(value));
    const hit = GEMS.find(([min]) => v >= min);
    return hit ? { id: hit[1], label: hit[2] } : { id: 'unknown', label: 'Not graded' };
  }

  /** Overall badge. A range or "??" from the scouts shows without a grade. */
  function ovr(value, size = '') {
    const known = value !== '' && value != null && Number.isFinite(Number(value));
    const shown = known ? Math.round(Number(value)) : value || '??';
    const low = known ? shown : parseInt(shown, 10) || 0;
    return `<span class="ovr gem-${known ? gem(shown).id : 'unknown'} ${size}" data-sort="${low}"><b>${shown}</b></span>`;
  }

  /** One rating on the 25 to 99 scale, or a letter grade. Also takes a scouting range such as "71-79". */
  function attr(value) {
    const nums = String(value).match(/\d+/g);
    const v = nums ? nums.reduce((s, n) => s + Number(n), 0) / nums.length : 0;
    const band = nums ? (v >= 90 ? 5 : v >= 80 ? 4 : v >= 70 ? 3 : v >= 60 ? 2 : 1) : { A: 5, B: 4, C: 3, D: 2 }[String(value)[0]] || 1;
    return `<span class="attr attr-${band}">${value}</span>`;
  }

  /** Small square face, for table rows and lists. */
  function face(p, size = '') {
    return `<span class="face ${size}" style="${GM.ui.clubVars(p.teamId)}">${GM.ui.portrait(p)}</span>`;
  }

  /** Face, name and a small note: the first cell of any list of players. */
  function playerCell(p, note = p.pos) {
    const open = `event.stopPropagation(); GM.actions.openPlayerModal('${p.id}')`;
    return `<div class="person opens" onclick="${open}">${face(p)}<div><button class="chip" onclick="${open}">${p.name}</button>${note ? `<small>${note}</small>` : ''}</div></div>`;
  }

  /** Club mark, name and a small note, opening the club's page. */
  function clubCell(team, note = '') {
    return `<button class="person" onclick="GM.actions.openTeamPage('${team.id}')">${GM.ui.crest(team.id)}<span>${team.name}${note ? `<small>${note}</small>` : ''}</span></button>`;
  }

  /** Player card in the style of a 2K collectible: face, overall, name and a few figures. */
  function playerCard(p, { rating = p.overall, line = '', active = false, call = '' } = {}) {
    const g = Number.isFinite(Number(rating)) ? gem(rating) : { id: 'unknown', label: '' };
    const [first, ...rest] = p.name.split(' ');
    return `
      <button class="pcard gem-${g.id} ${active ? 'on' : ''}" onclick="${call || `GM.actions.openPlayerModal('${p.id}')`}" style="${GM.ui.clubVars(p.teamId)}">
        <span class="pcard-top"><b>${rating}</b><i>${p.pos}</i></span>
        <span class="pcard-face">${GM.ui.portrait(p)}</span>
        <span class="pcard-name"><small>${first}</small><b>${rest.join(' ') || first}</b></span>
        ${line ? `<span class="pcard-line">${line}</span>` : ''}
      </button>`;
  }

  /** A difference with its sign and colour, to one decimal: +5.4, 0.0 or -3.4. */
  function signed(value) {
    const v = Math.round(value * 10) / 10 || 0;
    return `<span class="${v > 0 ? 'text-emerald-300' : v < 0 ? 'text-rose-300' : ''}">${v > 0 ? '+' : ''}${v.toFixed(1)}</span>`;
  }

  /** What a club wins or loses by in an average game. */
  const margin = t => signed(t.w + t.l ? (t.ptsFor - t.ptsAgainst) / (t.w + t.l) : 0);

  /** Millions of dollars, to one decimal. */
  const money = n => `${n < 0 ? '-' : ''}$${Math.abs(n || 0).toFixed(1)}M`;

  Object.assign(GM.ui, {
    signed, margin, money, card, row, stat, statBand, button, tabBar, tabs, page, meter, select, input, field,
    table, sortTable, restoreSorts, tag, moodTag, bondWord, empty, gem, ovr, attr, face, playerCell, clubCell, playerCard
  });
})(window.GM = window.GM || {});
