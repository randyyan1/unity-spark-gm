(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  const STORAGE_KEY = 'unity_spark_gm_state_v1';

  function createInitialState(userTeamId = 'BOS', difficulty = 'GM Pro', fogMode = true, maxSeasons = 10) {
    const { OWNER_ARCHETYPES, FIBA_COUNTRIES_INIT, TEAM_SEED } = GM.data;
    const { nextId, randName, randNation, archetypeFor, createPlayer, computeTeamChemistry } = GM.core;

    const teams = TEAM_SEED.map(GM.core.createClub);
    const players = teams.flatMap(GM.core.createSquad);
    const positions = ['PG', 'SG', 'SF', 'PF', 'C'];

    const worldProPlayers = Array.from({ length: 16 }, (_, i) =>
      createPlayer({
        teamId: null,
        league: i % 2 === 0 ? 'EuroLeague' : 'NBL / Global',
        pos: positions[i % 5],
        archetype: archetypeFor(positions[i % 5]),
        age: 21 + (i % 10),
        baseOvr: 74 + (i % 12),
        nationality: randNation(0.25)
      })
    );

    // Filled in by GM.sim.ensureDraft once the rest of the world exists.
    const draftClass = [];

    const scouts = [
      { id: 'sc1', name: randName(), region: 'North America', accuracy: 88, progress: 35 },
      { id: 'sc2', name: randName(), region: 'Europe & FIBA', accuracy: 84, progress: 20 },
      { id: 'sc3', name: randName(), region: 'Global Youth / U19', accuracy: 81, progress: 15 }
    ];

    const ut = teams.find(t => t.id === userTeamId) || teams[0];
    const partner = teams.find(t => t.id !== ut.id) || teams[1];

    const wins = GM.sim.winsTarget({ teams, players }, ut) + 1;

    const initialState = {
      season: 1,
      year: GM.data.FIRST_YEAR,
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
        { id: nextId(), title: `Win ${wins} games`, kind: 'wins', target: wins, lift: 3, current: 0, status: 'Active' },
        { id: nextId(), title: 'End the season with chemistry at 78 or better', kind: 'chemistry', target: 78, lift: 3, current: 74, status: 'Active' }
      ],
      socials: [
        {
          id: nextId(),
          type: 'mail',
          author: 'Owner Office',
          tag: 'BOARD',
          title: 'Welcome to the Front Office',
          body: `The ${ut.name} are yours to run. Look after the locker room, use the G League to bring players through, and keep an eye on the board targets on your Home screen.`,
          unread: true,
          entityType: 'team',
          entityId: ut.id
        },
        {
          id: nextId(),
          type: 'fan',
          author: `${ut.city || ut.name.split(' ').slice(0, -1).join(' ')} Hoops Pod`,
          handle: `@${ut.short.toLowerCase()}hoopspod`,
          tag: 'BUZZ',
          body: 'Opening night is here. New front office, same seats. Show us something.',
          unread: true
        }
      ],
      gmCarouselLog: [{ year: GM.data.FIRST_YEAR, text: `${ut.name} hired you as General Manager (${OWNER_ARCHETYPES[ut.ownerType].label}).` }],
      hallOfFame: [],
      seasonLedger: [],
      playoffs: null,
      trade: { partnerId: partner.id, outIds: [], inIds: [] },
      ui: {
        view: 'home',
        compTab: 'nba',
        squadTab: 'nba',
        socialFilter: 'all',
        foTab: 'trade',
        fibaZone: 'All',
        selectedTeamId: ut.id,
        selectedGTeam: ut.id,
        selectedProLeague: 'euroleague',
        font: 'source',
        look: 3,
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
      year: GM.data.FIRST_YEAR,
      category: 'board',
      title: 'Board expectations posted',
      body: `The ${ut.name} want a professional operation: wage discipline, chemistry and a winning record.`
    });
    return initialState;
  }

  let currentState = null;

  function hasSave() {
    try {
      return !!localStorage.getItem(STORAGE_KEY);
    } catch {
      return true;
    }
  }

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
        currentState.savedAt = Date.now();
        GM.core.ensureNumbers(currentState);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(currentState));
        if (GM.bridge && typeof GM.bridge.scheduleExport === 'function') {
          GM.bridge.scheduleExport();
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
      const isNew = !hasSave();
      currentState = loadState();
      GM.core.migrateState(currentState);
      // Otherwise closing the game before the first action would swap the whole league for another one.
      if (isNew) saveState();
    }
    return currentState;
  }

  function setState(nextState) {
    currentState = nextState;
    return currentState;
  }

  /** Forgets the career being played, in memory and on disk. */
  function dropState() {
    currentState = null;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (err) {
      console.warn('Storage clear skipped:', err);
    }
  }

  function resetState() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (err) {
      console.warn('Storage clear skipped:', err);
    }
    const prev = getState();
    currentState = createInitialState(prev.userTeamId, prev.difficulty, prev.fogMode, prev.maxSeasons);
    GM.core.migrateState(currentState);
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
    hasSave,
    dropState,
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
