(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  let idCounter = 1000;

  function nextId() {
    idCounter += 1;
    return `id_${idCounter}_${Math.random().toString(36).slice(2, 6)}`;
  }

  function clamp(v, lo = 40, hi = 99) {
    return Math.max(lo, Math.min(hi, v));
  }

  function avg(arr) {
    return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
  }

  const pick = list => list[Math.floor(Math.random() * list.length)];

  /** A country, weighted by how many NBA players come from there. `usa` overrides the American share (0 to 1). */
  function randNation(usa = GM.data.NAMES.USA.share / 100) {
    if (Math.random() < usa) return 'USA';
    const abroad = Object.keys(GM.data.NAMES).filter(code => code !== 'USA');
    let roll = Math.random() * abroad.reduce((sum, code) => sum + GM.data.NAMES[code].share, 0);
    return abroad.find(code => (roll -= GM.data.NAMES[code].share) < 0) || abroad[0];
  }

  // Names given out since the game opened, so two people never share one.
  const given = new Set();
  const recentFirst = [];
  const recentLast = [];
  const RECENT_FIRST_CAP = 20;
  const RECENT_LAST_CAP = 28;

  function nameTaken(name) {
    if (given.has(name)) return true;
    const state = GM.core.peekState && GM.core.peekState();
    if (!state) return false;
    if ([...state.players, ...(state.draftClass || []), ...(state.worldProPlayers || []), ...(state.hallOfFame || [])].some(p => p && p.name === name)) return true;
    if (Array.isArray(state.draftHistory) && state.draftHistory.some(cls => Array.isArray(cls?.picks) && cls.picks.some(pk => pk && (pk.name === name || pk.playerName === name)))) return true;
    return false;
  }

  const surname = name => name.split(' ').slice(1).join(' ');
  const firstName = name => name.split(' ')[0];

  /** A full name that fits the country and that nobody else in the league/history has. Nor does he share a surname with `teammates`. */
  function randName(nationality = randNation(), teammates = []) {
    const pool = GM.data.NAMES[nationality] || GM.data.NAMES.USA;
    let name;
    for (let tries = 0; tries < 45; tries++) {
      const f = pick(pool.first);
      const l = pick(pool.last);
      name = `${f} ${l}`;
      const taken = nameTaken(name) || teammates.some(other => surname(other) === l);
      const hotStreak = tries < 32 && (recentFirst.includes(f) || recentLast.includes(l));
      if (!taken && !hotStreak) break;
    }
    if (given.size > 15000) {
      let drop = 3000;
      for (const old of given) {
        given.delete(old);
        if (--drop <= 0) break;
      }
    }
    given.add(name);
    recentFirst.push(firstName(name));
    if (recentFirst.length > RECENT_FIRST_CAP) recentFirst.shift();
    recentLast.push(surname(name));
    if (recentLast.length > RECENT_LAST_CAP) recentLast.shift();
    return name;
  }

  // Nicknames of more than one word, so "Trail Blazers" does not become "Blazers".
  const LONG_NICKNAMES = ['Trail Blazers'];

  /** The club without its city: "Celtics", "Trail Blazers". */
  function nickname(team) {
    return team.nickname || LONG_NICKNAMES.find(n => team.name.endsWith(n)) || team.name.split(' ').pop();
  }

  /** "1st", "2nd", "3rd", "11th". */
  function ordinal(n) {
    const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
    return `${n}${tail}`;
  }

  /** "1 day", "3 days". */
  function plural(n, word) {
    return `${n} ${word}${n === 1 ? '' : 's'}`;
  }

  /** "2026-27" for any season of this career, the current one by default. */
  function seasonName(season) {
    const state = GM.core.getState();
    const ends = state.year - (state.season - (season || state.season));
    return `${ends - 1}-${String(ends % 100).padStart(2, '0')}`;
  }

  function sampleHeightCm(pos) {
    const { POS_HEIGHT_RANGES } = GM.data;
    const [lo, hi] = POS_HEIGHT_RANGES[pos] || [198, 208];
    return Math.round(lo + Math.random() * (hi - lo));
  }

  function formatHeight(cm) {
    const val = Number(cm) || 201;
    const totalInches = Math.round(val / 2.54);
    const ft = Math.floor(totalInches / 12);
    const inch = totalInches % 12;
    return `${ft}'${inch}" (${val} cm)`;
  }

  Object.assign(GM.core, {
    nextId,
    clamp,
    avg,
    randNation,
    randName,
    nickname,
    ordinal,
    plural,
    seasonName,
    sampleHeightCm,
    formatHeight
  });
})(window.GM = window.GM || {});
