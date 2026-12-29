(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  /**
   * Several careers side by side. The one being played stays where it always was, in localStorage. The others wait on a
   * shelf in IndexedDB, which has room for them, so starting or loading a career never erases another one.
   */

  const LAST_COACH = 'bm_coach_v1';
  let shelf = null;

  const answer = request => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  function openShelf() {
    if (!shelf) {
      shelf = (async () => {
        const ask = indexedDB.open('bm-careers', 1);
        ask.onupgradeneeded = () => {
          ask.result.createObjectStore('careers');
          ask.result.createObjectStore('cards');
        };
        return answer(ask);
      })().catch(err => {
        console.warn('Career shelf unavailable:', err);
        shelf = null;
        return null;
      });
    }
    return shelf;
  }

  async function onShelf(mode, work) {
    const db = await openShelf();
    if (!db) return null;
    const deal = db.transaction(['careers', 'cards'], mode);
    const done = new Promise((resolve, reject) => {
      deal.oncomplete = resolve;
      deal.onabort = deal.onerror = () => reject(deal.error);
    });
    const result = await work(deal.objectStore('careers'), deal.objectStore('cards'));
    await done;
    return result;
  }

  const newId = () => `c${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

  /** What a list of careers shows about one of them. */
  function cardOf(state) {
    const team = state.teams.find(t => t.id === state.userTeamId) || state.teams[0];
    return {
      id: state.careerId,
      coach: { name: state.manager?.name || 'You', look: state.manager?.look || null, age: state.manager?.age || 44 },
      teamId: team.id,
      team: team.name,
      record: `${team.w}-${team.l}`,
      season: `${state.year - 1}-${String(state.year % 100).padStart(2, '0')}`,
      day: state.dayOfYear,
      titles: state.manager?.record?.titles || 0,
      between: state.job?.status === 'fired',
      savedAt: state.savedAt || null
    };
  }

  /** The career that Continue goes back to, or null. Reads the save without starting it. */
  function currentCareer() {
    if (!GM.core.peekState() && !GM.core.hasSave()) return null;
    const state = GM.core.getState();
    if (!state.careerId) {
      state.careerId = newId();
      GM.core.saveState();
    }
    return cardOf(state);
  }

  /** Every career, the one being played first, then the last played. */
  async function listCareers() {
    const now = currentCareer();
    const kept = await onShelf('readonly', (_, cards) => answer(cards.getAll())).catch(() => null) || [];
    return [...(now ? [{ ...now, current: true }] : []), ...kept.filter(c => !now || c.id !== now.id).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))];
  }

  /** Puts the career being played on the shelf. False when this computer could not keep it. */
  async function shelveCareer() {
    const card = currentCareer();
    if (!card) return true;
    const text = JSON.stringify(GM.core.getState());
    try {
      const db = await openShelf();
      if (!db) return false;
      await onShelf('readwrite', (careers, cards) => {
        careers.put(text, card.id);
        cards.put(card, card.id);
      });
      return true;
    } catch (err) {
      console.warn('Career could not be kept:', err);
      return false;
    }
  }

  const originalOf = id => `before:${id}`;

  /**
   * Opening a career from an older version changes how it is stored. This puts the first text it came as on the shelf, where
   * no list shows it, so it can be brought back if something was lost. Must be called before the career is changed.
   */
  async function keepOriginal(state, text) {
    if (!GM.records.isLong(state)) return;
    state.careerId = state.careerId || newId();
    const key = originalOf(state.careerId);
    await onShelf('readwrite', async careers => {
      if (!(await answer(careers.get(key)))) careers.put(text, key);
    }).catch(err => console.warn('Original career not kept:', err));
  }

  /** Swaps to a career from the shelf, and keeps the one that was being played. */
  async function openCareer(id) {
    const now = currentCareer();
    if (now && now.id === id) return { ok: true };
    const text = await onShelf('readonly', careers => answer(careers.get(id))).catch(() => null);
    if (!text) return { ok: false, message: 'That career could not be read.' };
    if (!(await shelveCareer())) return { ok: false, message: 'Your present career could not be put aside, so nothing was changed.' };
    const next = JSON.parse(text);
    await keepOriginal(next, text);
    GM.core.setState(next);
    GM.core.migrateState(GM.core.getState());
    GM.core.saveState();
    return { ok: true };
  }

  /** Erases a career for good. */
  async function deleteCareer(id) {
    const now = currentCareer();
    if (now && now.id === id) GM.core.dropState();
    await onShelf('readwrite', (careers, cards) => {
      careers.delete(id);
      careers.delete(originalOf(id));
      cards.delete(id);
    }).catch(() => null);
  }

  /** Starts a new career. The one being played goes on the shelf first. `league` can change the new league before the first game, such as adding clubs. */
  async function beginCareer({ coach, teamId, fog = true, league = null, leagueMode = 'NBA', globalClubId = null }) {
    if (!(await shelveCareer())) return { ok: false, message: 'Your present career could not be put aside, so the new one was not started.' };
    const font = GM.ui ? GM.ui.fontNow() : 'source';
    const state = GM.core.createInitialState(teamId, 'GM Pro', fog, 10);
    state.managedLeague = leagueMode || 'NBA';
    state.managedGlobalId = globalClubId || null;
    if (GM.sim.ensureGlobalLeague) GM.sim.ensureGlobalLeague(state);
    GM.core.migrateState(state);
    state.careerId = newId();
    state.ui.font = font;
    GM.core.setState(state);
    if (league) league();
    GM.sim.hireCoach(state, coach);
    GM.core.saveState();
    return { ok: true };
  }

  // ---- the coach a new career starts from

  function rememberCoach(coach) {
    try {
      localStorage.setItem(LAST_COACH, JSON.stringify(coach));
    } catch (err) {
      console.warn('Coach not remembered:', err);
    }
  }

  function lastCoach() {
    try {
      const coach = JSON.parse(localStorage.getItem(LAST_COACH));
      return coach && coach.look && coach.name ? coach : null;
    } catch {
      return null;
    }
  }

  Object.assign(GM.core, { currentCareer, listCareers, openCareer, deleteCareer, keepOriginal, beginCareer, rememberCoach, lastCoach });
})(window.GM = window.GM || {});
