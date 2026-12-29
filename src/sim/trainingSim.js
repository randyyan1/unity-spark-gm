(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const BUCKETS = ['shooting', 'technical', 'iq', 'physical'];
  const COACH_FOR = { shooting: 'shootingCoach', technical: 'skillsCoach', iq: 'defenseCoach', physical: 'fitnessCoach' };
  const BASE_GAIN = 0.016;
  const OWN_WORK = 1.6;      // what a player works on by himself, against 1 for a session of the whole team

  function cloneTemplate(id) {
    return GM.data.TRAINING_TEMPLATES[id].days.map(day => day.slice());
  }

  function ensureTraining(state) {
    state.teams.forEach(team => {
      if (!team.training) team.training = { template: 'balanced', schedule: cloneTemplate('balanced'), mentoring: [] };
      const t = team.tactics;
      if (!t.familiarity) t.familiarity = { offense: {}, defense: {} };
      if (t.familiarity.offense[t.offense] == null) t.familiarity.offense[t.offense] = state.season === 1 && state.gamesPlayed === 0 ? 65 : 25;
      if (t.familiarity.defense[t.defense] == null) t.familiarity.defense[t.defense] = state.season === 1 && state.gamesPlayed === 0 ? 65 : 25;
    });
  }

  function familiarityOf(team) {
    const t = team.tactics || {};
    const f = t.familiarity;
    if (!f) return 65;
    return ((f.offense[t.offense] == null ? 25 : f.offense[t.offense]) + (f.defense[t.defense] == null ? 25 : f.defense[t.defense])) / 2;
  }

  function ageFactor(age) {
    if (age <= 21) return 1.6;
    if (age <= 24) return 1.2;
    if (age <= 27) return 0.7;
    if (age <= 30) return 0.3;
    return 0.1;
  }

  function growthFactor(state, team, p, bucket) {
    const { clamp } = GM.core;
    const coach = GM.staff.rating(team, COACH_FOR[bucket], p);
    const facility = 1 + ((p.league === 'GLEAGUE' ? team.facilities?.youth : team.facilities?.training) || 5) * 0.03 - 0.15;
    const manager = team.id === state.userTeamId ? 1 + ((state.manager?.attrs?.development || 10) - 10) * 0.015 : 1;
    // A generated prospect's growth value already includes their work habits.
    const attitude = p.newgen?.growth == null
      ? 0.6 + GM.core.ensurePersonality(p).professionalism * 0.04
      : clamp(p.newgen.growth, 0.6, 1.5);
    return ageFactor(p.age) * (0.75 + (coach - 65) * 0.012) * facility * manager * attitude;
  }

  function develop(p, bucket, amount) {
    p.dev = p.dev || {};
    // Four digits are plenty, and a whole league's worth of longer ones fills the save.
    p.dev[bucket] = Number(((p.dev[bucket] || 0) + amount).toFixed(4));
    if (p.dev[bucket] < 1) return;
    p.dev[bucket] = Number((p.dev[bucket] - 1).toFixed(4));
    if (p.overall >= GM.potential.trainingCap(p)) return;
    p.buckets[bucket] = GM.core.clamp((p.buckets[bucket] || 70) + 1, 40, 99);
    p.overall = GM.core.computeOverall(p.buckets, p.archetype);
    p.seasonGain = (p.seasonGain || 0) + 1;
  }

  function trainDay(state, team) {
    const { clamp } = GM.core;
    const { TRAINING_SESSIONS } = GM.data;
    // A practice the user led or simulated for today replaces the scheduled one, and pays out by how it went.
    const practice = GM.sim.practiceToday(state, team);
    const plan = team.id === state.userTeamId ? GM.sim.dayPlan(state, state.dayOfYear) : null;
    const pace = GM.data.PRACTICE_PACE[(practice || plan)?.pace || 'normal'];
    const worth = practice ? practice.effect : pace.gain;
    const sessions = practice?.sessions || plan?.sessions || team.training.schedule[state.dayOfYear % 7] || [];
    const day = sessions.map(id => TRAINING_SESSIONS[id]).filter(Boolean);
    // Going harder costs more, going easier costs less; neither makes a rest day more restful.
    const load = day.reduce((s, x) => s + (x.load > 0 ? x.load * pace.load : x.load), 0);
    const film = GM.sim.filmToday(state, team);
    if (film) day.push(GM.sim.filmSession(film));
    GM.sim.weightsDay(state, team, sessions.filter(id => id === 'strength').length, pace.gain);
    const roster = state.players.filter(p => p.teamId === team.id);

    roster.forEach(p => {
      if (p.injury) return;
      const q = GM.core.ensurePersonality(p);
      p.fitness = clamp((p.fitness || 90) - load * 0.7, 40, 100);
      const today = 5 + q.professionalism * 0.11 + (p.morale - 60) * 0.015 + (p.fitness - 75) * 0.012 + (Math.random() - 0.5) * 2.4;
      p.trainRating = Number(clamp((p.trainRating || 6.6) * 0.9 + today * 0.1, 3, 10).toFixed(2));
      const quality = (0.7 + (p.trainRating - 5) * 0.18) * worth * (1 + (practice?.bonus[p.id] || 0));
      const calScale = (state.phaseIndex >= 1 && state.phaseIndex <= 4) ? 0.46 : 1;
      day.forEach(session => {
        Object.entries(session.gains).forEach(([bucket, w]) => {
          develop(p, bucket, BASE_GAIN * calScale * w * quality * growthFactor(state, team, p, bucket));
        });
      });
      const work = GM.sim.workOf(p);
      const focus = GM.data.SKILL_WORK[work]?.bucket;
      if (focus) {
        develop(p, focus, BASE_GAIN * calScale * OWN_WORK * quality * growthFactor(state, team, p, focus));
        GM.sim.workDay(p, work, quality, GM.staff.rating(team, COACH_FOR[focus], p), day.some(x => x.gains[focus] >= 0.8));
      }
      else BUCKETS.forEach(b => develop(p, b, BASE_GAIN * calScale * 0.15 * quality * growthFactor(state, team, p, b)));
      if (work === 'engine') p.fitness = clamp(p.fitness + 0.8, 40, 100);
    });

    const tactics = team.tactics;
    const teacher = { offense: 'assistantOffense', defense: 'assistantDefense' };
    const brain = team.id === state.userTeamId ? 1 + ((state.manager?.attrs?.tactics || 10) - 10) * 0.03 : 1;
    ['offense', 'defense'].forEach(side => {
      const known = tactics.familiarity[side];
      const active = tactics[side];
      const assistant = 0.7 + (GM.staff.rating(team, teacher[side], active) - 60) * 0.02;
      const gain = day.reduce((s, x) => s + ((side === 'offense' ? x.famOff : x.famDef) || 0), 0) * assistant * brain * worth + 0.25;
      Object.keys(known).forEach(key => {
        if (key !== active) known[key] = Number(Math.max(10, known[key] - 0.15).toFixed(2));
      });
      const now = known[active] == null ? 25 : known[active];
      known[active] = Number(clamp(now + gain * (1 - now / 115) - 0.12, 5, 100).toFixed(2));
      const installKey = side === 'offense' ? 'offense_install' : 'defense_install';
      if (sessions.includes(installKey) && GM.core.tacticDevelop) {
        roster.forEach(p => {
          if (!p.injury && p.league === 'NBA') GM.core.tacticDevelop(p, active, 0.35 * worth);
        });
      }
    });
    const talk = day.reduce((s, x) => s + (x.famOff || 0) + (x.famDef || 0), 0);
    roster.forEach(p => {
      const learned = talk * 0.12 * worth * (0.7 + (GM.staff.rating(team, 'filmCoach', p) - 60) * 0.0175) + (practice?.learn[p.id] || 0);
      if (learned && !p.injury && p.league === 'NBA') GM.core.learnVision(p, learned);
    });
    const bond = day.reduce((s, x) => s + (x.cohesion || 0), 0);
    if (bond) team.dynamics.cohesion = clamp(team.dynamics.cohesion + bond, 5, 100);
  }

  function runMentoring(state) {
    if (state.dayOfYear % 7 !== 0) return;
    state.teams.forEach(team => {
      team.training.mentoring = team.training.mentoring.filter(g => {
        const mentor = state.players.find(p => p.id === g.mentorId && p.teamId === team.id);
        g.menteeIds = g.menteeIds.filter(id => state.players.some(p => p.id === id && p.teamId === team.id));
        if (!mentor || !g.menteeIds.length) return false;
        g.menteeIds.forEach(id => {
          const mentee = state.players.find(p => p.id === id);
          HABITS.forEach(key => {
            const gap = mentor.personality[key] - mentee.personality[key];
            const chance = 0.05 + mentor.personality.leadership * 0.008;
            if (gap && Math.random() < chance) mentee.personality[key] += Math.sign(gap);
          });
        });
        return true;
      });
    });
  }

  /** Weekly training & load-management digest so the coach sees who is improving and who needs rest. */
  function weeklyTrainingDigest(state) {
    if (!state || state.phaseIndex < 1 || state.phaseIndex > 5 || state.dayOfYear % 14 !== 0) return;
    const ut = GM.core.getUserTeam && GM.core.getUserTeam();
    if (!ut || !GM.core.pushInbox) return;
    const roster = GM.core.getTeamPlayers(ut.id).filter(p => p.league === 'NBA' && !p.injury);
    if (!roster.length) return;
    const top = [...roster].sort((a, b) => (b.trainRating || 6.5) - (a.trainRating || 6.5)).slice(0, 2);
    const tired = roster.filter(p => (p.fitness ?? 92) < 78).sort((a, b) => (a.fitness ?? 92) - (b.fitness ?? 92)).slice(0, 3);
    const risers = top.map(p => `${p.name} (${(p.trainRating || 6.6).toFixed(1)}/10)`).join(', ');
    const loadNote = tired.length
      ? ` Fatigue watch: ${tired.map(p => `${p.name} (${Math.round(p.fitness)}%)`).join(', ')}. Consider a light recovery day or extra bench minutes.`
      : ' Legs look fresh across the rotation.';
    GM.core.pushInbox({
      category: 'training',
      title: 'Weekly training & fitness report',
      body: `Standouts in practice this week: ${risers}.${loadNote}`
    });
  }

  /** Marks the upcoming day as a light recovery day for the user's squad (extra fitness recovery, no drill drain). */
  function setRecoveryDay(state = GM.core.getState()) {
    const nextDay = (state.dayOfYear || 1) + 1;
    state.recoveryDay = { season: state.season, day: nextDay };
    GM.core.saveState();
    return { ok: true, message: 'Light recovery day scheduled. Players will rest and recover extra fitness.' };
  }

  const isRecoveryDay = (state, day = (state.dayOfYear || 1) + 1) => !!(state?.recoveryDay && state.recoveryDay.season === state.season && state.recoveryDay.day === day);

  function applyTrainingTick(state) {
    ensureTraining(state);
    GM.sim.ensureSquadFields(state);
    const userRest = isRecoveryDay(state, state.dayOfYear);
    state.teams.forEach(team => {
      if (userRest && team.id === state.userTeamId) return;
      trainDay(state, team);
    });
    runMentoring(state);
    weeklyTrainingDigest(state);
    GM.sim.forgetPastDays(state);
  }

  /** Daily recovery closes more of the gap on off-days (and extra on light recovery days) than on game/back-to-back days. */
  function recoverCondition(state) {
    const { clamp } = GM.core;
    const gameDay = GM.sim.isMatchDay ? GM.sim.isMatchDay(state, state.dayOfYear) : false;
    const baseShare = gameDay ? 0.16 : 0.38;
    const userRest = isRecoveryDay(state, state.dayOfYear);
    state.players.forEach(p => {
      if (!p.teamId) return;
      const team = state.teams.find(t => t.id === p.teamId);
      const trainer = team ? GM.staff.rating(team, 'trainer', 'Fresh legs') : 78;
      const share = baseShare + (trainer - 75) * 0.0025 + ((team?.facilities?.medical || 5) - 5) * 0.007 + (GM.core.intangiblesFor(p).motor - 70) * 0.001;
      const now = p.fitness == null ? 90 : p.fitness;
      const bonus = userRest && p.teamId === state.userTeamId ? 6 : 0;
      p.fitness = clamp(now + (100 - now) * share + bonus, 40, 100);
      p.form = clamp((p.form || 74) + (74 - (p.form || 74)) * 0.08, 40, 99);
    });
  }

  function injuryRisk(p) {
    let risk = 1;
    if ((p.fitness || 90) < 68) risk += 0.7;
    risk += Math.max(0, p.age - 30) * 0.08;
    risk += (GM.core.hash01(`${p.id}:injury`) - 0.5) * 0.6;
    risk += Math.max(0, (p.avgMin || 0) - 33) * 0.05;
    risk = Math.max(0.6, risk - (p.gym?.guard || 0) * GM.sim.GYM_GUARD);
    return { value: risk, label: risk >= 1.7 ? 'High' : risk >= 1.25 ? 'Increased' : 'Low' };
  }

  function setTrainingSlot(day, slot, sessionId) {
    if (!GM.data.TRAINING_SESSIONS[sessionId]) return;
    const team = GM.core.getUserTeam();
    team.training.schedule[day][slot] = sessionId;
    team.training.template = 'custom';
    GM.core.saveState();
  }

  function setTrainingTemplate(id, team = GM.core.getUserTeam()) {
    if (!GM.data.TRAINING_TEMPLATES[id]) return;
    team.training.template = id;
    team.training.schedule = cloneTemplate(id);
  }

  const HABITS = ['professionalism', 'determination', 'temperament', 'leadership'];
  const PUPILS = 3;
  const isPupil = p => p.age <= 24;
  const isMentor = p => p.age >= 27;

  /** What a mentor would do for him: { worth, why }. Bad habits rub off as well, so they count against a mentor. */
  function mentorFit(mentor, p) {
    const gaps = HABITS.map(key => [key, mentor.personality[key] - p.personality[key]]);
    const habits = gaps.reduce((sum, [key, gap]) => sum + (gap > 0 ? gap : gap * 1.5) * (key === 'professionalism' ? 1.5 : 1), 0);
    const badges = mentor.badges.filter(b => b.tier > (p.badges.find(x => x.id === b.id)?.tier || 0) && !GM.core.badgeDef(b.id)?.flaw).length;
    const [best] = gaps.sort((a, b) => b[1] - a[1]);
    const worth = habits * (0.05 + mentor.personality.leadership * 0.008) + Math.min(badges, 4) * 0.15 + (mentor.pos === p.pos ? 0.3 : 0);
    return { worth: habits > 0 ? worth : 0, why: `${best[0][0].toUpperCase()}${best[0].slice(1)} ${GM.core.traitRating(mentor.personality[best[0]])}` };
  }

  /** The pairs the staff would make, best first, with three players to a mentor at most: { menteeId: { mentorId, why } }. */
  function mentorAdvice(team = GM.core.getUserTeam()) {
    const roster = GM.core.getTeamPlayers(team.id);
    roster.forEach(p => GM.core.ensurePersonality(p));
    const pairs = roster.filter(isPupil).flatMap(p => roster.filter(isMentor).map(m => ({ p, m, ...mentorFit(m, p) })));
    const advice = {};
    const taken = {};
    pairs.filter(x => x.worth > 0).sort((a, b) => b.worth - a.worth).forEach(({ p, m, why }) => {
      if (advice[p.id] || (taken[m.id] || 0) >= PUPILS) return;
      advice[p.id] = { mentorId: m.id, why };
      taken[m.id] = (taken[m.id] || 0) + 1;
    });
    return advice;
  }

  /** Puts the staff's pairs in place. A player they have nobody for keeps the mentor he has, if there is still room. */
  function takeMentorAdvice() {
    const team = GM.core.getUserTeam();
    const pairs = Object.fromEntries(Object.entries(mentorAdvice(team)).map(([id, a]) => [id, a.mentorId]));
    const count = id => Object.values(pairs).filter(x => x === id).length;
    team.training.mentoring.forEach(g => g.menteeIds.forEach(id => { if (!pairs[id] && count(g.mentorId) < PUPILS) pairs[id] = g.mentorId; }));
    team.training.mentoring = [...new Set(Object.values(pairs))].map(mentorId => ({ mentorId, menteeIds: Object.keys(pairs).filter(id => pairs[id] === mentorId) }));
    GM.core.logDecision('training', 'mentoring', {});
    GM.core.saveState();
    return { ok: true, message: 'The staff made the mentoring pairs.' };
  }

  function setMentor(mentorId, menteeId) {
    const team = GM.core.getUserTeam();
    const groups = team.training.mentoring;
    groups.forEach(g => { g.menteeIds = g.menteeIds.filter(id => id !== menteeId); });
    if (mentorId && mentorId !== menteeId) {
      const found = groups.find(g => g.mentorId === mentorId);
      if (found && found.menteeIds.length >= PUPILS) return { ok: false, message: 'A mentor can take three players at most.' };
      if (found) found.menteeIds.push(menteeId);
      else groups.push({ mentorId, menteeIds: [menteeId] });
    }
    team.training.mentoring = groups.filter(g => g.menteeIds.length);
    GM.core.logDecision('training', 'mentoring', {});
    GM.core.saveState();
    return { ok: true, message: mentorId ? 'Mentoring group updated.' : 'Mentoring ended.' };
  }

  Object.assign(GM.sim, {
    ensureTraining,
    familiarityOf,
    applyTrainingTick,
    recoverCondition,
    setRecoveryDay,
    isRecoveryDay,
    injuryRisk,
    setTrainingSlot,
    setTrainingTemplate,
    setMentor,
    mentorAdvice,
    takeMentorAdvice,
    isPupil,
    isMentor
  });
})(window.GM = window.GM || {});
