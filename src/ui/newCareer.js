(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // A new career: pick a club, make the coach, and start. Also the way into the coach editor from anywhere else.

  let plan = null; // { teamId, fog, coach, extra } where extra is null or the two clubs that join, [{ id, nickname }]

  const OWNERS = {
    win_now: 'Wants titles right away, spends more, and loses patience quickly.',
    balanced: 'Wants steady progress and a sound budget.',
    rebuild: 'Gives you time to build with young players, on a smaller budget.'
  };

  function openNew(teamId) {
    plan = { teamId: teamId || GM.core.currentCareer()?.teamId || GM.front.colours(), fog: true, coach: null, extra: null };
    if (!GM.data.TEAM_SEED.some(t => t.id === plan.teamId)) plan.teamId = GM.data.TEAM_SEED[0].id;
    drawClubs();
  }

  const grid = () => GM.ui.clubGrid(GM.data.TEAM_SEED, id => `GM.front.pickClub('${id}')`);

  // ---- adding two clubs before the first game

  const city = id => GM.data.EXPANSION_CITIES.find(c => c.id === id);
  const extraNames = () => plan.extra.map(x => `${city(x.id).city} ${GM.core.escapeHtml(x.nickname.trim() || city(x.id).nickname)}`);

  function expansion() {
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
      <label class="switch"><input type="checkbox" ${plan.extra ? 'checked' : ''} onchange="GM.front.setExpansion(this.checked)" /><i></i><span><b>Add two new clubs</b><small>${plan.extra ? `The league starts with ${total}. They pick players in an expansion draft, and you can lose one.` : `The league starts with the NBA’s ${GM.data.TEAM_SEED.length}. You can also add clubs later.`}</small></span></label>
      ${rows ? `<div class="new-clubs">${rows}</div>` : ''}`;
  }

  function drawExpansion() {
    document.getElementById('picker-expansion').innerHTML = expansion();
  }

  function setExpansion(on) {
    plan.extra = on ? GM.data.EXPANSION_CITIES.slice(0, GM.data.EXPANSION.CLUBS_AT_ONCE).map(c => ({ id: c.id, nickname: c.nickname })) : null;
    drawExpansion();
    document.querySelector('#picker-expansion .switch input').focus();
  }

  function setCity(i, id) {
    plan.extra[i] = { id, nickname: city(id).nickname };
    drawExpansion();
  }

  const setNickname = (i, text) => { plan.extra[i].nickname = text.replace(/[<>&"'`]/g, ''); };

  function about() {
    const t = GM.data.TEAM_SEED.find(x => x.id === plan.teamId);
    const owner = GM.data.OWNER_ARCHETYPES[t.ownerType];
    const { row, meter } = GM.ui;
    return `
      <span class="front-ghost" aria-hidden="true">${t.short}</span>
      <div class="picker-about">
      <h2>${t.name}</h2>
      <p>${t.conf}ern Conference, ${t.div} Division</p>
      <div class="about-rows">
        <div class="gauge"><span><b>Prestige</b><small class="under">How the league sees the club</small></span><b class="fig">${t.prestige}</b>${meter(t.prestige)}</div>
        ${row(`<b>${owner.label}</b><small class="under">${OWNERS[t.ownerType]}</small>`)}
        ${row('G League side', t.gName)}
      </div>
      <div id="picker-expansion">${expansion()}</div>
      <label class="switch"><input type="checkbox" ${plan.fog ? 'checked' : ''} onchange="GM.front.setFog(this.checked)" /><i></i><span><b>Scout to see ratings</b><small>Other clubs’ players and prospects stay partly hidden until your scouts have watched them.</small></span></label>
      </div>
      <button class="btn btn-primary btn-big" onclick="GM.front.toCoach()"><span>Make your coach</span></button>`;
  }

  function mark() {
    document.querySelectorAll('#front .club-tile').forEach(b => {
      const mine = b.getAttribute('onclick').includes(`'${plan.teamId}'`);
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
      rows: [...GM.coachEditor.summary(coach), ['Scouting', plan.fog ? 'Ratings start hidden' : 'Every rating is shown'], ...(plan.extra ? [['New clubs', GM.core.listOf(extraNames())]] : [])],
      yes: 'Start career',
      no: 'Not yet',
      onYes: () => begin(coach, team)
    });
  }

  async function begin(coach, team) {
    let result = null;
    const league = plan.extra ? () => GM.sim.expandLeague(plan.extra) : null;
    GM.core.rememberCoach(coach);
    await GM.front.load(team.name, [
      [plan.extra ? 'Holding the expansion draft' : 'Filling the rosters', async () => { result = await GM.core.beginCareer({ coach, teamId: team.id, fog: plan.fog, league }); }],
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

  Object.assign(GM.front, { openNew, pickClub, setFog, setExpansion, setCity, setNickname, toCoach, openCoach });
})(window.GM = window.GM || {});
