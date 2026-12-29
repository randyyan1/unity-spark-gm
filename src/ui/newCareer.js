(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // FM26-style New Career Choose Team wizard supporting NBA, G League, and Global Pro League.

  let plan = null; // { leagueMode, teamId, globalClubId, fog, coach, extra }

  const OWNERS = {
    win_now: 'Wants titles right away, spends more, and expects immediate contention.',
    balanced: 'Wants steady progress, smart drafting, and a sound budget.',
    rebuild: 'Gives you time to build around young players on a disciplined budget.'
  };

  const EXPECTATION = {
    win_now: 'Title Contenders',
    balanced: 'Playoff Push',
    rebuild: 'Rebuild & Develop'
  };

  function openNew(teamId) {
    plan = {
      leagueMode: 'NBA',
      teamId: teamId || GM.core.currentCareer()?.teamId || GM.front.colours(),
      globalClubId: (GM.data.GLOBAL_CLUBS && GM.data.GLOBAL_CLUBS[0].id) || 'RMA',
      fog: true,
      coach: null,
      extra: null
    };
    if (!GM.data.TEAM_SEED.some(t => t.id === plan.teamId)) plan.teamId = GM.data.TEAM_SEED[0].id;
    drawClubs();
  }

  const city = id => GM.data.EXPANSION_CITIES.find(c => c.id === id);
  const extraNames = () => plan.extra.map(x => `${city(x.id).city} ${GM.core.escapeHtml(x.nickname.trim() || city(x.id).nickname)}`);

  function kitSvg(primary, secondary, label) {
    return `
      <div class="cs-kit">
        <svg viewBox="0 0 64 72" width="48" height="54" aria-label="${label} jersey">
          <path d="M18 6 L24 6 Q32 16 40 6 L46 6 L56 18 L49 26 L46 23 L46 66 L18 66 L18 23 L15 26 L8 18 Z"
            fill="${primary}" stroke="${secondary}" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M24 6 Q32 17 40 6" fill="none" stroke="${secondary}" stroke-width="2.4"/>
          <rect x="24" y="28" width="16" height="4" rx="2" fill="${secondary}" opacity="0.85"/>
          <rect x="27" y="36" width="10" height="14" rx="2" fill="${secondary}" opacity="0.9"/>
        </svg>
        <small>${label}</small>
      </div>`;
  }

  function expansion() {
    if (plan.leagueMode !== 'NBA') return '';
    const { select, input } = GM.ui;
    const total = GM.data.TEAM_SEED.length + GM.data.EXPANSION.CLUBS_AT_ONCE;
    const rows = plan.extra && plan.extra.map((x, i) => {
      const other = plan.extra[1 - i].id;
      const cities = GM.data.EXPANSION_CITIES.filter(c => c.id !== other).sort((a, b) => a.city.localeCompare(b.city)).map(c => [c.id, c.city]);
      return `<div class="new-club" style="${GM.ui.clubVars(x.id, city(x.id).colors)}"><i></i>
        ${select(cities, x.id, `GM.front.setCity(${i}, this.value)`, `aria-label="City of new club ${i + 1}"`)}
        ${input(`new-club-${i}`, x.nickname, `maxlength="${GM.data.EXPANSION.NICKNAME_LENGTH}" autocomplete="off" aria-label="Nickname of new club ${i + 1}" oninput="GM.front.setNickname(${i}, this.value)"`)}</div>`;
    }).join('');
    return `
      <label class="switch"><input type="checkbox" ${plan.extra ? 'checked' : ''} onchange="GM.front.setExpansion(this.checked)" /><i></i><span><b>Add two expansion clubs</b><small>${plan.extra ? `League starts with ${total} teams via expansion draft.` : `Starts with ${GM.data.TEAM_SEED.length} NBA teams.`}</small></span></label>
      ${rows ? `<div class="new-clubs">${rows}</div>` : ''}`;
  }

  function drawExpansion() {
    const box = document.getElementById('picker-expansion');
    if (box) box.innerHTML = expansion();
  }

  function setExpansion(on) {
    plan.extra = on ? GM.data.EXPANSION_CITIES.slice(0, GM.data.EXPANSION.CLUBS_AT_ONCE).map(c => ({ id: c.id, nickname: c.nickname })) : null;
    drawExpansion();
  }

  function setCity(i, id) {
    plan.extra[i] = { id, nickname: city(id).nickname };
    drawExpansion();
  }

  const setNickname = (i, text) => { plan.extra[i].nickname = text.replace(/[<>&"'`]/g, ''); };

  function currentList() {
    if (plan.leagueMode === 'GLOBAL') return GM.data.GLOBAL_CLUBS || [];
    return GM.data.TEAM_SEED;
  }

  function selectedEntry() {
    if (plan.leagueMode === 'GLOBAL') {
      return (GM.data.GLOBAL_CLUBS || []).find(c => c.id === plan.globalClubId) || GM.data.GLOBAL_CLUBS[0];
    }
    return GM.data.TEAM_SEED.find(t => t.id === plan.teamId) || GM.data.TEAM_SEED[0];
  }

  function teamRows() {
    const list = currentList();
    const selId = plan.leagueMode === 'GLOBAL' ? plan.globalClubId : plan.teamId;
    return list.map(t => {
      const on = t.id === selId;
      const displayName = plan.leagueMode === 'GLEAGUE' ? t.gName : t.name;
      const exp = plan.leagueMode === 'GLEAGUE' ? 'Develop & Compete' : (EXPECTATION[t.ownerType] || 'Playoff Push');
      const colors = t.colors || (GM.data.TEAM_COLORS && GM.data.TEAM_COLORS[t.id]) || ['#3b82f6', '#fff'];
      return `
        <button type="button" class="ct-row ${on ? 'on' : ''}" onclick="GM.front.pickClub('${t.id}')" aria-pressed="${on}">
          <span class="ct-radio"><i></i></span>
          <span class="ct-dot" style="background:${colors[0]}"></span>
          <span class="ct-name">${GM.core.escapeHtml(displayName)}</span>
          <span class="ct-exp">${exp}</span>
        </button>`;
    }).join('');
  }

  function about() {
    const t = selectedEntry();
    const isGlobal = plan.leagueMode === 'GLOBAL';
    const isGL = plan.leagueMode === 'GLEAGUE';
    const owner = GM.data.OWNER_ARCHETYPES[t.ownerType] || GM.data.OWNER_ARCHETYPES.balanced;
    const m = isGlobal ? t : (GM.clubSite?.meta ? GM.clubSite.meta(t) : { founded: 1970, arena: `${t.city} Arena`, nickname: t.name, rival: null });
    const colors = t.colors || (GM.data.TEAM_COLORS && GM.data.TEAM_COLORS[t.id]) || ['#0b7a43', '#f4f4f0'];
    const displayName = isGL ? t.gName : t.name;
    const subLine = isGlobal
      ? `${t.city} · ${t.conf} (${t.div})`
      : isGL
        ? `G League Affiliate of ${t.name} · ${t.conf}ern Conference`
        : `${t.city} · ${t.conf}ern Conference (${t.div} Division)`;
    const rival = !isGlobal && m.rival ? GM.data.TEAM_SEED.find(x => x.id === m.rival) : null;
    const culture = t.ownerType === 'win_now'
      ? ['Compete for championships immediately', 'Maintain veteran star power']
      : t.ownerType === 'rebuild'
        ? ['Develop players under 23 with real minutes', 'Build draft capital & cap flexibility']
        : ['Stay competitive while growing young talent', 'Maintain payroll discipline'];

    return `
      <div class="ct-detail">
        <header class="ct-detail-head" style="${GM.ui.clubVars(t.id, colors)}">
          <div class="ct-detail-id">
            <div class="ct-badge" style="background:${colors[0]};color:${colors[1]}">${t.short}</div>
            <div>
              <h2>${GM.core.escapeHtml(displayName)}</h2>
              <p>${GM.core.escapeHtml(subLine)}</p>
            </div>
          </div>
          <div class="ct-head-meta">
            <div><small>Prestige</small><b>${t.prestige}</b></div>
            <div><small>Expectation</small><b>${isGL ? 'Develop & Win' : (EXPECTATION[t.ownerType] || 'Playoff Push')}</b></div>
          </div>
        </header>

        <div class="ct-mid">
          <div class="ct-kits-box">
            <div class="ct-facts-row">
              <div><small>Founded</small><b>${m.founded || 1970}</b></div>
              <div><small>Nickname</small><b>${GM.core.escapeHtml(isGL ? t.gName : (m.nickname || t.name))}</b></div>
            </div>
            <div class="cs-kits">
              ${kitSvg(colors[0], colors[1], 'Home')}
              ${kitSvg('#f1f5f9', colors[0], 'Away')}
              ${kitSvg('#171c24', colors[0], 'Statement')}
            </div>
          </div>
          <div class="ct-culture-box">
            <h5>Franchise Identity</h5>
            <ul>${culture.map(c => `<li>${c}</li>`).join('')}</ul>
            <h5>Ownership Goal</h5>
            <p>${owner.label} — ${OWNERS[t.ownerType] || OWNERS.balanced}</p>
          </div>
        </div>

        <div class="ct-info-grid">
          <div><small>League</small><b>${isGlobal ? t.conf : isGL ? 'NBA G League' : 'NBA'}</b></div>
          <div><small>Arena</small><b>${GM.core.escapeHtml(m.arena || `${t.city} Arena`)}</b></div>
          <div><small>Payroll / Budget</small><b>${isGlobal ? 'Global Cap' : isGL ? 'Affiliate Roster' : `$${t.salary}M`}</b></div>
          <div><small>${isGlobal ? 'Country' : 'Affiliate / Rival'}</small><b>${isGlobal ? (GM.ui.nationLabel ? GM.ui.nationLabel(t.country) : t.country) : rival ? `Rival: ${rival.name}` : t.gName}</b></div>
        </div>

        <div class="ct-options">
          <div id="picker-expansion">${expansion()}</div>
          <label class="switch"><input type="checkbox" ${plan.fog ? 'checked' : ''} onchange="GM.front.setFog(this.checked)" /><i></i><span><b>Scout to see ratings</b><small>Other clubs' players and prospects stay partly hidden until your scouts watch them.</small></span></label>
        </div>

        <div class="ct-foot">
          <button class="btn btn-primary btn-big" onclick="GM.front.toCoach()"><span>Next: Coach Profile &rarr;</span></button>
        </div>
      </div>`;
  }

  function drawClubs() {
    GM.front.show('page', `
      ${GM.front.head('Choose Team', 'Pick your league and club to begin your career.')}
      <div class="ct-shell">
        <div class="ct-left">
          <div class="ct-controls">
            <select aria-label="Choose league" onchange="GM.front.setLeagueMode(this.value)">
              <option value="NBA" ${plan.leagueMode === 'NBA' ? 'selected' : ''}>NBA (30 Teams)</option>
              <option value="GLEAGUE" ${plan.leagueMode === 'GLEAGUE' ? 'selected' : ''}>NBA G League (30 Affiliates)</option>
              <option value="GLOBAL" ${plan.leagueMode === 'GLOBAL' ? 'selected' : ''}>Global Pro League (12 Clubs)</option>
            </select>
            <button type="button" class="btn btn-plain" onclick="GM.front.randomClub()"><span>Random Team</span></button>
          </div>
          <div class="ct-table-head"><span>Team</span><span>Season Goal</span></div>
          <div class="ct-list">${teamRows()}</div>
        </div>
        <div class="ct-right">${about()}</div>
      </div>`, { teamId: plan.teamId, onBack: GM.front.openMenu });
  }

  function setLeagueMode(mode) {
    plan.leagueMode = mode;
    if (mode !== 'NBA') plan.extra = null;
    drawClubs();
  }

  function randomClub() {
    const list = currentList();
    const pick = list[Math.floor(Math.random() * list.length)];
    if (pick) pickClub(pick.id);
  }

  function pickClub(id) {
    if (plan.leagueMode === 'GLOBAL') plan.globalClubId = id;
    else plan.teamId = id;
    if (plan.leagueMode !== 'GLOBAL') GM.front.dress(id);
    const right = document.querySelector('#front .ct-right');
    const list = document.querySelector('#front .ct-list');
    if (right) right.innerHTML = about();
    if (list) list.innerHTML = teamRows();
  }

  const setFog = on => { plan.fog = on; };

  function toCoach() {
    GM.coachEditor.open({
      mode: 'new',
      teamId: plan.teamId,
      draft: plan.coach,
      onBack: draft => {
        plan.coach = draft;
        drawClubs();
      },
      onSave: askStart
    });
  }

  function askStart(coach) {
    plan.coach = coach;
    const entry = selectedEntry();
    const displayName = plan.leagueMode === 'GLEAGUE' ? entry.gName : entry.name;
    GM.ui.confirm({
      title: `Start with ${displayName}?`,
      note: GM.core.currentCareer() ? 'Your current career is kept under Load career.' : '',
      rows: [
        ...GM.coachEditor.summary(coach),
        ['League', plan.leagueMode === 'GLOBAL' ? entry.conf : plan.leagueMode === 'GLEAGUE' ? 'NBA G League' : 'NBA'],
        ['Scouting', plan.fog ? 'Ratings start hidden' : 'Every rating is shown'],
        ...(plan.extra ? [['Expansion clubs', GM.core.listOf(extraNames())]] : [])
      ],
      yes: 'Start career',
      no: 'Not yet',
      onYes: () => begin(coach, entry, displayName)
    });
  }

  async function begin(coach, entry, displayName) {
    let result = null;
    const baseTeamId = plan.leagueMode === 'GLOBAL' ? GM.data.TEAM_SEED[0].id : entry.id;
    const league = plan.extra ? () => GM.sim.expandLeague(plan.extra) : null;
    GM.core.rememberCoach(coach);
    await GM.front.load(displayName, [
      [plan.extra ? 'Holding the expansion draft' : 'Filling the rosters', async () => {
        result = await GM.core.beginCareer({
          coach,
          teamId: baseTeamId,
          fog: plan.fog,
          league,
          leagueMode: plan.leagueMode,
          globalClubId: plan.leagueMode === 'GLOBAL' ? entry.id : null
        });
      }],
      ...GM.front.figures()
    ], baseTeamId);
    if (!result.ok) {
      GM.ui.showToast(result.message);
      return toCoach();
    }
    GM.front.leave();
    return GM.ui.showToast(`Welcome to ${displayName}.`);
  }

  function openCoach(inside = false) {
    const now = GM.core.currentCareer();
    const done = inside ? GM.front.leave : GM.front.openMenu;
    const teamId = now ? (now.between ? null : now.teamId) : GM.front.colours();
    GM.coachEditor.open({
      mode: now ? 'career' : 'menu',
      teamId,
      onBack: done,
      onSave: coach => GM.ui.confirm({
        title: `Save ${GM.core.escapeHtml(coach.name)}?`,
        note: now ? 'Your coach changes everywhere in this career, from the sideline to your profile.' : 'Your coach is ready for your first career.',
        rows: GM.coachEditor.summary(coach),
        yes: 'Save coach',
        no: 'Keep editing',
        onYes: () => {
          GM.core.rememberCoach(coach);
          if (now) GM.sim.updateCoach(coach);
          done();
          GM.ui.showToast(`${coach.name} is saved.`);
        }
      })
    });
  }

  Object.assign(GM.front, { openNew, pickClub, setLeagueMode, randomClub, setFog, setExpansion, setCity, setNickname, toCoach, openCoach });
})(window.GM = window.GM || {});
