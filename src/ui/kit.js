(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // Small building blocks shared by the management screens.

  function card(title, body, side = '') {
    return `
      <section class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-3 min-w-0">
        ${title ? `<div class="flex flex-wrap items-center justify-between gap-2"><h3 class="font-lexend font-bold text-sm text-white">${title}</h3>${side}</div>` : ''}
        ${body}
      </section>
    `;
  }

  function row(left, right = '') {
    return `<div class="p-2.5 rounded-xl bg-obs-card border border-obs-border flex flex-wrap items-center justify-between gap-2 text-xs"><div class="min-w-0">${left}</div><div class="flex flex-wrap items-center gap-2">${right}</div></div>`;
  }

  function stat(value, label, tone = 'text-white') {
    return `<div class="p-4 rounded-2xl bg-obs-panel border border-obs-border"><div class="text-2xl font-extrabold ${tone}">${value}</div><div class="text-[11px] text-slate-400">${label}</div></div>`;
  }

  const BUTTONS = {
    primary: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950',
    plain: 'bg-obs-card hover:bg-obs-border border border-obs-border text-slate-200',
    danger: 'bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300'
  };

  function button(label, call, kind = 'plain', disabled = false) {
    return `<button onclick="${call}" ${disabled ? 'disabled' : ''} class="px-3 py-1.5 rounded-xl text-xs font-bold transition ${BUTTONS[kind]} ${disabled ? 'opacity-40 cursor-not-allowed' : ''}">${label}</button>`;
  }

  function tabs(key, current, items) {
    return `
      <div class="flex flex-wrap gap-2">
        ${items.map(([id, label]) => `<button onclick="GM.actions.setTab('${key}', '${id}')" class="px-3.5 py-1.5 rounded-xl text-xs font-bold ${current === id ? 'bg-emerald-500 text-slate-950' : 'bg-obs-panel border border-obs-border text-slate-300 hover:bg-obs-card'}">${label}</button>`).join('')}
      </div>
    `;
  }

  function page(title, note, tabBar, body) {
    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="text-xl font-lexend font-bold text-white">${title}</h2>
            ${note ? `<p class="text-xs text-slate-400 mt-0.5">${note}</p>` : ''}
          </div>
          ${tabBar}
        </div>
        ${body}
      </div>
    `;
  }

  function meter(value, tone) {
    const v = Math.round(GM.core.clamp(value, 0, 100));
    const color = tone || (v >= 70 ? 'bg-emerald-400' : v >= 45 ? 'bg-amber-400' : 'bg-rose-400');
    return `<div class="h-1.5 rounded-full bg-obs-bg overflow-hidden"><div class="h-full ${color}" style="width:${v}%"></div></div>`;
  }

  function select(options, current, onchange, extra = '') {
    return `<select ${extra} ${onchange ? `onchange="${onchange}"` : ''} class="px-2 py-1.5 rounded-lg bg-obs-card border border-obs-border text-xs text-white max-w-full">
      ${options.map(([v, label]) => `<option value="${v}" ${String(v) === String(current == null ? '' : current) ? 'selected' : ''}>${label}</option>`).join('')}
    </select>`;
  }

  function input(id, value, attrs = '') {
    return `<input id="${id}" value="${GM.core.escapeHtml(value == null ? '' : value)}" ${attrs} class="w-full px-2.5 py-1.5 rounded-lg bg-obs-card border border-obs-border text-xs text-white" />`;
  }

  function field(label, control) {
    return `<label class="text-xs space-y-1 block"><span class="block text-slate-400 font-semibold">${label}</span>${control}</label>`;
  }

  function table(headers, rows, empty = 'Nothing here yet.') {
    if (!rows.length) return `<div class="text-xs text-slate-400">${empty}</div>`;
    return `
      <div class="overflow-x-auto">
        <table class="w-full text-left text-xs">
          <thead><tr class="border-b border-obs-border text-slate-400">${headers.map(h => `<th class="py-2 pr-3 font-semibold whitespace-nowrap">${h}</th>`).join('')}</tr></thead>
          <tbody class="divide-y divide-obs-border/60">
            ${rows.map(cells => `<tr>${cells.map(c => `<td class="py-2 pr-3 text-slate-200 align-middle">${c}</td>`).join('')}</tr>`).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function tag(text, tone = 'slate') {
    const tones = {
      slate: 'bg-obs-bg text-slate-300',
      good: 'bg-emerald-500/15 text-emerald-300',
      warn: 'bg-amber-500/15 text-amber-300',
      bad: 'bg-rose-500/15 text-rose-300',
      info: 'bg-sky-500/15 text-sky-300'
    };
    return `<span class="px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${tones[tone]}">${text}</span>`;
  }

  function moodTag(p) {
    const label = GM.sim.happinessLabel(p);
    return tag(label, { Delighted: 'good', Happy: 'good', Content: 'slate', Unsettled: 'warn', Unhappy: 'bad' }[label]);
  }

  function empty(text) {
    return `<div class="text-xs text-slate-400">${text}</div>`;
  }

  Object.assign(GM.ui, { card, row, stat, button, tabs, page, meter, select, input, field, table, tag, moodTag, empty });
})(window.GM = window.GM || {});
