(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  // Unversioned careers are schema 0. Bump SCHEMA_VERSION when a named step
  // below has to rewrite stored data, and keep ensurePlayer / ensureTeam last.
  const SCHEMA_VERSION = 3;
  const HIGH_KEYS = ['pts', 'reb', 'ast', 'stl', 'blk', 'tpm'];

  function defaultMatchPlan() {
    return {
      crashBoards: 'Balanced',
      threeVolume: 'Balanced',
      defIntensity: 'Balanced',
      restStars: false
    };
  }

  function wageBudgetFor(team, payroll) {
    const { OWNER_ARCHETYPES } = GM.data;
    const mult = OWNER_ARCHETYPES[team.ownerType]?.budgetMult || 1;
    const seeded = Math.round((team.salary || 155) * mult);
    return Math.max(seeded, Math.round((payroll || 0) + 12));
  }

  function emptyHighs() {
    return { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tpm: 0 };
  }

  function ensureHighs(value) {
    const highs = value && typeof value === 'object' ? value : emptyHighs();
    HIGH_KEYS.forEach(key => {
      if (highs[key] == null) highs[key] = 0;
    });
    return highs;
  }

  function allPlayers(state) {
    return [...(state.players || []), ...(state.worldProPlayers || []), ...(state.draftClass || [])];
  }

  function fillPlayerHighs(p) {
    p.gameHighs = ensureHighs(p.gameHighs);
    p.seasonHighs = ensureHighs(p.seasonHighs);
  }

  function ensurePlayer(p, opts = {}) {
    if (p.form == null) p.form = 74;
    if (p.fitness == null) p.fitness = 92;
    if (p.contractYears == null) p.contractYears = p.isProspect || p.league === 'DRAFT' ? 0 : 2;
    if (p.scoutKnowledge == null) p.scoutKnowledge = p.scouted ? 100 : 0;
    if (p.reSignedThisOffseason == null) p.reSignedThisOffseason = false;
    if (p.buckets && !p.bornPos) p.bornPos = p.pos;
    if (p.buckets && p.pos2 === undefined && GM.core.secondaryPos) p.pos2 = GM.core.secondaryPos(p);
    fillPlayerHighs(p);
    if (opts.ownRoster) {
      p.scouted = true;
      p.scoutKnowledge = 100;
    }
  }

  function ensureTeam(team, players) {
    const { CRASH_BOARDS, THREE_VOLUME, DEF_INTENSITY } = GM.data;
    team.tactics = team.tactics || { offense: 'Motion 2K', defense: 'Drop Coverage', pace: 100 };
    team.tactics.matchPlan = team.tactics.matchPlan || defaultMatchPlan();
    if (!CRASH_BOARDS.includes(team.tactics.matchPlan.crashBoards)) team.tactics.matchPlan.crashBoards = 'Balanced';
    if (!THREE_VOLUME.includes(team.tactics.matchPlan.threeVolume)) team.tactics.matchPlan.threeVolume = 'Balanced';
    if (!DEF_INTENSITY.includes(team.tactics.matchPlan.defIntensity)) team.tactics.matchPlan.defIntensity = 'Balanced';
    if (team.tactics.matchPlan.restStars == null) team.tactics.matchPlan.restStars = false;
    if (!Array.isArray(team.tactics.rotation)) team.tactics.rotation = [];
    if (GM.core.ensurePlaybook) GM.core.ensurePlaybook(team);

    const payroll = Math.round(
      (players || []).filter(p => p.teamId === team.id && (p.league === 'NBA' || (p.league === 'GLEAGUE' && !p.twoWay))).reduce((sum, p) => sum + (p.salary || 0), 0)
    );
    if (!team.finances) {
      team.finances = {
        cash: Number((32 + (team.prestige || 80) * 0.35).toFixed(1)),
        wageBudget: wageBudgetFor(team, payroll),
        incomeYtd: 0,
        expenseYtd: 0,
        ledger: []
      };
    } else {
      if (team.finances.cash == null) team.finances.cash = 40;
      if (team.finances.wageBudget == null) team.finances.wageBudget = wageBudgetFor(team, payroll);
      if (team.finances.incomeYtd == null) team.finances.incomeYtd = 0;
      if (team.finances.expenseYtd == null) team.finances.expenseYtd = 0;
      if (!Array.isArray(team.finances.ledger)) team.finances.ledger = [];
    }
  }

  function defaultBoard(state, team) {
    const winsTarget = GM.sim.winsTarget(state, team);
    return {
      warningSent: false,
      objectives: [
        { id: 'wins', title: `Win ${winsTarget} games`, metric: 'wins', target: winsTarget },
        { id: 'payroll', title: 'Keep payroll inside the salary cap', metric: 'payroll', target: team.finances?.wageBudget || 165 },
        { id: 'chem', title: 'Keep chemistry at 72% or better', metric: 'chemistry', target: 72 },
        { id: 'cash', title: 'Keep operating cash above $8M', metric: 'cash', target: 8 }
      ]
    };
  }

  function applyDefaults(state) {
    const players = state.players || [];
    const extras = [...(state.worldProPlayers || []), ...(state.draftClass || [])];

    players.forEach(p => ensurePlayer(p, { ownRoster: p.teamId === state.userTeamId }));
    extras.forEach(p => ensurePlayer(p));
    GM.core.ensureNumbers(state);

    (state.teams || []).forEach(t => ensureTeam(t, players));

    if (!Array.isArray(state.inbox)) state.inbox = [];
    if (!Array.isArray(state.scoutReports)) state.scoutReports = [];
    if (!state.job) state.job = { status: 'employed', firedDay: null };
    if (!state.board) {
      const ut = (state.teams || []).find(t => t.id === state.userTeamId) || state.teams?.[0];
      state.board = defaultBoard(state, ut || { ownerType: 'balanced', finances: { wageBudget: 165 } });
    }
    if (GM.data.isTestWageMode() && !state.testWages) {
      state.testWages = true;
      GM.sim.setWageBudget(GM.data.TEST_WAGE_BUDGET, state);
    }
    if (!state.ui) state.ui = {};
    if (!state.ui.inboxFilter) state.ui.inboxFilter = 'all';
    if (!state.ui.foTab) state.ui.foTab = 'trade';
    if (!state.ui.calendarSpan) state.ui.calendarSpan = 14;
    if (GM.neural && typeof GM.neural.ensureNet === 'function') GM.neural.ensureNet(state);
    if (GM.newgen) GM.newgen.ensureProspects(state);
    if (GM.interviews) GM.interviews.ensurePress(state);
    delete state.bridgeExport;

    (state.scouts || []).forEach(sc => {
      if (sc.targetId === undefined) sc.targetId = null;
      if (sc.assignmentProgress == null) sc.assignmentProgress = sc.progress || 0;
    });

    if (GM.sim && typeof GM.sim.ensureSchedule === 'function') {
      GM.sim.ensureSchedule(state);
    }
    if (GM.bridge && typeof GM.bridge.applySignalsToNet === 'function') {
      GM.bridge.applySignalsToNet(state);
    }
    if (GM.sim && typeof GM.sim.ensureSystems === 'function') GM.sim.ensureSystems(state);
  }

  // Named steps. `always` steps stay idempotent and still run on a current save,
  // because later play can recreate an eight-club or long-form career in memory.
  const MIGRATE_STEPS = [
    {
      version: 1,
      name: 'short-records',
      always: true,
      apply(state) {
        GM.records.shorten(state);
      }
    },
    {
      version: 2,
      name: 'thirty-club-league',
      always: true,
      apply(state) {
        GM.core.ensureDivisions(state);
        GM.core.completeLeagueOnLoad(state);
      }
    },
    {
      version: 3,
      name: 'player-highs',
      apply(state) {
        allPlayers(state).forEach(fillPlayerHighs);
      }
    },
    {
      version: SCHEMA_VERSION,
      name: 'defaults',
      always: true,
      apply: applyDefaults
    }
  ];

  function schemaOf(state) {
    const version = Number(state.schemaVersion);
    return Number.isFinite(version) && version > 0 ? version : 0;
  }

  function migrateState(state) {
    if (!state) return state;
    const from = schemaOf(state);
    MIGRATE_STEPS.forEach(step => {
      if (step.always || from < step.version) step.apply(state);
    });
    state.schemaVersion = SCHEMA_VERSION;
    return state;
  }

  Object.assign(GM.core, {
    SCHEMA_VERSION,
    MIGRATE_STEPS,
    defaultMatchPlan,
    wageBudgetFor,
    emptyHighs,
    migrateState,
    defaultBoard
  });
})(window.GM = window.GM || {});
