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
    return `<span class="pot pot-${r.cls.id}" data-sort="${r.mid.toFixed(1)}" title="${r.accuracy.label} accuracy${r.settled ? '' : ', can still change'}"><b>${r.cls.label}</b><small>${bars(r.level)}<span class="sr">, ${r.accuracy.label.toLowerCase()} accuracy</span></small></span>`;
  }

  /** The class on one line, for cards and small print. */
  function potentialLine(p, r = readOf(p)) {
    if (!r.level) return 'Potential unknown';
    return `<span class="pot-line pot-${r.cls.id}">${r.cls.label} ${bars(r.level)}</span>`;
  }

  /** The large version beside the rating at the top of a player's page. Only the player's own class, never the whole ladder. */
  function potentialHero(p) {
    const r = readOf(p);
    if (!r.level) return '<div class="pot-hero pot-unknown"><small>Potential</small><b>Unknown</b></div>';
    const media = p.age < 27 && r.media !== r.cls ? ` The media see ${r.media.label}.` : '';
    return `<div class="pot-hero pot-${r.cls.id}" title="${r.settled ? '' : 'Can still change until the early to mid 20s.'}${media}"><small>Potential</small><b>${r.cls.label}</b><span>${bars(r.level)}<span class="sr">, ${r.accuracy.label.toLowerCase()} accuracy</span></span>${r.settled ? '' : '<small>Can still change</small>'}</div>`;
  }

  // What a young player's numbers say next to his rating.
  const VERDICTS = {
    above: { label: 'Above the rating', tone: 'good', note: 'Does more than the rating says. That is the best sign of potential there is.' },
    level: { label: 'As rated', tone: '', note: 'Does what the rating says.' },
    below: { label: 'Below the rating', tone: 'warn', note: 'Does less than the rating says, whatever the scouts hope for.' }
  };

  /** The verdict as a second line in a table cell. */
  function numbersLine(state, p) {
    const read = GM.sim.youngNumbers(state, p);
    return read ? `<small><em class="${VERDICTS[read.verdict].tone}">${VERDICTS[read.verdict].label}</em></small>` : '';
  }

  /** What a young player does with his minutes, next to others of his age. */
  function numbersCard(state, p) {
    const read = GM.sim.youngNumbers(state, p);
    if (!read) return '';
    const { label, tone, note } = VERDICTS[read.verdict];
    const facts = read.rows.map(r => `<div><dt>${r.label}</dt><dd>${r.value.toFixed(1)}, No. ${r.place} of ${read.of}</dd></div>`).join('');
    return GM.ui.card('What the numbers say', `<p>${note}</p><dl class="facts">${facts}</dl><p class="note">Per 36 minutes, against ${p.league === 'GLEAGUE' ? 'G League' : 'NBA'} players within two years of the same age.</p>`, GM.ui.tag(label, tone));
  }

  /** The button that sends a scout, until there is nothing left to see. Your own players need none. */
  function scoutButton(state, p) {
    if (p.teamId === state.userTeamId || GM.potential.knowledge(state, p) >= 100) return '';
    const on = state.scouts.filter(s => s.targetId === p.id).length;
    if (on >= state.scouts.length) return '';
    return GM.ui.button(on ? 'Send another scout' : 'Send a scout', `GM.actions.scoutProspect('${p.id}')`);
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

  /** Basketball Half-Court Hot & Impact Zones SVG replacing soccer-style radar/pitch diagrams. */
  function hotZoneCourt(zones, { compact = false, seen = true } = {}) {
    if (!seen || !zones) return GM.ui.empty('Scout this player to map shot and impact zones.');
    const fill = tier => `hz-${tier || 'avg'}`;
    const cell = (z, x, y, textY = y) => `
      <text x="${x}" y="${textY - 4}" text-anchor="middle" class="hz-val">${z.text}</text>
      <text x="${x}" y="${textY + 9}" text-anchor="middle" class="hz-lbl">${z.label}</text>`;
    const cls = compact ? 'hz-svg hz-compact' : 'hz-svg';
    return `
      <div class="hz-wrap">
        <svg class="${cls}" viewBox="0 0 260 178" role="img" aria-label="Half-court hot and impact zones">
          <rect x="2" y="2" width="256" height="174" rx="5" class="hz-floor"/>
          <!-- Above-the-break / Top 3 zone -->
          <path d="M2 108 A128 128 0 0 0 258 108 L258 176 L2 176 Z" class="hz-zone ${fill(zones.pullup3.tier)}"/>
          <!-- Corner 3s -->
          <rect x="2" y="2" width="38" height="108" class="hz-zone ${fill(zones.corner3.tier)}"/>
          <rect x="220" y="2" width="38" height="108" class="hz-zone ${fill(zones.corner3.tier)}"/>
          <!-- Mid-range -->
          <path d="M40 2 L40 108 A128 128 0 0 0 220 108 L220 2 L176 2 L176 86 L84 86 L84 2 Z" class="hz-zone ${fill(zones.mid.tier)}"/>
          <!-- Paint / Post -->
          <rect x="84" y="2" width="92" height="84" class="hz-zone ${fill(zones.paint.tier)}"/>
          <!-- Restricted Rim area -->
          <path d="M104 2 L156 2 L156 24 A26 26 0 0 1 104 24 Z" class="hz-zone ${fill(zones.rim.tier)}"/>
          <!-- Court markings -->
          <line x1="112" y1="14" x2="148" y2="14" class="hz-rim"/>
          <circle cx="130" cy="21" r="6" class="hz-rim-ring"/>
          <rect x="84" y="2" width="92" height="84" class="hz-line"/>
          <path d="M40 2 L40 108 A128 128 0 0 0 220 108 L220 2" class="hz-line"/>
          ${cell(zones.rim, 130, 34, 35)}
          ${cell(zones.paint, 130, 68, 69)}
          ${cell(zones.corner3, 21, 56, 56)}
          ${cell(zones.corner3, 239, 56, 56)}
          ${cell(zones.mid, 63, 108, 108)}
          ${cell(zones.mid, 197, 108, 108)}
          ${cell(zones.pullup3, 130, 148, 149)}
        </svg>
        <div class="hz-pillars">
          ${[zones.playmaking, zones.perimeterD, zones.interiorD].map(z => `<div class="hz-pillar ${fill(z.tier)}"><small>${z.label}</small><b>${z.text}</b></div>`).join('')}
        </div>
      </div>`;
  }

  /** Front-Office Tape & Intel Dossier replacing FM26's grade box + Pros/Cons bullet card. */
  function tapeDossier(state, p, { exact = false, compact = false } = {}) {
    const d = GM.core.dossierOn(state, p, exact);
    const pr = d.projection;
    const sf = d.schemeFit;
    const ci = d.capIntel;
    const conf = bars(pr.confidenceLevel);
    return `
      <div class="dossier ${compact ? 'dossier-compact' : ''}">
        <div class="dossier-grid">
          <div class="dossier-court">${hotZoneCourt(d.zones, { compact, seen: true })}</div>
          <div class="dossier-intel">
            <div class="dos-block">
              <header><small>Floor → Ceiling Projection</small><span>${conf} <em>${pr.confidenceLabel}</em></span></header>
              <div class="dos-track">
                <div><small>Floor</small><b>${pr.floorLabel}</b></div>
                <div><small>Now</small><b>${pr.nowLabel}</b></div>
                <div><small>Ceiling</small><b>${pr.ceilingLabel}</b></div>
              </div>
              <p class="dos-split">${pr.mediaSplit}</p>
            </div>
            <div class="dos-block">
              <header><small>System Fit · ${sf.offense} / ${sf.defense}</small><b class="dos-fit-tag">${sf.label}</b></header>
              <p class="dos-fit-line">${d.fit}${sf.fills.length ? ` <em>Key boost: ${sf.fills.join(', ')}.</em>` : ''}</p>
            </div>
            <div class="dos-block dos-notes">
              <div><small>Tape Strengths</small><p>${d.filmNotes.offense.join(' · ') || 'Needs more film'}</p></div>
              <div><small>Red Flags</small><p>${d.filmNotes.concerns.join(' · ') || 'No major concerns flagged'}</p></div>
            </div>
            <div class="dos-foot">
              <span class="tag tag-${ci.tone}">${ci.verdict}${ci.salary ? ` ($${ci.salary}M vs $${ci.market}M)` : ''}</span>
              ${d.tendencies.slice(0, 2).map(t => `<span class="dos-chip">${t}</span>`).join('')}
            </div>
          </div>
        </div>
      </div>`;
  }

  function reportCard(state, p, exact) {
    return GM.ui.card('Tape & Intel Dossier', tapeDossier(state, p, { exact }));
  }

  Object.assign(GM.ui, { numbersLine, numbersCard, potential, potentialLine, potentialHero, scoutButton, skillWeb, hotZoneCourt, tapeDossier, reportCard, potentialBars: bars });
})(window.GM = window.GM || {});
