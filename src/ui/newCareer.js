(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // A new career: pick a club, make the coach, and start. Also the way into the coach editor from anywhere else.

  let plan = null; // { teamId, fog, coach }

  const OWNERS = {
    win_now: 'Wants titles right away, spends more, and loses patience quickly.',
    balanced: 'Wants steady progress and a sound budget.',
    rebuild: 'Gives you time to build with young players, on a smaller budget.'
  };

  function openNew(teamId) {
    plan = { teamId: teamId || GM.core.currentCareer()?.teamId || GM.front.colours(), fog: true, coach: null };
    if (!GM.data.TEAM_SEED.some(t => t.id === plan.teamId)) plan.teamId = GM.data.TEAM_SEED[0].id;
    drawClubs();
  }

  const clubs = () => [...GM.data.TEAM_SEED].sort((a, b) => a.name.localeCompare(b.name));

  /** The clubs by conference. The league's own grid is used where there is one. */
  function grid() {
    if (GM.ui.clubGrid) return GM.ui.clubGrid(GM.data.TEAM_SEED, id => `GM.front.pickClub('${id}')`, plan.teamId);
    return ['East', 'West'].map(conf => `
      <h3 class="conf">${conf}ern Conference</h3>
      <div class="clubs">${clubs().filter(t => t.conf === conf).map(t => `
        <button class="club-tile" data-club="${t.id}" style="${GM.ui.clubVars(t.id)}" onclick="GM.front.pickClub('${t.id}')"><b>${t.short}</b><span>${t.name}</span></button>`).join('')}</div>`).join('');
  }

  function about() {
    const t = GM.data.TEAM_SEED.find(x => x.id === plan.teamId);
    const owner = GM.data.OWNER_ARCHETYPES[t.ownerType];
    const { row, meter } = GM.ui;
    return `
      <span class="front-ghost" aria-hidden="true">${t.short}</span>
      <h2>${t.name}</h2>
      <p>${t.city}, ${t.conf}ern Conference${t.div ? `, ${t.div}` : ''}</p>
      <div class="about-rows">
        <div class="gauge"><span><b>Prestige</b><small class="under">How the league sees the club</small></span><b class="fig">${t.prestige}</b>${meter(t.prestige)}</div>
        ${row(`<b>${owner.label}</b><small class="under">${OWNERS[t.ownerType]}</small>`)}
        ${row('G League side', t.gName)}
      </div>
      <label class="switch"><input type="checkbox" ${plan.fog ? 'checked' : ''} onchange="GM.front.setFog(this.checked)" /><i></i><span><b>Scout to see ratings</b><small>Other clubs’ players and prospects stay partly hidden until your scouts have watched them.</small></span></label>
      <button class="btn btn-primary btn-big" onclick="GM.front.toCoach()"><span>Make your coach</span></button>`;
  }

  function mark() {
    document.querySelectorAll('#front .club-tile').forEach(b => {
      const mine = (b.dataset.club || (b.getAttribute('onclick') || '').match(/pickClub\('(\w+)'\)/)?.[1]) === plan.teamId;
      b.classList.toggle('on', mine);
      b.setAttribute('aria-pressed', mine);
    });
  }

  function drawClubs() {
    GM.front.show('page', `
      ${GM.front.head('Choose your club', 'You take over before the first game of the season.')}
      <div class="picker"><div class="picker-list">${grid()}</div><aside class="picker-club">${about()}</aside></div>`, { teamId: plan.teamId, onBack: GM.front.openMenu });
    mark();
    document.querySelector('#front .club-tile.on')?.scrollIntoView({ block: 'nearest' });
  }

  function pickClub(id) {
    plan.teamId = id;
    GM.front.dress(id);
    document.querySelector('#front .picker-club').innerHTML = about();
    mark();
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
    const team = GM.data.TEAM_SEED.find(t => t.id === plan.teamId);
    GM.ui.confirm({
      title: `Start with the ${team.name}?`,
      note: GM.core.currentCareer() ? 'The career you have now is kept. You can go back to it under Load career.' : '',
      rows: [...GM.coachEditor.summary(coach), ['Scouting', plan.fog ? 'Ratings start hidden' : 'Every rating is shown']],
      yes: 'Start career',
      no: 'Not yet',
      onYes: () => begin(coach, team)
    });
  }

  async function begin(coach, team) {
    let result = null;
    GM.core.rememberCoach(coach);
    await GM.front.load(team.name, [
      ['Filling the rosters', async () => { result = await GM.core.beginCareer({ coach, teamId: team.id, fog: plan.fog }); }],
      ...GM.front.figures()
    ], team.id);
    if (!result.ok) {
      GM.ui.showToast(result.message);
      return toCoach();
    }
    GM.front.leave();
    return GM.ui.showToast(`Welcome to the ${team.name}.`);
  }

  /** Your coach, from the main menu or from inside the career. */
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

  Object.assign(GM.front, { openNew, pickClub, setFog, toCoach, openCoach });
})(window.GM = window.GM || {});
