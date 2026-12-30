(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const PER_POST = 2;
  const RETIREMENT = 70;

  const random = n => Math.floor(Math.random() * n);
  const cents = n => Number(n.toFixed(1));

  const staffWage = (rating, post) => cents(Math.max(0.2, (rating - 60) * 0.09 * GM.data.STAFF_POSTS[post].pay));

  function strengthFor(post) {
    const { strengths } = GM.data.STAFF_POSTS[post];
    const list = strengths === 'offense' ? GM.data.OFFENSE_SETS : strengths === 'defense' ? GM.data.DEF_SHELLS : strengths;
    return list ? list[random(list.length)] : '';
  }

  /** Fills in whatever a person is missing, so staff from old saves keep their name, rating and contract. */
  function settleIn(person, post) {
    person.id = person.id || GM.core.nextId();
    person.post = post;
    if (person.age == null) person.age = 34 + random(26);
    if (person.strength == null) person.strength = strengthFor(post);
    if (person.wage == null) person.wage = staffWage(person.rating, post);
    if (person.years == null) person.years = 1 + random(3);
    delete person.specialty;
    return person;
  }

  function makeStaff(post, rating) {
    const nationality = GM.core.randNation();
    return settleIn({ name: GM.core.randName(nationality), nationality, rating }, post);
  }

  /** Two candidates for every job except yours. */
  function buildMarket() {
    return Object.keys(GM.data.STAFF_POSTS)
      .filter(post => post !== 'headCoach')
      .flatMap(post => Array.from({ length: PER_POST }, () => makeStaff(post, 66 + random(27))));
  }

  /** You as head coach. Your own attributes decide how good you are. */
  function youAsCoach(state) {
    const m = state.manager;
    const rating = Math.round(GM.core.clamp(60 + GM.core.avg(Object.values(m?.attrs || { any: 10 })) * 2, 60, 97));
    return { id: 'coach', you: true, post: 'headCoach', name: m?.name || 'You', age: m?.age || 44, rating, strength: '', wage: 0, years: 0 };
  }

  /** You take over the bench. The coach who was there stays as an assistant if that job is free. */
  function takeTheBench(state, team) {
    const old = team.staff.headCoach;
    team.staff.headCoach = youAsCoach(state);
    if (!old || old.you) return;
    const post = ['assistantDefense', 'assistantOffense'].find(p => !team.staff[p]);
    if (post) team.staff[post] = settleIn({ ...old, strength: null }, post);
  }

  function ensureStaff(state) {
    const posts = Object.keys(GM.data.STAFF_POSTS);
    state.teams.forEach((team, i) => {
      const { staff } = team;
      const mine = team.id === state.userTeamId;
      team.crew = team.crew || [];
      // Jobs that had another name in older saves.
      [['assistant', 'assistantOffense'], ['analyst', 'gameAnalyst']].forEach(([was, now]) => {
        if (staff[was] && !staff[now]) staff[now] = staff[was];
        delete staff[was];
      });
      if (mine) takeTheBench(state, team);
      else if (staff.headCoach?.you) staff.headCoach = null;
      posts.forEach((post, j) => {
        if (staff[post]?.you) return;
        // Only you can leave a job empty.
        if (!staff[post] && !(mine && team.staffed)) staff[post] = makeStaff(post, 68 + ((i * 3 + j * 5) % 18));
        else if (staff[post]) settleIn(staff[post], post);
      });
      team.staffed = true;
    });
    if (!Array.isArray(state.staffMarket) || state.staffMarket.some(c => !c.post)) state.staffMarket = buildMarket();
    state.duties = state.duties || { training: false, rotation: true, talks: false, scouting: true, renewals: false, gleague: false };
  }

  const staffBill = team => cents(GM.staff.everyone(team).reduce((sum, p) => sum + p.wage, 0));

  const payoffFor = person => cents((person?.wage || 0) * (person?.years || 0) * 0.5);

  /** Puts everyone who shares a job in order, the best one in front. */
  function setPost(team, post, list) {
    const [first, ...rest] = [...list].sort((a, b) => b.rating - a.rating);
    team.crew = team.crew.filter(p => p.post !== post).concat(rest);
    if (first) team.staff[post] = first;
    else delete team.staff[post];
  }

  const without = (list, person) => list.filter(p => p !== person);

  /** What hiring someone would mean: who has to make way, and why it may not be possible. */
  function hiringCheck(team, candidate) {
    const { STAFF_POSTS, MAX_COACHES } = GM.data;
    const def = STAFF_POSTS[candidate.post];
    const now = GM.staff.people(team, candidate.post);
    const replaces = def.max === 1 ? now[0] || null : null;
    const payoff = payoffFor(replaces);
    let problem = '';
    if (now.length >= def.max && !replaces) problem = `You already have ${def.max} ${def.many.toLowerCase()}. Let one go first.`;
    else if (!def.office && !replaces && GM.staff.coaches(team).length >= MAX_COACHES) problem = `You already have ${MAX_COACHES} coaches. Let one go first.`;
    else if (replaces && team.finances.cash - payoff < 5) problem = `Paying off ${replaces.name} costs $${payoff}M, more than the club can spare.`;
    return { replaces, payoff, problem };
  }

  function hireStaff(candidateId) {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const c = state.staffMarket.find(x => x.id === candidateId);
    if (!c) return { ok: false, message: 'That person has taken another job.' };
    const { replaces, payoff, problem } = hiringCheck(team, c);
    if (problem) return { ok: false, message: problem };
    state.staffMarket = without(state.staffMarket, c);
    if (c.rating > (team.prestige || 80) + 4 && Math.random() < 0.5) {
      GM.core.saveState();
      return { ok: false, message: `${c.name} turned you down for a bigger job.` };
    }
    team.finances.cash = Number((team.finances.cash - payoff).toFixed(2));
    const { label } = GM.data.STAFF_POSTS[c.post];
    setPost(team, c.post, [...without(GM.staff.people(team, c.post), replaces), c]);
    if (replaces) GM.bonds.allStaff(-3, `You let ${replaces.name} go`, c);
    GM.core.logDecision('staff', 'hire', { role: c.post, change: c.rating - (replaces?.rating || GM.staff.EMPTY) });
    GM.core.pushInbox({
      category: 'board',
      title: `${c.name} joins the staff`,
      body: `Job: ${label.toLowerCase()}.${replaces ? ` ${replaces.name} leaves with a $${payoff}M pay-off.` : ''}`
    });
    GM.core.saveState();
    return { ok: true, message: `${c.name} joins as ${label.toLowerCase()}.` };
  }

  function letStaffGo(id) {
    const team = GM.core.getUserTeam();
    const person = GM.staff.find(team, id);
    if (!person) return { ok: false, message: 'That person has already left.' };
    const payoff = payoffFor(person);
    if (team.finances.cash - payoff < 5) return { ok: false, message: `Paying off ${person.name} costs $${payoff}M, more than the club can spare.` };
    team.finances.cash = Number((team.finances.cash - payoff).toFixed(2));
    setPost(team, person.post, without(GM.staff.people(team, person.post), person));
    GM.bonds.allStaff(-4, `You let ${person.name} go`);
    GM.core.logDecision('staff', 'release', { role: person.post });
    GM.core.saveState();
    return { ok: true, message: `${person.name} has left.` };
  }

  function sendOnCourse(id) {
    const team = GM.core.getUserTeam();
    const person = GM.staff.find(team, id);
    if (!person) return { ok: false, message: 'That person has already left.' };
    if (person.courseDays) return { ok: false, message: `${person.name} is already on a course.` };
    if (person.rating >= 95) return { ok: false, message: `${person.name} has nothing left to learn.` };
    if (team.finances.cash < 7) return { ok: false, message: 'The club cannot afford the course right now.' };
    team.finances.cash = Number((team.finances.cash - 1).toFixed(2));
    person.courseDays = 28;
    GM.bonds.move('staff', person, 8, 'You paid for their course');
    GM.core.logDecision('staff', 'course', { role: person.post });
    GM.core.saveState();
    return { ok: true, message: `${person.name} starts a 28-day course for $1M.` };
  }

  function ratingNow(p) {
    return p.overall + ((p.form || 74) - 74) * 0.12 + Math.min(0, (p.fitness || 90) - 72) * 0.25;
  }

  const STAFF_MINUTES = [34, 33, 32, 31, 30, 24, 22, 18, 16];
  const staffRank = p => ratingNow(p) + (GM.data.SQUAD_ROLES[p.squadRole || 'rotation']?.rank || 2) * 0.7;

  /** The staff pick minutes: best available first, nudged by what players were promised. */
  function autoRotation(team) {
    const all = GM.core.getTeamPlayers(team.id, 'NBA');
    const roster = all.filter(p => !p.injury).sort((a, b) => staffRank(b) - staffRank(a));
    const injured = all.filter(p => p.injury);
    // Nobody who was promised a role is left short: minutes follow the role, then the total is brought back to 240.
    const wanted = {};
    roster.forEach((p, i) => {
      const role = GM.data.SQUAD_ROLES[p.squadRole || 'rotation']?.minutes || 0;
      wanted[p.id] = Math.min(40, Math.max(STAFF_MINUTES[i] || 0, role > 0 && i < 11 ? role + 1 : 0));
    });
    const called = roster.filter(p => p.calledUp && !wanted[p.id]).slice(0, 2);
    called.forEach(p => { wanted[p.id] = p.overall >= 76 ? 16 : 12; });
    const shared = GM.core.shareOut(wanted, roster.length >= 7 ? called.map(p => p.id) : []);
    team.tactics.starters = [];
    team.tactics.rotation = [
      ...roster.map(p => ({ playerId: p.id, minutes: shared[p.id] || 0 })),
      ...injured.map(p => ({ playerId: p.id, minutes: 0 }))
    ];
    all.forEach(p => { p.targetMpg = p.injury ? 0 : (shared[p.id] || 0); });
  }

  /** Staff adjust rotation minutes when availability changes, preserving custom user picks when rotation duty is off. */
  function adjustRotation(team, { promotedId = null, returnedId = null, addedIds = [] } = {}) {
    if (!team?.tactics) return;
    const state = GM.core.getState();
    const userCustom = Boolean(state && team.id === state.userTeamId && state.duties && !state.duties.rotation && team.tactics.rotation?.length);
    if (!userCustom) {
      if (promotedId) {
        const promoted = GM.core.getTeamPlayers(team.id, 'NBA').find(p => p.id === promotedId);
        if (promoted) promoted.calledUp = true;
      }
      autoRotation(team);
      return;
    }

    const hadStarters = Boolean(team.tactics.starters?.length);
    const depth = GM.core.depthOf(team);
    const rows = [...depth.five, ...depth.bench];
    const healthy = rows.filter(r => !r.p.injury).map(r => r.p).sort((a, b) => staffRank(b) - staffRank(a));
    if (!healthy.length) {
      rows.forEach(r => { r.minutes = 0; });
      GM.core.saveDepth(team, depth);
      return;
    }

    const staffSlot = p => STAFF_MINUTES[healthy.indexOf(p)] || 0;
    rows.forEach(r => { if (r.p.injury) r.minutes = 0; });

    const fixed = [];
    if (promotedId) {
      const r = rows.find(x => x.p.id === promotedId && !x.p.injury);
      if (r) {
        r.p.calledUp = true;
        if (!r.minutes) r.minutes = Math.max(r.p.overall >= 76 ? 16 : 12, staffSlot(r.p));
        fixed.push(r.p.id);
      }
    }

    const returning = [returnedId, ...addedIds].filter(Boolean);
    returning.forEach(id => {
      const r = rows.find(x => x.p.id === id && !x.p.injury);
      if (r && !r.minutes) {
        const want = (hadStarters && depth.five.includes(r)) ? Math.max(28, staffSlot(r.p)) : staffSlot(r.p);
        if (want > 0) r.minutes = want;
      }
    });

    if (returnedId && rows.filter(r => !r.p.injury && r.minutes > 0).length > 9) {
      const extras = depth.bench
        .filter(r => !r.p.injury && r.minutes > 0 && r.minutes <= 16 && !r.p.calledUp && r.p.id !== promotedId && !returning.includes(r.p.id) && healthy.indexOf(r.p) >= 9)
        .sort((a, b) => staffRank(a.p) - staffRank(b.p));
      if (extras[0]) extras[0].minutes = 0;
    }

    const outPos = depth.five.filter(r => r.p.injury).map(r => r.p.pos);
    const wantActive = Math.min(9, healthy.length);
    while (rows.filter(r => !r.p.injury && r.minutes > 0).length < wantActive) {
      const idle = rows
        .filter(r => !r.p.injury && r.minutes === 0)
        .sort((a, b) => ((outPos.includes(b.p.pos) - outPos.includes(a.p.pos)) * 2) + (staffRank(b.p) - staffRank(a.p)))[0];
      if (!idle) break;
      idle.minutes = Math.max(14, staffSlot(idle.p));
    }

    if (hadStarters) {
      depth.five.forEach(r => {
        if (!r.p.injury && r.minutes < 4) r.minutes = Math.max(16, staffSlot(r.p));
      });
    }

    const activeCount = rows.filter(r => !r.p.injury && r.minutes > 0).length;
    const shared = GM.core.shareOut(
      Object.fromEntries(rows.filter(r => !r.p.injury).map(r => [r.p.id, r.minutes])),
      activeCount >= 7 ? fixed : []
    );
    rows.forEach(r => { r.minutes = r.p.injury ? 0 : (shared[r.p.id] || 0); });

    if (hadStarters) {
      depth.five.forEach(r => {
        if (!r.p.injury && r.minutes < 4) {
          const need = 4 - r.minutes;
          const donor = rows
            .filter(x => x !== r && !x.p.injury && x.minutes >= need + 8)
            .sort((a, b) => b.minutes - a.minutes)[0];
          if (donor) {
            donor.minutes -= need;
            r.minutes += need;
          }
        }
      });
    }

    GM.core.saveDepth(team, depth);
    if (!hadStarters) {
      team.tactics.starters = [];
      team.tactics.rotation.sort((a, b) => b.minutes - a.minutes);
    }
  }

  function runDuties(state, everything) {
    const team = GM.core.getUserTeam();
    const on = key => everything || state.duties[key];
    const roster = GM.core.getTeamPlayers(team.id, 'NBA');
    if (on('rotation')) autoRotation(team);
    if (on('training') && state.dayOfYear % 7 === 0) {
      const tired = GM.core.avg(roster.map(p => p.fitness || 90));
      const known = GM.sim.familiarityOf(team);
      GM.sim.setTrainingTemplate(tired < 72 ? 'recovery' : known < 60 ? 'tactical' : 'balanced', team);
    }
    if (on('talks')) {
      state.concerns.filter(c => c.status === 'open').forEach(c => GM.sim.answerConcern(c.id, 'explain', true));
    }
    if (on('scouting')) GM.sim.assignScoutsToRequirements(state);
    if (on('renewals') && state.dayOfYear % 10 === 0) {
      roster
        .filter(p => (p.contractYears || 0) <= 1 && !p.wantsOut && ['rotation', 'sixth', 'prospect'].includes(p.squadRole) && p.age <= 32)
        .slice(0, 1)
        .forEach(p => {
          const ask = GM.sim.contractDemand(p);
          if (ask.salary <= 14) GM.sim.offerContract(p.id, ask.years, ask.salary, { squadRole: p.squadRole, delegated: true });
        });
    }
    if (on('gleague') && state.dayOfYear % 5 === 0) {
      const idle = roster.filter(p => p.age <= 22 && !p.injury && (p.avgMin || 0) < 5).sort((a, b) => a.overall - b.overall)[0];
      if (idle && roster.length > 10) {
        idle.league = 'GLEAGUE';
        idle.squadRole = 'prospect';
        idle.calledUp = false;
        idle.targetMpg = 0;
        adjustRotation(team);
      }
    }
  }

  function backroomAdvice() {
    const team = GM.core.getUserTeam();
    const roster = GM.core.getTeamPlayers(team.id, 'NBA').sort((a, b) => b.overall - a.overall);
    const from = post => GM.staff.voice(team, post).name;
    const tips = [];
    const add = (name, text, label, call) => tips.push({ from: name, text, label, call });

    const gap = GM.sim.squadGap(GM.core.getState());
    if (gap) add(from('scoutLead'), `We only have ${roster.length} players. If you don't sign ${gap} more, we play the next game with fill-ins.`, 'Sign free agents', "GM.actions.setTab('foTab', 'contracts', 'frontoffice')");
    const tired = roster.filter(p => !p.injury && p.fitness < 66);
    if (tired.length >= 2) add(from('trainer'), `${tired.slice(0, 3).map(p => p.name).join(', ')} are running low. A lighter week would cut injury risk.`, 'Switch to a lighter week', "GM.actions.applyTrainingTemplate('recovery')");
    const known = GM.sim.familiarityOf(team);
    if (known < 60) add(from('assistantOffense'), `The squad is only ${Math.round(known)}% familiar with the current offense and defense.`, 'Use a tactical week', "GM.actions.applyTrainingTemplate('tactical')");
    const expiring = roster.filter(p => (p.contractYears || 0) <= 1 && p.overall >= 78 && !p.reSignedThisOffseason && !p.wantsOut)[0];
    if (expiring) add(from('assistantOffense'), `${expiring.name} is in the last year of a deal. We should start talks before other clubs do.`, 'Open talks', `GM.actions.openContractTalks('${expiring.id}')`);
    const bench = roster.slice(5).find(p => (p.form || 74) >= 82 && (p.avgMin || 0) < 20);
    if (bench) add(from('assistantOffense'), `${bench.name} is in great form and only playing ${Math.round(bench.avgMin || 0)} minutes.`, 'Review minutes', "GM.actions.setNav('tactics')");
    const vacant = Object.keys(GM.data.STAFF_POSTS).find(post => !GM.staff.lead(team, post));
    if (vacant) add(from(vacant), `We have no ${GM.data.STAFF_POSTS[vacant].label.toLowerCase()}.`, 'Find one', `GM.actions.openStaffMarket('${vacant}')`);
    const thin = ['PG', 'SG', 'SF', 'PF', 'C'].find(pos => roster.filter(p => p.pos === pos).length < 2);
    if (thin && !gap) add(from('scoutLead'), `We are thin at ${thin}. I can ask other clubs who might fit.`, 'Advertise the need', "GM.actions.setTab('scoutTab', 'requirements', 'scouting')");
    const unhappy = roster.filter(p => p.morale < 58)[0];
    if (unhappy) add(from('assistantDefense'), `${unhappy.name} is ${GM.sim.happinessLabel(unhappy).toLowerCase()} and it could spread.`, 'Open the dressing room', "GM.actions.setTab('staffTab', 'room', 'staff')");
    const youngsters = roster.filter(p => p.age <= 22 && (p.avgMin || 0) < 8);
    if (youngsters.length && !team.training.mentoring.length) add(from('developmentCoach'), `${youngsters[0].name} would benefit from a veteran mentor.`, 'Set up mentoring', "GM.actions.setTab('trainTab', 'mentoring', 'training')");
    if (team.finances.cash > 60 && !(team.projects || []).length) add('Finance desk', `We are holding $${Math.round(team.finances.cash)}M in cash. The board may back a facility upgrade.`, 'See board requests', "GM.actions.setTab('clubTab', 'requests', 'club')");
    return tips;
  }

  function runStaffDay(state) {
    state.teams.forEach(team => {
      GM.staff.everyone(team).forEach(person => {
        if (!person.courseDays) return;
        person.courseDays -= 1;
        if (person.courseDays) return;
        person.rating = Math.min(95, person.rating + 2 + random(2));
        setPost(team, person.post, GM.staff.people(team, person.post));
        if (team.id === state.userTeamId) {
          GM.core.pushInbox({ category: 'board', title: `${person.name} finished a course`, body: `${person.name} is now rated ${person.rating}.` });
        }
      });
    });
    if (state.dayOfYear % 28 === 0) state.staffMarket = buildMarket();
    if (state.job?.status !== 'fired') runDuties(state, state.onHoliday);
  }

  /** A year older. Some retire, the rest sign on for two more years when their deal is up. */
  function rollStaffContracts(state) {
    state.teams.forEach(team => {
      const mine = team.id === state.userTeamId;
      const tell = (title, body) => mine && GM.core.pushInbox({ category: 'contract', title, body });
      const extended = [];
      GM.staff.everyone(team).filter(p => !p.you).forEach(person => {
        const { label } = GM.data.STAFF_POSTS[person.post];
        person.age += 1;
        if (person.age >= RETIREMENT) {
          setPost(team, person.post, without(GM.staff.people(team, person.post), person));
          tell(`${person.name} retires`, `Your ${label.toLowerCase()} leaves at ${person.age}.`);
          return;
        }
        person.years -= 1;
        if (person.years > 0) return;
        if (mine && GM.bonds.of('staff', person) < 28) {
          setPost(team, person.post, without(GM.staff.people(team, person.post), person));
          tell(`${person.name} leaves`, `Your ${label.toLowerCase()} did not want to work with you any longer.`);
          return;
        }
        person.years = 2;
        person.wage = staffWage(person.rating, person.post);
        extended.push(`${person.name} ($${person.wage}M a year)`);
      });
      if (extended.length) tell('Staff contracts extended', `Two more years for ${GM.core.listOf(extended)}.`);
    });
    state.staffMarket = buildMarket();
    ensureStaff(state);
  }

  Object.assign(GM.sim, {
    ensureStaff,
    staffBill,
    payoffFor,
    hiringCheck,
    hireStaff,
    letStaffGo,
    sendOnCourse,
    autoRotation,
    adjustRotation,
    backroomAdvice,
    runStaffDay,
    rollStaffContracts
  });
})(window.GM = window.GM || {});
