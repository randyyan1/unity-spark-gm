(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const SPECIALTIES = ['Player Dev', 'Shooting', 'Rim Defense', 'Pace and Space', 'Man Management', 'Set Plays'];
  const MARKET_SIZE = 16;

  function staffWage(rating) {
    return Number(Math.max(0.3, (rating - 60) * 0.09).toFixed(1));
  }

  function makeStaff(rating) {
    return {
      id: GM.core.nextId(),
      name: GM.core.randName(),
      rating,
      specialty: SPECIALTIES[Math.floor(Math.random() * SPECIALTIES.length)],
      wage: staffWage(rating),
      years: 1 + Math.floor(Math.random() * 3)
    };
  }

  function buildMarket() {
    const roles = Object.keys(GM.data.STAFF_ROLES);
    return Array.from({ length: MARKET_SIZE }, (_, i) => ({
      ...makeStaff(66 + Math.floor(Math.random() * 27)),
      role: roles[i % roles.length]
    }));
  }

  function ensureStaff(state) {
    state.teams.forEach((team, i) => {
      Object.keys(GM.data.STAFF_ROLES).forEach((role, j) => {
        const person = team.staff[role];
        if (!person) team.staff[role] = makeStaff(68 + ((i * 3 + j * 5) % 18));
        else if (person.wage == null) {
          person.id = person.id || GM.core.nextId();
          person.wage = staffWage(person.rating);
          person.years = 2;
          person.specialty = person.specialty || SPECIALTIES[(i + j) % SPECIALTIES.length];
        }
      });
    });
    if (!Array.isArray(state.staffMarket)) state.staffMarket = buildMarket();
    state.duties = state.duties || { training: false, rotation: !GM.core.clubOf(state).tactics.rotation?.length, talks: false, scouting: true, renewals: false, gleague: false };
  }

  function staffBill(team) {
    return Number(Object.keys(GM.data.STAFF_ROLES).reduce((s, r) => s + (team.staff[r]?.wage || 0), 0).toFixed(1));
  }

  function hireStaff(candidateId) {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const c = state.staffMarket.find(x => x.id === candidateId);
    if (!c) return { ok: false, message: 'That person has taken another job.' };
    const old = team.staff[c.role];
    const severance = Number(((old?.wage || 0) * (old?.years || 0) * 0.5).toFixed(1));
    if (team.finances.cash - severance < 5) return { ok: false, message: `Paying off ${old.name} costs $${severance}M, more than the club can spare.` };
    if (c.rating > (team.prestige || 80) + 4 && Math.random() < 0.5) {
      state.staffMarket = state.staffMarket.filter(x => x !== c);
      return { ok: false, message: `${c.name} turned you down for a bigger job.` };
    }
    team.finances.cash = Number((team.finances.cash - severance).toFixed(2));
    const { role, ...person } = c;
    team.staff[role] = person;
    state.staffMarket = state.staffMarket.filter(x => x !== c);
    GM.core.logDecision('staff', 'hire', { role, change: person.rating - (old?.rating || 0) });
    GM.core.pushInbox({
      category: 'board',
      title: `${person.name} joins the staff`,
      body: `Your new ${GM.data.STAFF_ROLES[role].label} replaces ${old?.name || 'a vacant post'}. Severance: $${severance}M.`
    });
    GM.core.saveState();
    return { ok: true, message: `${person.name} hired as ${GM.data.STAFF_ROLES[role].label}.` };
  }

  function sendOnCourse(role) {
    const team = GM.core.getUserTeam();
    const person = team.staff[role];
    if (!person) return { ok: false, message: 'Nobody holds that job.' };
    if (person.courseDays) return { ok: false, message: `${person.name} is already on a course.` };
    if (person.rating >= 95) return { ok: false, message: `${person.name} has nothing left to learn.` };
    if (team.finances.cash < 7) return { ok: false, message: 'The club cannot afford the course right now.' };
    team.finances.cash = Number((team.finances.cash - 1).toFixed(2));
    person.courseDays = 28;
    GM.core.logDecision('staff', 'course', { role });
    GM.core.saveState();
    return { ok: true, message: `${person.name} starts a 28-day course for $1M.` };
  }

  function ratingNow(p) {
    return p.overall + ((p.form || 74) - 74) * 0.12 + Math.min(0, (p.fitness || 90) - 72) * 0.25;
  }

  /** Head coach picks minutes: best available first, nudged by what players were promised. */
  function autoRotation(team) {
    const minutes = [34, 33, 32, 31, 30, 24, 22, 18, 16];
    const roster = GM.core.getTeamPlayers(team.id, 'NBA').filter(p => !p.injury);
    const rank = p => ratingNow(p) + (GM.data.SQUAD_ROLES[p.squadRole || 'rotation'].rank * 0.7);
    roster.sort((a, b) => rank(b) - rank(a));
    team.tactics.rotation = roster.map((p, i) => ({ playerId: p.id, minutes: minutes[i] || 0 }));
    roster.forEach((p, i) => { p.targetMpg = minutes[i] || 0; });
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
      }
    }
  }

  function backroomAdvice() {
    const team = GM.core.getUserTeam();
    const roster = GM.core.getTeamPlayers(team.id, 'NBA').sort((a, b) => b.overall - a.overall);
    const s = team.staff;
    const tips = [];
    const add = (from, text, label, call) => tips.push({ from, text, label, call });

    const gap = GM.sim.squadGap(GM.core.getState());
    if (gap) add(s.scoutLead.name, `We only have ${roster.length} players. If you don't sign ${gap} more, we play the next game with fill-ins.`, 'Sign free agents', "GM.actions.setTab('foTab', 'contracts', 'frontoffice')");
    const tired = roster.filter(p => !p.injury && p.fitness < 66);
    if (tired.length >= 2) add(s.trainer.name, `${tired.slice(0, 3).map(p => p.name).join(', ')} are running low. A lighter week would cut injury risk.`, 'Switch to a lighter week', "GM.actions.applyTrainingTemplate('recovery')");
    const known = GM.sim.familiarityOf(team);
    if (known < 60) add(s.assistant.name, `The squad is only ${Math.round(known)}% familiar with the current offense and defense.`, 'Use a tactical week', "GM.actions.applyTrainingTemplate('tactical')");
    const expiring = roster.filter(p => (p.contractYears || 0) <= 1 && p.overall >= 78 && !p.reSignedThisOffseason && !p.wantsOut)[0];
    if (expiring) add(s.headCoach.name, `${expiring.name} is in the last year of a deal. We should start talks before other clubs do.`, 'Open talks', `GM.actions.openContractTalks('${expiring.id}')`);
    const bench = roster.slice(5).find(p => (p.form || 74) >= 82 && (p.avgMin || 0) < 20);
    if (bench) add(s.headCoach.name, `${bench.name} is in great form and only playing ${Math.round(bench.avgMin || 0)} minutes.`, 'Review minutes', "GM.actions.setNav('tactics')");
    const thin = ['PG', 'SG', 'SF', 'PF', 'C'].find(pos => roster.filter(p => p.pos === pos).length < 2);
    if (thin && !gap) add(s.scoutLead.name, `We are thin at ${thin}. I can ask other clubs who might fit.`, 'Advertise the need', "GM.actions.setTab('scoutTab', 'requirements', 'scouting')");
    const unhappy = roster.filter(p => p.morale < 58)[0];
    if (unhappy) add(s.assistant.name, `${unhappy.name} is ${GM.sim.happinessLabel(unhappy).toLowerCase()} and it could spread.`, 'Open the dressing room', "GM.actions.setTab('staffTab', 'room', 'staff')");
    const youngsters = roster.filter(p => p.age <= 22 && (p.avgMin || 0) < 8);
    if (youngsters.length && !team.training.mentoring.length) add(s.assistant.name, `${youngsters[0].name} would benefit from a veteran mentor.`, 'Set up mentoring', "GM.actions.setTab('trainTab', 'mentoring', 'training')");
    if (team.finances.cash > 60 && !(team.projects || []).length) add('Finance desk', `We are holding $${Math.round(team.finances.cash)}M in cash. The board may back a facility upgrade.`, 'See board requests', "GM.actions.setTab('clubTab', 'requests', 'club')");
    return tips;
  }

  function runStaffDay(state) {
    state.teams.forEach(team => {
      Object.values(team.staff).forEach(person => {
        if (!person?.courseDays) return;
        person.courseDays -= 1;
        if (person.courseDays === 0) {
          person.rating = Math.min(95, person.rating + 2 + Math.floor(Math.random() * 2));
          if (team.id === state.userTeamId) {
            GM.core.pushInbox({ category: 'board', title: `${person.name} finished a course`, body: `${person.name} is now rated ${person.rating}.` });
          }
        }
      });
    });
    if (state.dayOfYear % 28 === 0) state.staffMarket = buildMarket();
    if (state.job?.status !== 'fired') runDuties(state, state.onHoliday);
  }

  function rollStaffContracts(state) {
    state.teams.forEach(team => {
      Object.entries(GM.data.STAFF_ROLES).forEach(([role, def]) => {
        const person = team.staff[role];
        if (!person) return;
        person.years = (person.years || 1) - 1;
        if (person.years > 0) return;
        person.years = 2;
        person.wage = staffWage(person.rating);
        if (team.id === state.userTeamId) {
          GM.core.pushInbox({ category: 'contract', title: `${person.name} extended`, body: `Your ${def.label} signed for two more years at $${person.wage}M a year.` });
        }
      });
    });
    state.staffMarket = buildMarket();
  }

  Object.assign(GM.sim, {
    ensureStaff,
    staffBill,
    hireStaff,
    sendOnCourse,
    autoRotation,
    backroomAdvice,
    runStaffDay,
    rollStaffContracts
  });
})(window.GM = window.GM || {});
