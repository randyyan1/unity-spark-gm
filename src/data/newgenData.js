(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // youth: how strong the country's juniors tend to be. lean: which skills its academies favour.
  const NEWGEN_NATIONS = {
    USA: { youth: 1.0, lean: 'physical' },
    SRB: { youth: 0.7, lean: 'technical' },
    FRA: { youth: 0.85, lean: 'physical' },
    CAN: { youth: 0.8, lean: 'physical' },
    GER: { youth: 0.65, lean: 'iq' },
    ESP: { youth: 0.75, lean: 'technical' },
    AUS: { youth: 0.65, lean: 'iq' },
    JPN: { youth: 0.35, lean: 'shooting' },
    BRA: { youth: 0.5, lean: 'technical' },
    GRE: { youth: 0.55, lean: 'iq' },
    NGA: { youth: 0.55, lean: 'physical' },
    SSD: { youth: 0.45, lean: 'physical' }
  };

  GM.data.NEWGEN_NATIONS = NEWGEN_NATIONS;
})(window.GM = window.GM || {});
