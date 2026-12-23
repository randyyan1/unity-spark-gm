(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  function advanceScouting() {
    const state = GM.core.getState();
    state.scouts.forEach(sc => {
      sc.progress = Math.min(100, sc.progress + 12);
    });
    const unscouted = state.draftClass.filter(p => !p.scouted);
    if (unscouted.length) {
      unscouted[0].scouted = true;
    }
  }

  GM.sim.advanceScouting = advanceScouting;
})(window.GM = window.GM || {});
