(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  const esc = s => GM.core.escapeHtml(s == null ? '' : String(s));

  function wordGrade(val) {
    const n = Number(val) || 65;
    if (n >= 90) return { label: 'Outstanding', cls: 'good' };
    if (n >= 82) return { label: 'Very Good', cls: 'good' };
    if (n >= 74) return { label: 'Good', cls: 'info' };
    if (n >= 66) return { label: 'Competent', cls: '' };
    return { label: 'Average', cls: 'dim' };
  }

  /** Resolves a staff member from any team's staff, scouts, or free-agent staff pool. */
  function findStaff(staffId) {
    const state = GM.core.getState();
    for (const t of (state.teams || [])) {
      if (t.staff) {
        for (const [slot, person] of Object.entries(t.staff)) {
          if (person && (person.id === staffId || `${t.id}:${slot}` === staffId)) {
            return { person, slot, team: t };
          }
        }
      }
      if (t.gm && (t.gm.id === staffId || `${t.id}:gm` === staffId)) {
        return { person: { ...t.gm, id: t.gm.id || `${t.id}:gm`, rating: t.gm.competency || 80 }, slot: 'gm', team: t };
      }
    }
    const scout = (state.scouts || []).find(s => s.id === staffId);
    if (scout) {
      return {
        person: { ...scout, rating: scout.accuracy || 82, role: 'scout' },
        slot: 'scout',
        team: GM.core.getUserTeam()
      };
    }
    const fa = (state.staffMarket || []).find(s => s.id === staffId);
    if (fa) return { person: fa, slot: fa.role || 'assistant', team: null };
    return null;
  }

  const ROLE_LABELS = {
    headCoach: 'Head Coach',
    assistant: 'Assistant Coach',
    offensive: 'Offensive Coordinator',
    defensive: 'Defensive Coordinator',
    development: 'Player Development Coach',
    scout: 'Scout',
    leadScout: 'Director of Scouting',
    trainer: 'Head Athletic Trainer',
    medical: 'Medical Director',
    analytics: 'Director of Analytics',
    gm: 'General Manager'
  };

  function staffAttrs(person, slot) {
    const base = Number(person.rating || person.accuracy || person.skill || 78);
    const seed = person.id || person.name || 'staff';
    const v = (tag, bonus = 0) => GM.core.clamp(Math.round(base + bonus + (GM.core.hash01(`${seed}:${tag}`) - 0.5) * 14), 55, 98);
    const isScout = slot === 'scout' || slot === 'leadScout';
    const isMed = slot === 'medical' || slot === 'trainer';
    const isCoach = !isScout && !isMed;
    return {
      coaching: [
        ['Offensive Schemes', v('off', isCoach ? 4 : -4)],
        ['Defensive Schemes', v('def', isCoach ? 4 : -4)],
        ['Player Development', v('dev', slot === 'development' ? 8 : 2)],
        ['Game Management', v('gmgt', slot === 'headCoach' ? 7 : 0)],
        ['Shooting & Skill Work', v('skill', isCoach ? 3 : -5)]
      ],
      scouting: [
        ['Evaluating Current Ability', v('eva', isScout ? 7 : 0)],
        ['Evaluating Potential', v('evp', isScout ? 8 : -1)],
        ['Draft Prospect Eye', v('drf', isScout ? 6 : -2)],
        ['Analytics & Film Study', v('ana', slot === 'analytics' ? 9 : 2)]
      ],
      medical: [
        ['Injury Prevention', v('inj', isMed ? 9 : -8)],
        ['Rehab & Recovery', v('reh', isMed ? 8 : -8)],
        ['Load Management', v('load', isMed ? 6 : -4)]
      ],
      mental: [
        ['Adaptability', v('ada', 0)],
        ['Determination', v('det', 3)],
        ['Motivating', v('mot', isCoach ? 4 : 0)],
        ['People Management', v('ppl', 2)],
        ['Tactical IQ', v('tiq', isCoach ? 5 : 1)]
      ]
    };
  }

  let activeAttrTab = 'coaching';

  function openStaffModal(staffId, tabOverride) {
    const found = findStaff(staffId);
    if (!found) return GM.ui.showToast('Staff profile unavailable.');
    const { person, slot, team } = found;
    const roleLabel = ROLE_LABELS[slot] || ROLE_LABELS[person.role] || 'Basketball Staff';
    const rating = Math.round(person.rating || person.accuracy || person.skill || 78);
    const age = person.age || (36 + Math.floor(GM.core.hash01(`${person.name}:age`) * 26));
    const nation = person.nationality || 'USA';
    const country = GM.ui.nationLabel ? GM.ui.nationLabel(nation) : nation;
    const salary = person.salary != null ? `$${person.salary}M / yr` : `$${(1.2 + (rating - 70) * 0.14).toFixed(1)}M / yr`;
    const rep = rating >= 88 ? 'Elite' : rating >= 80 ? 'Established' : rating >= 73 ? 'Respected' : 'Emerging';
    const personality = person.personality || (rating >= 85 ? 'Driven & Methodical' : 'Balanced Professional');

    const defaultTab = (slot === 'scout' || slot === 'leadScout') ? 'scouting' : (slot === 'medical' || slot === 'trainer') ? 'medical' : 'coaching';
    const tab = tabOverride || activeAttrTab || defaultTab;
    activeAttrTab = tab;

    const attrs = staffAttrs(person, slot);
    const preferredRoles = [
      ['Head Coach', slot === 'headCoach' ? 100 : slot === 'assistant' ? 78 : 45],
      ['Assistant Coach', slot === 'assistant' || slot === 'headCoach' ? 92 : 60],
      ['Player Development', slot === 'development' || slot === 'assistant' ? 90 : 58],
      ['Lead Scout', slot === 'scout' || slot === 'leadScout' ? 96 : 52],
      ['Analytics Director', slot === 'analytics' ? 96 : 64],
      ['Medical Director', slot === 'medical' || slot === 'trainer' ? 95 : 35]
    ].sort((a, b) => b[1] - a[1]);

    const attrList = rows => rows.map(([label, val]) => {
      const g = wordGrade(val);
      return `<div class="pf-attr-row ${val >= 85 ? 'hi' : val >= 78 ? 'good' : ''}"><span>${esc(label)}</span><span class="st-grade st-g-${g.cls}">${g.label} <small>(${val})</small></span></div>`;
    }).join('');

    const regionKnowledge = [
      [country, 'Complete'],
      [GM.ui.nationLabel ? GM.ui.nationLabel('CAN') : '🇨🇦 Canada', rating >= 82 ? 'Extensive' : 'Good'],
      [GM.ui.nationLabel ? GM.ui.nationLabel('FRA') : '🇫🇷 France', slot === 'scout' ? 'Good' : 'Basic']
    ];

    const years = person.years || 2;
    const history = team
      ? `${GM.core.seasonName(GM.core.getState().season)} · ${team.name} (${roleLabel})`
      : 'Currently available in the staff market';

    GM.ui.showModal(`
      <div class="pf-shell">
        <header class="pf-hero" ${team ? `style="${GM.ui.clubVars(team.id)}"` : ''}>
          <button onclick="GM.actions.closeModal()" class="close pf-close" aria-label="Close">✕</button>
          <div class="pf-id-col">
            <div class="pf-face-wrap st-avatar" ${team ? `style="${GM.ui.clubVars(team.id)}"` : ''}>
              <span>${esc((person.name || 'ST').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase())}</span>
            </div>
            <div class="pf-name-block">
              <div class="pf-name-row">
                <h3>${esc(person.name)}</h3>
                ${GM.ui.tag(roleLabel, 'info')}
              </div>
              <p class="pf-sub">${esc(country)} · ${age} years old · ${esc(personality)}</p>
            </div>
          </div>

          <div class="pf-meta-strip">
            <div class="pf-meta-cell">
              ${team ? `<button class="pf-club-btn" data-ctx-team="${team.id}" onclick="GM.actions.openTeamPage('${team.id}')">${GM.ui.crest(team.id)}<span><b>${esc(team.name)}</b><small>${esc(roleLabel)}</small></span></button>`
                : `<div><b>Free Agent</b><small>Available to hire</small></div>`}
            </div>
            <div class="pf-meta-cell">
              <b>${esc(country)}</b>
              <small>${esc(person.region || 'NBA & International')}</small>
            </div>
            <div class="pf-meta-cell">
              <b>${esc(salary)}</b>
              <small>${GM.core.plural(years, 'year')} remaining</small>
            </div>
            <div class="pf-meta-cell pf-ability-cell">
              <div class="pf-rating-pair">
                <div><small>Staff Rating</small><div>${GM.ui.ovr(rating)}</div></div>
                <div><small>Reputation</small><b>${esc(rep)}</b></div>
              </div>
            </div>
          </div>
        </header>

        <div class="player-body">
          <div class="st-grid">
            <section class="pf-panel">
              <header class="pf-panel-head"><h4>Staff Specialties</h4></header>
              <div class="st-roles">
                ${preferredRoles.map(([r, score], i) => `
                  <div class="st-role-row ${i === 0 ? 'on' : ''}">
                    <span>${esc(r)}</span>
                    <small class="${score >= 85 ? 'good' : ''}">${score >= 85 ? 'Natural' : score >= 65 ? 'Capable' : 'Limited'}</small>
                  </div>`).join('')}
              </div>
            </section>

            <section class="pf-panel">
              <div class="st-attr-tabs">
                ${[['coaching', 'Coaching'], ['scouting', 'Scouting'], ['medical', 'Medical']].map(([id, label]) =>
                  `<button class="btn ${tab === id ? 'btn-primary' : 'btn-plain'}" onclick="GM.ui.openStaffModal('${esc(staffId)}', '${id}')"><span>${label}</span></button>`
                ).join('')}
              </div>
              <div class="st-attr-split">
                <div>
                  <h4 class="pf-col-head">${esc(tab[0].toUpperCase() + tab.slice(1))} Attributes</h4>
                  <div class="pf-attr-list">${attrList(attrs[tab] || attrs.coaching)}</div>
                </div>
                <div>
                  <h4 class="pf-col-head">Mental &amp; Knowledge</h4>
                  <div class="pf-attr-list">${attrList(attrs.mental)}</div>
                </div>
              </div>
            </section>

            <section class="pf-panel">
              <header class="pf-panel-head"><h4>Personality &amp; Knowledge</h4></header>
              <dl class="pf-info-list">
                <div><dt>Personality</dt><dd>${esc(personality)}</dd></div>
                <div><dt>Reputation</dt><dd>${esc(rep)}</dd></div>
                <div><dt>Specialty</dt><dd>${esc(person.specialty || roleLabel)}</dd></div>
              </dl>
              <div class="pf-traits">
                <h5>Regional Coverage</h5>
                <div class="st-know-list">
                  ${regionKnowledge.map(([c, lvl]) => `<div class="st-know-row"><span>${esc(c)}</span><small>${esc(lvl)}</small></div>`).join('')}
                </div>
              </div>
            </section>
          </div>

          <div class="st-bottom">
            <section class="pf-mini">
              <h5>Staff History</h5>
              <small>${esc(history)}</small>
            </section>
            <section class="pf-mini">
              <h5>Relationship</h5>
              <b>${team && team.id === GM.core.getState().userTeamId ? 'Professional' : 'No relationship yet'}</b>
              <small>${team && team.id === GM.core.getState().userTeamId ? 'Works closely with your front office' : 'Opposite sideline'}</small>
            </section>
            <section class="pf-mini">
              <h5>Bio</h5>
              <small>${esc(person.name)} is a ${age}-year-old ${roleLabel.toLowerCase()} known for a ${personality.toLowerCase()} approach${team ? ` with the ${team.name}` : ''}.</small>
            </section>
          </div>
        </div>
      </div>
    `, { key: `staff:${staffId}`, label: person.name, draw: () => openStaffModal(staffId, tab) });
  }

  Object.assign(GM.ui, { openStaffModal, findStaff });
  GM.actions = GM.actions || {};
  GM.actions.openStaffModal = openStaffModal;
})(window.GM = window.GM || {});
