(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // Everything before the game itself: the D Studios opening, the loading screen, the main menu, and the pages behind it.
  // It all lives in #front, a layer over the whole window. While it is up, the body has the class in-front.

  const esc = text => GM.core.escapeHtml(text);
  const root = () => document.getElementById('front');
  const wait = ms => new Promise(next => setTimeout(next, ms));
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ARROW = d => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

  let back = null; // what Escape and the Back button do on this page
  let activeCutscene = null;

  function stopCutscene() {
    if (activeCutscene && activeCutscene.dispose) {
      try { activeCutscene.dispose(); } catch {}
    }
    activeCutscene = null;
  }

  /** Puts a page up. `teamId` dresses it in that club's colours. */
  function show(kind, html, { teamId = null, onBack = null } = {}) {
    stopCutscene();
    const el = root();
    document.body.classList.add('in-front');
    GM.ui.closeModal();
    el.className = `front-${kind}`;
    el.dataset.page = kind;
    el.innerHTML = html;
    dress(teamId, kind);
    back = onBack;
    el.scrollTop = 0;
    const first = el.querySelector('[data-first]');
    if (first) first.focus({ preventScroll: true });
    return el;
  }

  /** Puts the page, and the locker room behind it, in a club's colours. */
  function dress(teamId, kind = root().dataset.page) {
    root().style.cssText = teamId ? GM.ui.clubVars(teamId) : '';
    if (kind === 'ident') return;
    if (GM.locker) GM.locker.open(teamId || roomClub(), ['load', 'menu'].includes(kind) ? kind : 'page');
  }

  /** The club whose room it is: the career's, or the club of the day. */
  const roomClub = () => {
    const now = GM.core.currentCareer();
    return now ? now.teamId : colours();
  };

  /** Takes the layer away and shows the career. */
  function leave() {
    stopCutscene();
    document.body.classList.remove('in-front');
    if (GM.locker) GM.locker.close();
    const el = root();
    el.innerHTML = '';
    el.className = '';
    delete el.dataset.page;
    back = null;
    GM.ui.renderAll();
  }

  const goBack = () => back && back();

  /** The head of every page behind the main menu. */
  const head = (title, note = '', side = '') => `
    <header class="front-head">
      <button class="icon-btn" onclick="GM.front.goBack()" aria-label="Back">${ARROW('m15 5-7 7 7 7')}</button>
      <div><h1>${title}</h1>${note ? `<p>${note}</p>` : ''}</div>
      ${side}
    </header>`;

  // ---- the opening ----------------------------------------------------------

  // A basketball drops in, lands against a post, and half of it stays: that is the D.
  const MARK = `
    <svg class="ds-mark" viewBox="0 0 320 340" role="img" aria-label="D Studios">
      <defs>
        <radialGradient id="ds-hide" cx="38%" cy="26%" r="86%"><stop offset="0" stop-color="#ffb066"/><stop offset=".42" stop-color="#ee7a28"/><stop offset="1" stop-color="#9c3d0c"/></radialGradient>
        <linearGradient id="ds-post" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d5d6dc"/></linearGradient>
        <clipPath id="ds-left"><rect x="-140" y="0" width="270" height="340"/></clipPath>
        <clipPath id="ds-right"><rect x="130" y="0" width="190" height="340"/></clipPath>
        <g id="ds-ball">
          <circle cx="130" cy="170" r="140" fill="url(#ds-hide)"/>
          <g fill="none" stroke="#1a0d06" stroke-width="7.5" stroke-linecap="round"><path d="M-10 170H270"/><path d="M130 30V310"/><path d="M233 75C176 118 176 222 233 265"/><path d="M27 75C84 118 84 222 27 265"/></g>
        </g>
      </defs>
      <g class="ds-drop"><g class="ds-half ds-gone" clip-path="url(#ds-left)"><use href="#ds-ball"/></g><g class="ds-half" clip-path="url(#ds-right)"><use href="#ds-ball"/></g></g>
      <rect class="ds-post" x="66" y="30" width="52" height="280" rx="9" fill="url(#ds-post)"/>
    </svg>`;

  /** Plays the studio's name. Resolves when it is over, or as soon as a key or button is pressed. */
  function playIdent() {
    show('ident', `<div class="ds">${MARK}<p class="ds-name" aria-hidden="true">${[...'D STUDIOS'].map((c, i) => `<span style="--n:${i}">${c === ' ' ? '&nbsp;' : c}</span>`).join('')}</p><p class="ds-credits"><span>With work by</span> ${CREDITS.map(c => `<span>${c[2]}</span>`).join(' ')}</p></div>`);
    return new Promise(next => {
      const over = () => {
        window.removeEventListener('keydown', over);
        window.removeEventListener('pointerdown', over);
        clearTimeout(timer);
        root().classList.add('leaving');
        setTimeout(next, 260);
      };
      const timer = setTimeout(over, calm() ? 1300 : 2900);
      window.addEventListener('keydown', over);
      window.addEventListener('pointerdown', over);
    });
  }

  // ---- loading --------------------------------------------------------------

  const TIPS = [
    'Heavy scouting is how late-round picks turn into starters. Send a scout twice before you judge a prospect.',
    'Players remember what you promise them. Check Promises before you make another one.',
    'Coach a match yourself when it matters. The bench listens to what you say in timeouts.',
    'Your G League side is where young players grow. Give them minutes there instead of a seat on your bench.',
    'The board judges you on its plan, not only on wins. Read Club Vision before the trade deadline.',
    'Set your next training week after you look at the calendar. Tired legs get hurt.',
    'A trade partner answers better when the deal fixes a hole in its own rotation.'
  ];

  /** Runs `steps`, each [text, work], behind the loading screen with a safe live arrival cutscene. */
  async function load(title, steps, teamId) {
    const tip = TIPS[Math.floor(Math.random() * TIPS.length)];
    const el = show('load', `
      <div class="front-cutscene" aria-hidden="true"></div>
      <header class="front-bar"><span class="wordmark">Basketball Manager</span><span class="front-bar-note">D Studios</span></header>
      <div class="front-load-main">
        <small class="front-kicker">Live • Pregame Arrivals</small>
        <h1>${title}</h1>
      </div>
      <div class="front-load-foot">
        <article class="front-tile front-tip"><small>Tip from your staff</small><p>${tip}</p></article>
        ${GM.ui.loadBar(steps[0][0], 4)}
      </div>`, { teamId });
    const bgDiv = el.querySelector('.front-cutscene');
    if (bgDiv && !calm() && GM.figure && GM.figure.arrivalCutscene && GM.figure.arrivalCutscene.mount) {
      try {
        activeCutscene = GM.figure.arrivalCutscene.mount(bgDiv, { teamId, title, minimalOverlay: true });
      } catch (err) {
        console.warn('Launch arrival cutscene skipped:', err);
        activeCutscene = null;
      }
    }
    const began = performance.now();
    for (let i = 0; i < steps.length; i++) {
      const [text, work] = steps[i];
      const pct = Math.max(4, (i / steps.length) * 100);
      GM.ui.setLoadBar(root(), text, pct);
      if (activeCutscene && activeCutscene.setProgress) activeCutscene.setProgress(pct, text);
      await wait(16);
      await work();
    }
    GM.ui.setLoadBar(root(), '', 100);
    if (activeCutscene && activeCutscene.setProgress) activeCutscene.setProgress(100, 'Ready');
    const room = GM.locker && GM.locker.isOpen();
    if (room && !calm()) {
      // Out of the arrivals and through the locker room door. The menu waits until the walk is over.
      stopCutscene();
      GM.locker.walkIn();
      await wait(GM.locker.WALK_IN);
      return;
    }
    if (room) GM.locker.walkIn();
    await wait(Math.max(220, 650 - (performance.now() - began)));
    stopCutscene();
  }

  /** The 3D bodies and the coach's clothes, so the menu opens with him standing there. */
  const figures = () => [
    ['Waking up the players', () => GM.figure.load()],
    ['Pressing the coach’s suit', async () => {
      const model = await GM.figure.load();
      if (model) await GM.figure.openWardrobe(model);
    }]
  ];

  async function start() {
    const quick = GM.core.currentCareer();
    if (quick) GM.ui.applyTheme();
    const teamId = quick ? quick.teamId : colours();
    // Kick off heavy asset fetches immediately in parallel with the studio ident instead of waiting 2 seconds.
    if (GM.locker) GM.locker.fonts();
    const preloadModels = GM.figure.load().then(m => (m ? GM.figure.openWardrobe(m).then(() => m) : null)).catch(() => null);
    const early = setTimeout(() => {
      if (GM.locker) GM.locker.open(teamId, 'load');
    }, calm() ? 80 : 900);
    await playIdent();
    clearTimeout(early);
    await load('Basketball Manager', [
      ['Turning on the lights', () => Promise.all([Promise.race([document.fonts.ready, wait(800)]), preloadModels])],
      ['Calling your coach', () => GM.figure.prepare(menuCoach()).catch(err => console.warn('Coach model failed:', err))]
    ], teamId);
    openMenu();
  }

  // ---- main menu ------------------------------------------------------------

  /** With no career yet, the menu wears another club's colours every day. */
  const colours = () => GM.data.TEAM_SEED[Math.floor(Date.now() / 864e5) % GM.data.TEAM_SEED.length].id;

  function when(time) {
    if (!time) return '';
    const then = new Date(time);
    const clock = then.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 864e5);
    return days === 0 ? `today at ${clock}` : days === 1 ? `yesterday at ${clock}` : then.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
  }

  /** When this copy of the game was made, so that two copies can be told apart. scripts/build-assets.js writes it down. */
  function made() {
    const time = window.GM_MADE && new Date(window.GM_MADE);
    return time ? `, ${time.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : '';
  }

  /** The coach to show: the one in the present career, the last one made, or a new face. */
  function menuCoach() {
    const now = GM.core.currentCareer();
    if (now) return GM.core.coachPerson();
    const last = GM.core.lastCoach();
    return { isCoach: true, id: 'coach', name: last ? last.name : '', look: last ? last.look : GM.core.defaultLook(), age: last ? last.age : 44, teamId: colours() };
  }

  const stage = p => `<div class="figure-stage coach-stage">${GM.ui.portrait(p)}<canvas tabindex="0" role="img" aria-label="3D model of ${esc(p.name || 'your coach')}. Drag or use the arrow keys to turn it."></canvas></div>`;

  /** Stands a coach on the stage of the page now up. Resolves to him, or null without 3D. */
  const standCoach = (p, view) => GM.figure.standIn(root().querySelector('.coach-stage'), p, view).catch(err => {
    console.warn('Coach model failed:', err);
    return null;
  });

  function nextUp() {
    const state = GM.core.getState();
    const next = state.job?.status === 'fired' ? null : GM.sim.nextUserMatch(state);
    if (!next) return GM.data.PHASES[state.phaseIndex];
    const home = next.homeId === state.userTeamId;
    return `Next: ${home ? 'vs' : 'at'} ${GM.core.getTeam(home ? next.awayId : next.homeId).name}`;
  }

  function openMenu() {
    const now = GM.core.currentCareer();
    const p = menuCoach();
    const tile = (call, icon, label, note, first) => `<button class="front-tile front-item" onclick="${call}" ${first ? 'data-first' : ''}><i>${ARROW(icon)}</i><b>${label}</b><small>${note}</small></button>`;
    const bar = (call, icon, label) => `<button class="front-bar-btn" onclick="${call}" aria-label="${label}" title="${label}">${ARROW(icon)}</button>`;
    const team = GM.data.TEAM_SEED.find(t => t.id === p.teamId) || (now && GM.core.getTeam(now.teamId));
    const ICON = {
      plus: 'M12 5v14M5 12h14',
      folder: 'M4 7a2 2 0 0 1 2-2h4l2 2.5h6a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z',
      coach: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20c.8-3.7 3.8-5.5 7.5-5.5s6.7 1.8 7.5 5.5',
      gear: 'M4 8h9M17 8h3M4 16h3M11 16h9M15 5.5v5M9 13.5v5',
      exit: 'M14 4H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7M10 12h10M16.5 8.5 20 12l-3.5 3.5'
    };
    show('menu', `
      <header class="front-bar">
        <span class="wordmark">Basketball Manager</span>
        <nav class="front-tabs" aria-label="Main menu sections">
          <button class="on" onclick="GM.front.openMenu()">Home</button>
          ${now ? '<button onclick="GM.front.openCareers()">Careers</button>' : ''}
          <button onclick="GM.front.openCoach()">Coach</button>
          <button onclick="GM.front.openSettings()">Settings</button>
        </nav>
        <span class="front-bar-side">
          ${team ? `<span class="front-club"><i></i>${team.name}</span>` : ''}
          ${window.desktopAPI?.quit ? bar('GM.front.exit()', ICON.exit, 'Exit game') : ''}
        </span>
      </header>
      <section class="front-left front-tiles">
        ${now ? `
          <button class="front-tile front-continue" onclick="GM.front.play()" data-first>
            <small>Continue career</small>
            <b>${now.between ? 'Between jobs' : now.team}</b>
            <span class="front-continue-rows">
              <span><em>Record</em>${now.record}</span>
              <span><em>Season</em>${now.season}, day ${now.day}</span>
              <span><em>Next</em>${nextUp().replace(/^Next: /, '')}</span>
            </span>
            ${now.savedAt ? `<i>Last played ${when(now.savedAt)}</i>` : ''}
          </button>` : `
          <button class="front-tile front-continue" onclick="GM.front.openNew()" data-first>
            <small>Welcome to the locker room</small>
            <b>Start your first career</b>
            <span class="front-continue-rows"><span><em>Step 1</em>Pick a club</span><span><em>Step 2</em>Make your coach</span></span>
          </button>`}
        <nav class="front-items" aria-label="Main menu">
          ${now ? tile('GM.front.openNew()', ICON.plus, 'New career', 'Pick a club, then make your coach') : ''}
          ${now ? tile('GM.front.openCareers()', ICON.folder, 'Load career', 'Every career you have going') : ''}
          ${tile('GM.front.openCoach()', ICON.coach, 'Your coach', 'Face, hair, clothes and coaching')}
          ${tile('GM.front.openSettings()', ICON.gear, 'Settings', 'Text, screen and confirmations')}
        </nav>
        <footer class="front-foot"><b>D Studios</b><span>Version ${GM.data.VERSION}${made()}</span></footer>
      </section>
      <section class="front-coach">
        ${stage(p)}
        ${p.name ? `<div class="nameplate"><small>Head coach</small><b>${esc(p.name === 'You' ? 'Your coach' : p.name)}</b><span>${now ? (now.between ? 'Free agent' : now.team) : 'Ready for a club'}</span></div>` : ''}
      </section>`, { teamId: p.teamId || (now && now.teamId) });
    standCoach(p, 'full');
  }

  function play() {
    const now = GM.core.currentCareer();
    if (!now) return openMenu();
    leave();
  }

  function exit() {
    GM.ui.confirm({ title: 'Exit the game?', note: 'Your career is saved. You can pick it up again from the main menu.', yes: 'Exit', no: 'Keep playing', onYes: () => window.desktopAPI.quit() });
  }

  // ---- careers --------------------------------------------------------------

  async function openCareers() {
    const list = await GM.core.listCareers();
    const now = list.find(c => c.current);
    const line = c => {
      const p = { isCoach: true, id: c.id, name: c.coach.name, look: c.coach.look || GM.core.defaultLook(), age: c.coach.age, teamId: c.teamId };
      return `
        <article class="career ${c.current ? 'on' : ''}" style="${GM.ui.clubVars(c.teamId)}">
          <span class="career-face">${GM.ui.portrait(p)}</span>
          <div><b>${c.team}</b><span>${esc(c.coach.name === 'You' ? 'Your coach' : c.coach.name)}${c.titles ? `, ${c.titles} title${c.titles === 1 ? '' : 's'}` : ''}</span></div>
          <div><b>${c.record}</b><span>${c.season} season, day ${c.day}</span></div>
          <div class="career-when"><b>${c.current ? 'Playing now' : 'Put aside'}</b><span>${c.savedAt ? `Last played ${when(c.savedAt)}` : ''}</span></div>
          <div class="career-go">
            <button class="btn btn-danger" onclick="GM.front.erase('${c.id}')"><span>Delete</span></button>
            <button class="btn btn-primary" onclick="GM.front.${c.current ? 'play()' : `swap('${c.id}')`}" ${c.current ? 'data-first' : ''}><span>${c.current ? 'Continue' : 'Load'}</span></button>
          </div>
        </article>`;
    };
    show('page', `
      ${head('Load career', 'Loading another career puts the present one aside. Nothing is lost.', '<button class="btn btn-plain btn-big" onclick="GM.front.openNew()"><span>New career</span></button>')}
      <div class="careers">${list.map(line).join('') || GM.ui.empty('No careers yet.')}</div>`, { teamId: now ? now.teamId : colours(), onBack: openMenu });
    openCareers.list = list;
  }

  function swap(id) {
    const c = openCareers.list.find(x => x.id === id);
    GM.ui.confirm({
      title: `Load ${c.team}?`,
      note: 'The career you are playing now is kept, and you can load it again from here.',
      rows: [['Coach', esc(c.coach.name === 'You' ? 'Your coach' : c.coach.name)], ['Record', c.record], ['Date', `${c.season} season, day ${c.day}`]],
      yes: 'Load career',
      onYes: async () => {
        let result = null;
        await load(c.team, [['Opening your career', async () => { result = await GM.core.openCareer(id); }], ...figures()], c.teamId);
        if (result.ok) return leave();
        GM.ui.showToast(result.message);
        return openCareers();
      }
    });
  }

  function erase(id) {
    const c = openCareers.list.find(x => x.id === id);
    GM.ui.confirm({
      title: `Delete ${c.team}?`,
      note: 'This erases the career for good. It cannot be undone.',
      rows: [['Record', c.record], ['Date', `${c.season} season, day ${c.day}`]],
      yes: 'Delete career',
      no: 'Keep it',
      tone: 'danger',
      onYes: async () => {
        await GM.core.deleteCareer(id);
        const left = await GM.core.listCareers();
        if (left.length) openCareers();
        else openMenu();
      }
    });
  }

  // ---- settings -------------------------------------------------------------

  const FONTS = [['source', 'Source Sans'], ['lexend', 'Lexend'], ['inter', 'Inter'], ['barlow', 'Barlow']];

  /** Cards for the settings page here and for the game menu inside a career. `again` draws the place that holds them. */
  function settingCards(again) {
    const font = GM.ui.fontNow();
    const full = !!document.fullscreenElement;
    return `
      ${GM.ui.card('Text font', GM.ui.tabBar(font, FONTS, id => `GM.front.setFont('${id}'); ${again}`))}
      ${GM.ui.card('Screen', GM.ui.tabBar(full ? 'full' : 'window', [['window', 'Window'], ['full', 'Full screen']], id => `GM.front.setScreen('${id}').then(() => { ${again} })`))}
      ${GM.core.currentCareer() ? GM.ui.confirmSetting() : ''}`;
  }

  function setFont(id) {
    if (GM.core.hasSave()) {
      GM.core.getState().ui.font = id;
      GM.core.saveState();
    }
    try {
      localStorage.setItem('bm_type', id);
    } catch { /* only the look of the menu */ }
    GM.ui.applyFont(id);
  }

  const setScreen = kind => (kind === 'full' ? document.documentElement.requestFullscreen() : document.fullscreenElement ? document.exitFullscreen() : Promise.resolve()).catch(() => null);

  // Free work the game is built with. The licences of the shot videos and the logo shapes ask for these names.
  // What it is, who made it, and the short name for the opening. Ten24 asks for a credit wherever its scan is used.
  const CREDITS = [
    ['Movement', 'CMU Graphics Lab Motion Capture Database', 'CMU Graphics Lab'],
    ['Shots', 'Frane Erčulj and Erik Štrumbelj, PLOS ONE 2015, CC BY 4.0, adapted', 'Erčulj and Štrumbelj'],
    ['Dunks, blocks and dribbles', 'Anderson Rohr, Free Mocap Pack 09: Basketball', 'Anderson Rohr'],
    ['Footwork', 'Ian Mason, Sebastian Starke and Taku Komura, 100STYLE, CC BY 4.0, adapted', '100STYLE'],
    ['Bodies', 'MakeHuman Community', 'MakeHuman'],
    ['Face, hands and forearms', 'Ten24, 3D scan, ten24.info, adapted', 'Ten24'],
    ['Athletic body shapes', 'NAVER LABS Europe, Anny / MPFB2, Apache 2.0, adapted', 'Anny'],
    ['Logo shapes', 'Lorc, Delapouite and others, game-icons.net, CC BY 3.0, adapted', 'game-icons.net'],
  ];
  const credits = () => GM.ui.card('Credits', CREDITS.map(([what, who]) => `<p><b>${what}</b> ${who}</p>`).join(''));

  function openSettings() {
    show('page', `${head('Settings')}<div class="front-settings">${settingCards('GM.front.openSettings()')}${credits()}</div>`, { teamId: menuCoach().teamId || colours(), onBack: openMenu });
  }

  // ---- keys -----------------------------------------------------------------

  window.addEventListener('keydown', e => {
    if (!document.body.classList.contains('in-front') || GM.ui.confirmOpen()) return;
    if (e.key === 'Escape' && back) {
      e.preventDefault();
      goBack();
      return;
    }
    // The arrows walk through the tiles of the main menu.
    if (root().dataset.page !== 'menu' || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const items = [...root().querySelectorAll('.front-tiles button')];
    const at = items.indexOf(document.activeElement);
    const step = ['ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : -1;
    items[(at + step + items.length) % items.length].focus();
    e.preventDefault();
  });

  GM.front = { start, show, dress, leave, load, figures, head, goBack, openMenu, play, exit, openCareers, swap, erase, openSettings, settingCards, setFont, setScreen, stage, standCoach, colours };
})(window.GM = window.GM || {});
