(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // How potential looks on every screen: the class name, with four bars for how sure your club is, as in NHL franchise mode.

  const readOf = p => GM.potential.read(GM.core.getState(), p);

  function bars(level) {
    return `<span class="pot-bars" aria-hidden="true">${[1, 2, 3, 4].map(n => `<i class="${n <= level ? 'on' : ''}"></i>`).join('')}</span>`;
  }

  /** Class, accuracy and range, for a table cell. */
  function potential(p, r = readOf(p)) {
    if (!r.level) return '<span class="pot pot-unknown" data-sort="0"><b>Unknown</b><small>Not scouted</small></span>';
    const { span } = GM.potential;
    return `<span class="pot pot-${r.cls.id}" data-sort="${r.mid.toFixed(1)}" title="${r.accuracy.label} accuracy"><b>${r.cls.label}</b><small>${bars(r.level)}${span(r.range)}<span class="sr">, ${r.accuracy.label.toLowerCase()} accuracy</span></small></span>`;
  }

  /** The class on one line, for cards and small print. */
  function potentialLine(p, r = readOf(p)) {
    if (!r.level) return 'Potential unknown';
    return `<span class="pot-line pot-${r.cls.id}">${r.cls.label} ${bars(r.level)}</span>`;
  }

  /** The large version beside the rating at the top of a player's page. */
  function potentialHero(p) {
    const r = readOf(p);
    if (!r.level) return '<div class="pot-hero pot-unknown"><small>Potential</small><b>Unknown</b><span>Not scouted yet</span></div>';
    return `<div class="pot-hero pot-${r.cls.id}"><small>Potential</small><b>${r.cls.label}</b><span>${bars(r.level)}${GM.potential.span(r.range)}</span></div>`;
  }

  /** Where a rating sits on the track, 0 to 100. Every class has the same width. */
  function place(rating) {
    const up = [...GM.data.POTENTIAL_CLASSES].reverse();
    const at = up.length - 1 - GM.potential.classIndex(rating);
    const lo = Math.max(60, up[at].min);
    const hi = up[at + 1]?.min || 100;
    return ((at + GM.core.clamp((rating - lo) / (hi - lo), 0, 1)) / up.length) * 100;
  }

  /** All seven classes from left to right, the ones still possible lit up, and where the player is today. */
  function track(p, r, now) {
    const up = [...GM.data.POTENTIAL_CLASSES].reverse();
    const top = i => (up[i + 1]?.min || 100) - 1;
    const possible = c => r.level && r.range[0] <= top(up.indexOf(c)) && r.range[1] >= c.min;
    const pin = now == null ? '' : `<span class="track-now" style="left:${place(now)}%"><b>${Math.round(now)}</b> now</span>`;
    return `
      <div class="track">
        <div class="track-pins">${pin}</div>
        <ol>${up.map((c, i) => `<li class="pot-${c.id} ${possible(c) ? 'maybe' : ''} ${r.cls === c ? 'best' : ''}"><i></i><b>${c.label}</b><small>${c.min ? (i === up.length - 1 ? `${c.min}+` : `${c.min}-${top(i)}`) : `Below ${up[1].min}`}</small></li>`).join('')}</ol>
      </div>`;
  }

  /** What each step of accuracy means, and what brings the next one. */
  function accuracyLine(state, p, r) {
    const mine = p.teamId === state.userTeamId;
    const more = mine ? 'Your coaches learn more every day, and a scout speeds it up.' : 'More scouting narrows it down.';
    if (r.level === 4) return p.age >= 30 ? 'Has reached the top of the career.' : 'Certain. How soon it happens depends on minutes, coaching and work habits.';
    if (r.level === 3) return `Your staff are fairly sure. ${more}`;
    if (r.level === 2) return `Your staff have an idea. ${more}`;
    if (r.level === 1) return `Mostly what the media expect. ${more}`;
    return 'Nobody at your club has seen this player. Send a scout.';
  }

  function scoutTools(state, p, r) {
    if (r.level === 4) return '';
    const on = state.scouts.filter(s => s.targetId === p.id);
    const label = on.length ? 'Send another scout' : 'Send a scout';
    return `${on.map(s => GM.ui.tag(`${s.name} is watching`, 'info')).join('')}${on.length < state.scouts.length ? GM.ui.button(label, `GM.actions.scoutProspect('${p.id}')`, on.length ? 'plain' : 'primary') : ''}`;
  }

  function potentialCard(state, p, now) {
    const r = GM.potential.read(state, p);
    const { card, meter } = GM.ui;
    const seen = Math.floor(r.known * 100);
    const mediaLine = r.level && p.age < 27 && r.media !== r.cls ? ` The media see ${r.media.label}.` : '';
    return card('Potential', `
      ${track(p, r, now)}
      <p>${r.level ? `<b>${r.cls.label}, ${GM.potential.span(r.range)}.</b> ${r.cls.note}${mediaLine}` : '<b>Unknown.</b>'}</p>
      <div class="pot-know"><span>${seen}% scouted</span>${meter(seen, 'known')}<p>${accuracyLine(state, p, r)}</p><div class="tools">${scoutTools(state, p, r)}</div></div>
    `, `<span class="pot-acc pot-${r.cls?.id || 'unknown'}">${bars(r.level)}${r.level ? `${r.accuracy.label} accuracy` : 'Not scouted'}</span>`);
  }

  // The FM-style skill web: six groups, one shape.
  function skillWeb(p, exact) {
    const { ATTRIBUTE_GROUPS } = GM.data;
    const groups = GM.core.groupRatings(p);
    const keys = Object.keys(ATTRIBUTE_GROUPS);
    const [cx, cy, R] = [170, 122, 84];
    const at = (i, k) => {
      const a = (Math.PI * 2 * i) / keys.length - Math.PI / 2;
      return [cx + Math.cos(a) * R * k, cy + Math.sin(a) * R * k];
    };
    const ring = k => keys.map((_, i) => at(i, k).map(v => v.toFixed(1)).join(',')).join(' ');
    const reach = v => GM.core.clamp((v - 40) / 59, 0.06, 1);
    const shown = v => (exact ? v : GM.core.letterGrade(v));
    const names = keys.map(k => `${ATTRIBUTE_GROUPS[k]} ${shown(groups[k])}`).join(', ');
    return `
      <svg class="web" viewBox="0 0 340 246" role="img" aria-label="${names}">
        ${[0.25, 0.5, 0.75, 1].map(k => `<polygon points="${ring(k)}" class="web-ring"/>`).join('')}
        ${keys.map((_, i) => `<line x1="${cx}" y1="${cy}" x2="${at(i, 1)[0].toFixed(1)}" y2="${at(i, 1)[1].toFixed(1)}" class="web-ring"/>`).join('')}
        <polygon points="${keys.map((k, i) => at(i, reach(groups[k])).map(v => v.toFixed(1)).join(',')).join(' ')}" class="web-shape"/>
        ${keys.map((k, i) => {
          const [x, y] = at(i, 1);
          const side = Math.abs(x - cx) < 5 ? 'middle' : x > cx ? 'start' : 'end';
          const dx = side === 'start' ? 9 : side === 'end' ? -9 : 0;
          const dy = side === 'middle' ? (y < cy ? -22 : 17) : -1;
          return `<text x="${x + dx}" y="${y + dy}" text-anchor="${side}" class="web-name">${ATTRIBUTE_GROUPS[k].replace(' Scoring', '')}</text><text x="${x + dx}" y="${y + dy + 15}" text-anchor="${side}" class="web-value">${shown(groups[k])}</text>`;
        }).join('')}
      </svg>`;
  }

  function reportCard(state, p, exact) {
    const { pros, cons, fit } = GM.core.reportOn(state, p, exact);
    const list = (items, tone, none) => (items.length ? `<ul class="points ${tone}">${items.map(t => `<li>${t}</li>`).join('')}</ul>` : `<p class="note">${none}</p>`);
    return GM.ui.card('Staff report', `
      <p>${fit}</p>
      <div class="pros-cons">
        <div><h4>Strengths</h4>${list(pros, 'good', 'Nothing stands out yet')}</div>
        <div><h4>Worries</h4>${list(cons, 'bad', 'None worth writing down')}</div>
      </div>`);
  }

  Object.assign(GM.ui, { potential, potentialLine, potentialHero, potentialCard, skillWeb, reportCard, potentialBars: bars });
})(window.GM = window.GM || {});
