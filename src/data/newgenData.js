(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // youth: how strong the country's juniors tend to be. lean: which skills its academies favour.
  const NEWGEN_NATIONS = {
    USA: { youth: 1.0, lean: 'physical', route: ['college programme', 'prep academy', 'pro pathway team'] },
    SRB: { youth: 0.7, lean: 'technical', route: ['Belgrade academy', 'Adriatic league club'] },
    FRA: { youth: 0.85, lean: 'physical', route: ['national institute', 'Pro A academy'] },
    CAN: { youth: 0.8, lean: 'physical', route: ['Toronto prep school', 'college programme'] },
    GER: { youth: 0.65, lean: 'iq', route: ['Bundesliga academy', 'Berlin youth side'] },
    ESP: { youth: 0.75, lean: 'technical', route: ['ACB academy', 'Madrid youth side'] },
    AUS: { youth: 0.65, lean: 'iq', route: ['centre of excellence', 'NBL Next Star deal'] },
    JPN: { youth: 0.35, lean: 'shooting', route: ['B League youth side', 'high school powerhouse'] },
    BRA: { youth: 0.5, lean: 'technical', route: ['NBB academy', 'Sao Paulo youth side'] },
    GRE: { youth: 0.55, lean: 'iq', route: ['Athens academy', 'Greek league club'] },
    NGA: { youth: 0.55, lean: 'physical', route: ['Lagos academy', 'global academy'] },
    SSD: { youth: 0.45, lean: 'physical', route: ['Juba programme', 'global academy'] }
  };

  GM.data.NEWGEN_NATIONS = NEWGEN_NATIONS;
})(window.GM = window.GM || {});
