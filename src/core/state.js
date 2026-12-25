(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  const STORAGE_KEY = 'unity_spark_gm_state_v1';

  function createInitialState(userTeamId = 'BOS', difficulty = 'GM Pro', fogMode = true, maxSeasons = 10) {
    const {
      OWNER_ARCHETYPES,
      ARCHETYPES,
      OFFENSE_SETS,
      DEF_SHELLS,
      FIBA_COUNTRIES_INIT,
      TEAM_SEED
    } = GM.data;
    const { nextId, clamp, randName, createPlayer, computeTeamChemistry } = GM.core;

    const teams = TEAM_SEED.map((seed, idx) => ({
      ...seed,
      w: 0,
      l: 0,
      gw: 0,
      gl: 0,
      ptsFor: 0,
      ptsAgainst: 0,
      ownerPatience: clamp(72 + (OWNER_ARCHETYPES[seed.ownerType]?.patienceBonus || 0), 30, 95),
      windowState: seed.ownerType === 'win_now' ? 'Contending' : seed.ownerType === 'rebuild' ? 'Rebuilding' : 'Balanced',
      gm: { name: randName(), competency: clamp(74 + idx * 2, 65, 95) },
      staff: {
        headCoach: { name: randName(), rating: clamp(76 + (idx % 5) * 3, 70, 95), specialty: 'Player Dev' },
        trainer: { name: randName(), rating: clamp(75 + ((idx + 2) % 5) * 3, 70, 94) },
        scoutLead: { name: randName(), rating: clamp(77 + ((idx + 1) % 5) * 3, 70, 95) }
      },
      tactics: {
        offense: OFFENSE_SETS[idx % OFFENSE_SETS.length],
        defense: DEF_SHELLS[idx % DEF_SHELLS.length],
        pace: 99 + (idx % 5)
      }
    }));

    const players = [];
    const positions = ['PG', 'SG', 'SF', 'PF', 'C'];
    const archKeys = Object.keys(ARCHETYPES);
    const natPool = FIBA_COUNTRIES_INIT.map(c => c.code);

    teams.forEach((t, tIdx) => {
      for (let i = 0; i < 10; i++) {
        const pos = positions[i % 5];
        const arch = archKeys[(tIdx + i) % archKeys.length];
        const baseOvr = clamp(t.prestige - 14 + (i < 5 ? 6 : -6) + Math.round((Math.random() - 0.5) * 8), 66, 94);
        players.push(createPlayer({
          teamId: t.id,
          league: 'NBA',
          pos,
          archetype: arch,
          age: 20 + ((tIdx * 3 + i * 2) % 14),
          baseOvr,
          nationality: natPool[(tIdx + i) % natPool.length]
        }));
      }
      for (let g = 0; g < 4; g++) {
        players.push(createPlayer({
          teamId: t.id,
          league: 'GLEAGUE',
          pos: positions[g % 5],
          archetype: archKeys[(g + 1) % archKeys.length],
          age: 19 + (g % 4),
          baseOvr: 67 + g * 2,
          nationality: natPool[(g + tIdx) % natPool.length]
        }));
      }
    });

    const worldProPlayers = Array.from({ length: 16 }, (_, i) =>
      createPlayer({
        teamId: null,
        league: i % 2 === 0 ? 'EuroLeague' : 'NBL / Global',
        pos: positions[i % 5],
        archetype: archKeys[i % archKeys.length],
        age: 21 + (i % 10),
        baseOvr: 74 + (i % 12),
        nationality: natPool[i % natPool.length]
      })
    );

    const draftClass = Array.from({ length: 12 }, (_, i) =>
      createPlayer({
        teamId: null,
        league: 'DRAFT',
        pos: positions[i % 5],
        archetype: archKeys[i % archKeys.length],
        age: i < 4 ? 18 : 19,
        baseOvr: 72 + (i % 8),
        nationality: natPool[(i * 2) % natPool.length],
        isProspect: true
      })
    );

    const scouts = [
      { id: 'sc1', name: randName(), region: 'North America', accuracy: 88, progress: 35 },
      { id: 'sc2', name: randName(), region: 'Europe & FIBA', accuracy: 84, progress: 20 },
      { id: 'sc3', name: randName(), region: 'Global Youth / U19', accuracy: 81, progress: 15 }
    ];

    const ut = teams.find(t => t.id === userTeamId) || teams[0];
    const partner = teams.find(t => t.id !== ut.id) || teams[1];

    const initialState = {
      season: 1,
      year: 2026,
      dayOfYear: 1,
      phaseIndex: 0,
      gamesPlayed: 0,
      maxSeasons,
      difficulty,
      fogMode,
      userTeamId: ut.id,
      teams,
      players,
      worldProPlayers,
      draftClass,
      scouts,
      autoScout: true,
      fibaCountries: JSON.parse(JSON.stringify(FIBA_COUNTRIES_INIT)),
      fibaHistory: [],
      tournamentAwards: {},
      fanApproval: 68,
      mediaRep: 65,
      meetingCooldown: 0,
      pressPending: false,
      promises: [
        { id: nextId(), title: 'Reach 42 Playoffs Wins Pace', target: 42, current: 0, status: 'Active' },
        { id: nextId(), title: 'Maintain 78+ Team Chemistry', target: 78, current: 74, status: 'Active' }
      ],
      socials: [
        {
          id: nextId(),
          type: 'mail',
          author: 'Owner Office',
          tag: 'BOARD',
          title: 'Welcome to the Front Office',
          body: `We expect disciplined roster management, G League call-ups, and strong chemistry for ${ut.name}.`,
          unread: true,
          entityType: 'team',
          entityId: ut.id
        },
        {
          id: nextId(),
          type: 'fan',
          author: `${ut.short} Hoops Pod`,
          handle: `@${ut.short.toLowerCase()}Pod`,
          tag: 'BUZZ',
          body: 'Opening night is here. Excited to see how the new rotations look in the Live 2D Match court.',
          unread: true,
          canReply: true
        }
      ],
      gmCarouselLog: [{ year: 2026, text: `${ut.name} hired you as General Manager (${OWNER_ARCHETYPES[ut.ownerType].label}).` }],
      hallOfFame: [],
      seasonLedger: [],
      playoffs: null,
      trade: { partnerId: partner.id, outIds: [], inIds: [] },
      ui: {
        view: 'home',
        homeSub: 'overview',
        compTab: 'nba',
        squadTab: 'nba',
        socialFilter: 'all',
        foTab: 'trade',
        fibaZone: 'All',
        selectedTeamId: ut.id,
        selectedGTeam: ut.id,
        selectedProLeague: 'euroleague',
        font: 'lexend',
        spacingPlus: false,
        initialized: true
      }
    };

    const initRoster = players.filter(p => p.teamId === ut.id && p.league === 'NBA');
    initialState.promises[1].current = computeTeamChemistry(ut, initRoster).chemistry;
    if (typeof GM.core.migrateState === 'function') GM.core.migrateState(initialState);
    initialState.inbox = initialState.inbox || [];
    initialState.inbox.unshift({
      id: nextId(),
      unread: true,
      day: 1,
      season: 1,
      year: 2026,
      category: 'board',
      title: 'Board expectations posted',
      body: `${ut.name} wants a professional operation: wage discipline, chemistry, and a competitive record.`
    });
    return initialState;
  }

  let currentState = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.teams && parsed.players) return parsed;
      }
    } catch (err) {
      console.warn('Storage load fallback:', err);
    }
    return createInitialState();
  }

  function saveState() {
    try {
      if (currentState) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(currentState));
        if (GM.bridge && typeof GM.bridge.exportSignals === 'function') {
          GM.bridge.exportSignals(currentState);
        }
      }
    } catch (err) {
      console.warn('Storage save skipped:', err);
    }
  }

  function peekState() {
    return currentState;
  }

  function getState() {
    if (!currentState) {
      currentState = loadState();
      if (typeof migrateState === 'function') migrateState(currentState);
    }
    return currentState;
  }

  function setState(nextState) {
    currentState = nextState;
    return currentState;
  }

  function resetState() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (err) {
      console.warn('Storage clear skipped:', err);
    }
    const prev = getState();
    currentState = createInitialState(prev.userTeamId, prev.difficulty, prev.fogMode, prev.maxSeasons);
    if (typeof migrateState === 'function') migrateState(currentState);
    saveState();
    return currentState;
  }

  function getTeam(id) {
    const s = getState();
    return s.teams.find(t => t.id === id) || s.teams[0];
  }

  function getUserTeam() {
    return getTeam(getState().userTeamId);
  }

  function getTeamPlayers(teamId, league = null) {
    return getState().players.filter(p => p.teamId === teamId && (!league || p.league === league));
  }

  function getTeamPayroll(teamId) {
    return Math.round(getTeamPlayers(teamId, 'NBA').reduce((sum, p) => sum + (p.salary || 0), 0));
  }

  function findPlayerById(playerId) {
    const s = getState();
    return [...s.players, ...s.worldProPlayers, ...s.draftClass].find(x => x.id === playerId) || null;
  }

  function getFreeAgents() {
    return getState().players.filter(p => !p.teamId || p.league === 'FA');
  }

  function pushSocial(entry) {
    const s = getState();
    s.socials.unshift({ id: GM.core.nextId(), unread: true, ...entry });
    if (s.socials.length > 60) s.socials.pop();
  }

  Object.assign(GM.core, {
    STORAGE_KEY,
    createInitialState,
    loadState,
    saveState,
    peekState,
    getState,
    setState,
    resetState,
    getTeam,
    getUserTeam,
    getTeamPlayers,
    getTeamPayroll,
    findPlayerById,
    getFreeAgents,
    pushSocial
  });
})(window.GM = window.GM || {});
