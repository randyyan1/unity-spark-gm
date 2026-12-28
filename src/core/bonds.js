(function (GM) {
  'use strict';

  /**
   * How people feel about you, from 0 to 100: the reporters, your players, your staff and the owner. Every answer to the
   * press and most of what you do moves one of these, and always through move(), so the screen can say why.
   *   reporter: journalist.relation     player: p.trust     staff: person.bond     owner: team.ownerBond
   * The owner's view of you is not job security (team.ownerPatience). A friend upstairs gives you more time; results decide.
   */

  const { clamp } = GM.core;
  const LOG_MAX = 40;
  const START = { reporter: 50, player: 60, staff: 55, owner: 55 };
  const KEY = { reporter: 'relation', player: 'trust', staff: 'bond', owner: 'ownerBond' };

  // From this value up, the word for it. Below the first line somebody is against you.
  const WORDS = {
    reporter: [[80, 'In your corner', 'good'], [62, 'Likes you', 'good'], [40, 'Neutral', 'slate'], [22, 'Dislikes you', 'warn'], [0, 'Out to get you', 'bad']],
    player: [[82, 'Would do anything for you', 'good'], [68, 'Trusts you', 'good'], [50, 'Fine with you', 'slate'], [34, 'Has doubts', 'warn'], [0, 'Does not trust you', 'bad']],
    staff: [[80, 'Loyal to you', 'good'], [66, 'Enjoys the job', 'good'], [44, 'Settled', 'slate'], [28, 'Unhappy', 'warn'], [0, 'Wants to leave', 'bad']],
    owner: [[80, 'Swears by you', 'good'], [66, 'Likes you', 'good'], [44, 'Watching', 'slate'], [28, 'Has doubts', 'warn'], [0, 'Has had enough', 'bad']]
  };

  const of = (kind, who) => (who[KEY[kind]] == null ? START[kind] : who[KEY[kind]]);

  function word(kind, who) {
    const [, label, tone] = WORDS[kind].find(([min]) => of(kind, who) >= min);
    return { label, tone };
  }

  const today = state => state.season * 1000 + (state.dayOfYear || 0);

  /**
   * Changes how somebody feels about you. `why` is what you did, as a short sentence for the screen; without one it leaves
   * no trace there. The further a view already is from the middle, the harder it moves (`flat` switches that off).
   */
  function move(kind, who, by, why = '', { flat = false } = {}) {
    if (!who || !by) return 0;
    const now = of(kind, who);
    const next = clamp(now + (flat ? by : by * clamp((by > 0 ? 100 - now : now) / 50, 0.1, 1)), 1, 100);
    who[KEY[kind]] = Number(next.toFixed(1));
    if (why) {
      const state = GM.core.getState();
      state.bondLog = [{ k: kind, id: who.id, up: by > 0 ? 1 : 0, why, day: today(state) }, ...(state.bondLog || []).filter(e => e.k !== kind || e.id !== who.id || e.why !== why)].slice(0, LOG_MAX);
    }
    return next - now;
  }

  /** The last thing somebody holds for or against you, or null. */
  const last = (kind, who) => (GM.core.getState().bondLog || []).find(e => e.k === kind && e.id === who.id) || null;

  /** The owner as a person. They get a name the first time you see them. */
  function owner(team) {
    if (!team.ownerName) team.ownerName = GM.core.randName();
    return { id: team.id, name: team.ownerName, type: GM.data.OWNER_ARCHETYPES[team.ownerType] || GM.data.OWNER_ARCHETYPES.balanced };
  }

  const staffOf = team => GM.staff.everyone(team).filter(p => !p.you);
  const allStaff = (by, why, except = null) => staffOf(GM.core.getUserTeam()).filter(p => p !== except).forEach(p => move('staff', p, by, why));
  const boss = (by, why) => move('owner', GM.core.getUserTeam(), by, why);

  // ---- what it is worth ----------------------------------------------------------------------------

  /** Staff who like working for you do it a little better, from -3 to +3 rating points. */
  const effort = person => (person.bond == null ? 0 : clamp(Math.round((person.bond - START.staff) / 14), -3, 3));

  /** What the owner adds to the chance of saying yes, from -0.2 to +0.18. */
  const favour = team => (of('owner', team) - START.owner) * 0.004;

  /** Whether the owner lets a defeat go (1), adds to it (-1) or neither (0). */
  function grace(team, roll = Math.random()) {
    const lean = (of('owner', team) - START.owner) / 100;
    return roll < Math.abs(lean) ? Math.sign(lean) : 0;
  }

  // ---- what reporters write ------------------------------------------------------------------------

  const COLUMN_EVERY = 6;

  /** On a quiet day the reporter with the strongest feelings writes about you. Friends help and enemies hurt. */
  function column(state) {
    const press = state.press;
    if (!press || !press.journalists || !(state.gamesPlayed > 2) || today(state) - (press.wrote || 0) < COLUMN_EVERY) return null;
    const j = press.journalists.filter(x => Math.abs(x.relation - 50) >= 14 && x.id !== press.wroteLast).sort((a, b) => Math.abs(b.relation - 50) - Math.abs(a.relation - 50))[0];
    if (!j) return null;
    press.wrote = today(state);
    press.wroteLast = j.id;
    const team = GM.core.getUserTeam();
    const likes = j.relation > 50;
    const record = `${team.w}-${team.l}`;
    const you = state.manager && state.manager.name && state.manager.name !== 'You' ? state.manager.name : `the ${GM.core.nickname(team)} coach`;
    const lines = GM.data.PRESS.COLUMNS[likes ? (team.w >= team.l ? 'friendUp' : 'friendDown') : team.w >= team.l ? 'enemyUp' : 'enemyDown'];
    const [title, body] = lines[(press.columns || 0) % lines.length].map(t => t.replace(/\{you\}/g, you).replace(/\{record\}/g, record).replace(/\{club\}/g, team.short));
    press.columns = (press.columns || 0) + 1;
    const size = Math.abs(j.relation - 50) >= 30 ? 2 : 1;
    state.fanApproval = clamp(state.fanApproval + (likes ? size : -size), 1, 99);
    boss(likes ? size : -size, likes ? 'Read something good about you' : 'Read something bad about you');
    GM.core.pushSocial({ type: 'mail', author: j.name, tag: 'COLUMN', handle: j.outlet, title, body });
    return { by: j, likes, title };
  }

  /** The end of a day. Feelings fade a little when nothing feeds them. Players have their own clock (dynamicsSim.js). */
  function runDay(state) {
    const fade = (kind, who, rate) => { if (who[KEY[kind]] != null) who[KEY[kind]] = Number((who[KEY[kind]] + (START[kind] - who[KEY[kind]]) * rate).toFixed(1)); };
    const team = GM.core.getUserTeam();
    ((state.press || {}).journalists || []).forEach(j => fade('reporter', j, 0.004));
    staffOf(team).forEach(p => fade('staff', p, 0.006));
    fade('owner', team, 0.004);
    column(state);
  }

  GM.bonds = { START, of, word, move, last, owner, staffOf, allStaff, boss, effort, favour, grace, column, runDay };
})(window.GM = window.GM || {});
