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

  function randName() {
    const { FIRST_NAMES, LAST_NAMES } = GM.data;
    const first = FIRST_NAMES[Math.floor(Math.random() * FIRST_NAMES.length)];
    const last = LAST_NAMES[Math.floor(Math.random() * LAST_NAMES.length)].trim();
    return `${first} ${last}`;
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
    randName,
    sampleHeightCm,
    formatHeight
  });
})(window.GM = window.GM || {});
