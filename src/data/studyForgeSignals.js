(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // Bundled, sanitized Study Forge defaults. Live Study Forge saves are never read or written.
  GM.data.studyForgeSignals = {
    source: 'study-forge-public-defaults',
    readOnly: true,
    generation: {
      channels: ['if_cond', 'if_not', 'before_if', 'after_if', 'visual_cloze', 'connection'],
      angleWeights: {
        if_cond: 1.0,
        if_not: 1.0,
        before_if: 0.9,
        after_if: 0.95,
        visual_cloze: 1.0,
        connection: 0.85
      },
      clozeRatio: 0.25
    },
    decision: {
      quads: ['do', 'schedule', 'quick', 'reflect'],
      fallbackPolicy: 'baseline-unless-neural-beats'
    },
    neural: {
      generationBottleneck: 6,
      seededWeights: true
    }
  };
})(window.GM = window.GM || {});
