(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  /**
   * One table for threeVolume, crashBoards and defIntensity.
   * League sim, the JavaScript fallback, and the Unity match all read these numbers.
   * Unity is the coached engine, so its shot, drain, foul and crash counts are the source.
   * Field names on the packed spec match unity/Assets/Match/Engine/Spec.cs.
   */
  const TACTIC_RULES = {
    threeVolume: {
      Low: { mix: -0.11, shot: -0.11, rate: 0.22, extraVariance: 0 },
      Balanced: { mix: 0, shot: 0, rate: 0.28, extraVariance: 0 },
      High: { mix: 0.09, shot: 0.09, rate: 0.42, extraVariance: 1 }
    },
    crashBoards: {
      'Get Back': { crashers: 1, oreb: 0.84, boxOut: 1, leak: -0.1, retreat: 0.95 },
      Balanced: { crashers: 2, oreb: 1, boxOut: 1, leak: 0, retreat: 0.6 },
      Crash: { crashers: 3, oreb: 1.22, boxOut: 0.9, leak: 0.14, retreat: 0.6 }
    },
    defIntensity: {
      Conservative: { make: 0.01, to: -0.008, foul: -0.035, drain: 0.88, foulMult: 0.78, tight: 0.9, hot: 0.7 },
      Balanced: { make: 0, to: 0, foul: 0, drain: 1, foulMult: 1, tight: 0, hot: 1 },
      Aggressive: { make: -0.014, to: 0.012, foul: 0.055, drain: 1.2, foulMult: 1.3, tight: -0.8, hot: 1.35 }
    }
  };

  const BLANK = {
    mix: 0, shot: 0, rate: 0.28, extraVariance: 0,
    crashers: 2, oreb: 1, boxOut: 1, leak: 0, retreat: 0.6,
    make: 0, to: 0, foul: 0, drain: 1, foulMult: 1, tight: 0, hot: 1
  };

  function tacticRule(kind, name) {
    const table = TACTIC_RULES[kind] || {};
    return table[name] || table.Balanced || BLANK;
  }

  /** Arrays Unity's JsonUtility can read: one row per named order. */
  function packedTacticRules() {
    const pack = table => Object.entries(table).map(([name, row]) => ({ ...BLANK, name, ...row }));
    return {
      threeVolume: pack(TACTIC_RULES.threeVolume),
      crashBoards: pack(TACTIC_RULES.crashBoards),
      defIntensity: pack(TACTIC_RULES.defIntensity)
    };
  }

  Object.assign(GM.data, { TACTIC_RULES, tacticRule, packedTacticRules });
})(window.GM = window.GM || {});
