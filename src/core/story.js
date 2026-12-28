(function (GM) {
  'use strict';

  /**
   * Backstories. Every player has one past out of GM.data.STORY.PASTS, chosen to fit who the player already is, plus a home
   * town, a school or club, and a first NBA club. It is written once and kept in p.story.
   *
   * What a past does (its row of the backstory matrix):
   *   - needs: how much minutes, winning, money, training and treatment count for morale, concerns and contract demands,
   *   - voice: how the player tends to answer the press, and an input of the network's voice head,
   *   - moves: which moves the player takes to, and an input of the network that learns which moves suit whom,
   *   - gear: what the player likes to wear.
   * Needs also move with what the player lives through: whatever goes missing for long starts to matter more.
   */

  const NEEDS = ['minutes', 'winning', 'contract', 'training', 'treatment'];
  const NEED_WEIGHT = 0.5;
  const FELT_RATE = 0.02;
  const KNOWN_FROM = 40; // how well a prospect must be scouted before you hear the whole story

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const data = () => GM.data.STORY;
  const roll = (p, key) => GM.core.hash01(`${p.id}:story:${key}`);
  const pickBy = (p, key, list) => list[Math.floor(roll(p, key) * list.length)];
  const townsOf = p => data().TOWNS[p.nationality] || data().TOWNS.USA;
  const townOf = p => townsOf(p).find(t => t.name === p.story.town) || null;

  // ---- writing one ------------------------------------------------------------------------------

  /** How much of everything in a past's `likes` this player has. 0 is average. */
  function profileOf(p) {
    const q = GM.core.ensurePersonality(p);
    const mean = GM.core.avg(['shooting', 'technical', 'physical', 'iq'].map(k => p.buckets[k]));
    const traits = Object.fromEntries(Object.entries(q).map(([k, v]) => [k, (v - 10.5) / 4]));
    const ratings = Object.fromEntries(Object.entries(p.buckets).map(([k, v]) => [k, clamp((v - mean) / 5, -2, 2)]));
    const curve = p.newgen?.curve;
    return {
      ...traits,
      ...ratings,
      star: p.draft?.slot ? clamp((14 - p.draft.slot) / 12, -1, 1) : clamp((p.overall - 81) / 6, -1, 1.5),
      late: curve === 'late' ? 1 : curve === 'early' ? -1 : 0,
      sleeper: p.arc && p.draft?.slot ? clamp((p.arc.ceiling - p.pa) / 8, -0.6, 1.5) : 0
    };
  }

  function choosePast(p, facts, taken) {
    const profile = profileOf(p);
    const rows = Object.entries(data().PASTS).filter(([id, past]) => (!past.only || facts[past.only]) && facts.stay >= (past.stay || 0) && !(id === 'small_town' && taken.has(facts.town)));
    const weights = rows.map(([, past]) => past.share * Math.exp(0.7 * Object.entries(past.likes).reduce((sum, [k, v]) => sum + v * (profile[k] || 0), 0)));
    let at = roll(p, 'past') * weights.reduce((a, b) => a + b, 0);
    return (rows.find((row, i) => (at -= weights[i]) < 0) || rows[0])[0];
  }

  /** The club that brought a player into the league. Those who were here before the career began often moved since. */
  function firstClub(state, p) {
    if (!p.draft || p.league === 'DRAFT') return null;
    if (p.draft.teamId) return p.draft.teamId;
    const here = p.teamId && p.joinedSeason != null ? state.season - p.joinedSeason : 0;
    if (p.teamId && here >= state.year - p.draft.year - 1) return p.teamId;
    return pickBy(p, 'first club', GM.data.TEAM_SEED.filter(t => t.id !== p.teamId)).id;
  }

  function write(p, state, taken) {
    const { COLLEGES, CLUBS, FOLLOWED } = data();
    const town = pickBy(p, 'town', townsOf(p));
    const home = CLUBS[p.nationality];
    const age = Math.floor(p.age);
    const year = (state && state.year) || GM.data.FIRST_YEAR;
    // The summer the player left school for good, and how old that was.
    const left = p.draft?.year || (p.league === 'DRAFT' ? year : year - 1 - Math.max(0, age - 21));
    const leftAge = clamp(age - (year - left), 18, 22);
    const college = !home || roll(p, 'abroad') * 10 < home.college;
    // The best go to the schools everyone knows. Some of the others do too.
    const star = p.draft?.slot ? p.draft.slot <= 20 : p.overall >= 84;
    const school = college ? pickBy(p, 'school', roll(p, 'big') < (star ? 0.8 : 0.4) ? COLLEGES.big : COLLEGES.small) : pickBy(p, 'school', home.names);
    const facts = { town: town.name, small: town.small, college, abroad: !college, moved: !college && town !== townsOf(p)[0] && !school.includes(town.name), stay: college ? clamp(leftAge - 18, 1, 4) : 9, tall: p.heightCm >= 203, short: p.heightCm <= 191, undrafted: p.league !== 'DRAFT' && !!p.draft && !p.draft.no && age >= 25 };
    const past = choosePast(p, facts, taken);
    const followsHome = town.club && roll(p, 'loyal') < 0.8;
    const story = {
      past,
      town: town.name,
      school,
      years: [left - clamp(leftAge - (college ? 18 : past === 'left_home' ? 14 : 16), 1, 8), left],
      fan: followsHome ? town.club : pickBy(p, 'fan', FOLLOWED)
    };
    const first = state && firstClub(state, p);
    if (first) story.first = first;
    return story;
  }

  /** Small towns that already have their first pro. */
  const takenIn = state => new Set(state ? everyone(state).filter(p => p.story?.past === 'small_town').map(p => p.story.town) : []);

  const everyone = state => [...state.players, ...(state.worldProPlayers || []), ...(state.draftClass || [])];

  /** A player's story, written the first time anyone asks. */
  function of(p) {
    if (!p.story) {
      const state = GM.core.peekState && GM.core.peekState();
      p.story = write(p, state, takenIn(state));
    }
    return p.story;
  }

  /** Gives a story to everyone in a career who has none: new careers, new draft classes and older saves. */
  function ensure(state) {
    const missing = everyone(state).filter(p => !p.story);
    if (!missing.length) return;
    const taken = takenIn(state);
    missing.forEach(p => {
      p.story = write(p, state, taken);
      if (p.story.past === 'small_town') taken.add(p.story.town);
    });
  }

  // ---- words --------------------------------------------------------------------------------------

  const pastOf = p => data().PASTS[of(p).past];

  function fill(text, p) {
    const { SPORTS, SUBJECTS, JUNIOR, CALLINGS } = data();
    const words = { town: of(p).town, school: of(p).school, sport: pickBy(p, 'sport', SPORTS[p.nationality] || SPORTS.other), subject: pickBy(p, 'subject', SUBJECTS), junior: pickBy(p, 'junior', JUNIOR), calling: pickBy(p, 'calling', CALLINGS) };
    return text.replace(/\{(\w+)\}/g, (m, key) => words[key]);
  }

  /** What follows the name in a sentence: "was cut from the school team at 15". */
  const line = p => fill(pastOf(p).is, p);
  const quote = p => fill(pastOf(p).quote, p);

  /** Two sentences for the player's page, and a tip about growth while there is still time to grow. */
  function tell(p) {
    const past = pastOf(p);
    const is = line(p);
    return { label: past.label, text: `${is[0].toUpperCase()}${is.slice(1)}. ${past.then}`, hint: (p.age < 24 && past.hint) || '' };
  }

  /** Who saw it before anyone else did. */
  const believer = p => pastOf(p).who || pickBy(p, 'believer', data().BELIEVERS);

  const schoolYears = p => of(p).years.join(' to ');

  /** Whether your club has heard the whole story. Everyone in the league is an open book. */
  function known(state, p) {
    if (state.fogMode === false || state.players.includes(p)) return true;
    return (p.scoutKnowledge || 0) >= KNOWN_FROM || !!p.newgen?.known.includes('past');
  }

  // ---- ties ---------------------------------------------------------------------------------------

  /** The club from the home town, if the league has one there. */
  function homeClub(p) {
    of(p);
    return townOf(p)?.club || null;
  }

  /** Clubs this player has belonged to before the current one. */
  function formerClubs(p) {
    const { teams } = GM.core.getState();
    const first = (p.draft && p.draft.teamId) || of(p).first;
    const later = GM.records.seasonsOf(p).map(h => (teams.find(t => t.short === h.team) || {}).id);
    return [...new Set([first, ...GM.clubs.spans(p).map(s => s.id), ...later, p.arrived && p.arrived.from])].filter(id => id && id !== p.teamId && teams.some(t => t.id === id));
  }

  /** At the same school or club in the same years. */
  function together(p, x) {
    const [a, b] = [of(p), of(x)];
    return a.school === b.school && Math.min(a.years[1], b.years[1]) > Math.max(a.years[0], b.years[0]);
  }

  /** The people a player knows from before the league, your own players first. */
  function friends(state, p) {
    return state.players
      .filter(x => x !== p && x.teamId && together(p, x))
      .sort((a, b) => (b.teamId === state.userTeamId) - (a.teamId === state.userTeamId) || b.overall - a.overall);
  }

  /** What draws a player to a club, strongest first: { points: 0 to about 1.5, reasons }. */
  function pull(state, p, teamId) {
    const team = GM.core.getTeam(teamId);
    const reasons = [];
    let points = 0;
    if (homeClub(p) === teamId) {
      points += 1;
      reasons.push(`grew up in ${of(p).town.split(',')[0]}`);
    } else if (of(p).fan === teamId) {
      points += 0.6;
      reasons.push(`grew up supporting the ${GM.core.nickname(team)}`);
    }
    const friend = state.players.find(x => x.teamId === teamId && x !== p && x.league === 'NBA' && together(p, x));
    if (friend) {
      points += 0.4;
      reasons.push(`played with ${friend.name} at ${of(p).school}`);
    }
    return { points, reasons };
  }

  // ---- the matrix ---------------------------------------------------------------------------------

  /** How much more (up to 1) or less (down to -1) each need matters to this player than to others, today. */
  function needs(p) {
    const row = pastOf(p).needs;
    const felt = of(p).felt || {};
    return Object.fromEntries(NEEDS.map(key => [key, clamp((row[key] || 0) + (felt[key] || 0), -1, 1)]));
  }

  /** Happiness factors as this player feels them. */
  function feel(p, factors) {
    const mine = needs(p);
    return Object.fromEntries(Object.entries(factors).map(([key, v]) => [key, v * (1 + NEED_WEIGHT * (mine[key] || 0))]));
  }

  /** A day in the life: what a player goes without starts to matter more, and what is always there is taken for granted. */
  function live(p, factors) {
    const felt = of(p).felt || {};
    const rate = FELT_RATE * GM.playerVoice.learningRate();
    NEEDS.forEach(key => {
      const v = factors[key] || 0;
      const aim = v <= -3 ? 0.4 : v >= 4 ? -0.2 : 0;
      const next = Number(((felt[key] || 0) + (aim - (felt[key] || 0)) * rate).toFixed(3));
      if (Math.abs(next) < 0.03 && !aim) delete felt[key];
      else felt[key] = next;
    });
    if (Object.keys(felt).length) p.story.felt = felt;
    else delete p.story.felt;
  }

  const NEED_WORDS = { minutes: 'playing time', winning: 'winning', contract: 'a secure deal', training: 'getting better', treatment: 'being trusted' };

  /** What matters most to a player, in words. */
  function cares(p) {
    const mine = needs(p);
    return NEEDS.filter(key => mine[key] >= 0.3).sort((a, b) => mine[b] - mine[a]).slice(0, 2).map(key => NEED_WORDS[key]);
  }

  /** The past as numbers, for the network. */
  const features = p => NEEDS.map(key => pastOf(p).needs[key] || 0);
  const voiceLean = (p, tones) => tones.map(t => pastOf(p).voice[t] || 0);
  const moveTaste = (p, kind, id) => pastOf(p).moves[`${kind}.${id}`] || 1;
  /**
   * What the past does to the clothes, for whoever dresses the player: { arm, leg, wrist, band, tint } hold how much likelier
   * each piece is than for others, and shoe says how the player thinks about shoes (see STORY.GEAR).
   */
  const gear = p => data().GEAR[of(p).past] || {};
  const extraYears = p => pastOf(p).years || 0;

  GM.story = { NEEDS, of, ensure, line, quote, tell, schoolYears, believer, known, homeClub, formerClubs, together, friends, pull, needs, feel, live, cares, features, voiceLean, moveTaste, gear, extraYears };
})(window.GM = window.GM || {});
