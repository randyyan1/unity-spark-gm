(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  /**
   * Tactics as things to pick, shared by the Tactics screen and the match. `press(value)` returns the attribute that
   * makes a button work where it is drawn.
   */

  const tone = v => (v >= 0.15 ? 'good' : v > -0.15 ? '' : 'bad');

  /** Philosophies, and under the chosen one the habits it stands for, each open to change. */
  function philosophies(tactics, press, pressHabit) {
    const list = GM.data.PHILOSOPHIES;
    // In a match the habits lie on the tactics themselves.
    const now = GM.core.habitsOf({ philosophy: tactics.philosophy, habits: tactics.habits || tactics });
    const from = list.find(p => p.id === tactics.philosophy);
    const edited = from && GM.data.HABITS.some(h => now[h.id] !== from.habits[h.id]);
    return `<div class="plan-styles">${list.map(p => `<button ${press(p.id)} class="${p === from ? 'on' : ''}" aria-pressed="${p === from}"><b>${p.label}${edited && p === from ? ' <i>edited</i>' : ''}</b><small>${p.hint}</small></button>`).join('')}</div>
      <div class="plan-row-fm plan-habits">${GM.data.HABITS.map(h => `<div class="choice"><span>${h.label}</span><div>${h.options.map((o, i) => `<button ${pressHabit(h.id)(i - 1)} class="${now[h.id] === i - 1 ? 'on' : ''}" aria-pressed="${now[h.id] === i - 1}">${o}</button>`).join('')}</div></div>`).join('')}</div>`;
  }

  /**
   * The sets for one side of the ball, best first: how each suits these five, how it does against what the other
   * bench runs, and how well the squad knows it. `even` is how level the two squads are.
   */
  function setCards({ side, current, five, theirs, known, press, even = 1 }) {
    const needs = side === 'offense' ? GM.data.OFFENSE_NEEDS : GM.data.DEFENSE_NEEDS;
    return `<div class="plan-sets">${GM.core.bestSet(side, five, theirs, even).map(o => {
      const meets = !theirs || Math.abs(o.counter) < 0.25 ? '' : `<em class="${o.counter > 0 ? 'good' : 'bad'}">${o.counter > 0 ? 'Good against' : 'Harder against'} their ${theirs}</em>`;
      return `<button ${press(o.name)} class="${o.name === current ? 'on' : ''}" aria-pressed="${o.name === current}" title="${needs[o.name].about} Wants ${needs[o.name].wants}.">
        <b>${o.name}</b><em class="${tone(o.fit)}">${GM.core.fitWord(o.fit)}</em>
        <small>${needs[o.name].about}</small>
        ${GM.data.TACTIC_GROWTH?.[o.name] ? `<small>Develops: ${GM.data.TACTIC_GROWTH[o.name].label}</small>` : ''}
        <small>Squad knows it ${Math.round(known?.[o.name] ?? 25)}%</small>${meets}
      </button>`;
    }).join('')}</div>`;
  }

  function tempos(pace, press) {
    const now = GM.core.tempoOf(pace);
    return `<div class="plan-tempo"><div>${GM.data.TEMPOS.map(t => `<button ${press(t.pace)} class="${t === now ? 'on' : ''}" aria-pressed="${t === now}">${t.label}</button>`).join('')}</div><small>${now.hint}</small></div>`;
  }

  /** How far a player understands what this coach wants. */
  const visionWord = v => (v >= 85 ? 'Knows what you want' : v >= 70 ? 'On your page' : v >= 55 ? 'Getting it' : v >= 40 ? 'Learning' : 'New to your ideas');

  Object.assign(GM.ui, { planStyles: philosophies, planSets: setCards, planTempos: tempos, visionWord });
})(window.GM = window.GM || {});
