(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // Pictures of players. They are photographs of the 3D models (src/figure). The drawing below stands in on a computer
  // that cannot draw in 3D, and follows the same look.
  const HEAD = 'M66 76 C65 38 135 38 134 76 L133 95 C131 112 121 126 112 132 C105 136 95 136 88 132 C79 126 69 112 67 95 Z';

  const STYLES = {
    buzz: c => `<path d="M65 82 C61 32 139 32 135 82 L131 70 C126 58 74 58 69 70 Z" fill="${c}"/>`,
    fade: c => `<path d="M66 72 C62 26 138 26 134 72 L129 62 C122 53 78 53 71 62 Z" fill="${c}"/><path d="M65 88 L66 70 L71 64 L70 84 Z M135 88 L134 70 L129 64 L130 84 Z" fill="${c}" opacity=".45"/>`,
    hightop: c => `<path d="M67 68 L65 26 C76 16 124 16 135 26 L133 68 C122 55 78 55 67 68 Z" fill="${c}"/><path d="M65 88 L67 66 L71 62 L70 84 Z M135 88 L133 66 L129 62 L130 84 Z" fill="${c}" opacity=".45"/>`,
    afro: c => `<path d="M58 88 C40 72 44 34 70 24 C88 12 112 12 130 24 C156 34 160 72 142 88 L133 80 C132 64 124 56 100 56 C76 56 68 64 67 80 Z" fill="${c}"/>`,
    curls: c => `<path d="M64 80 C58 68 60 56 66 50 C64 40 74 32 82 34 C88 26 102 26 106 32 C116 26 128 34 128 42 C138 48 140 62 136 80 L131 70 C128 60 118 60 110 57 C100 62 88 56 80 60 C74 60 70 66 69 70 Z" fill="${c}"/>`,
    dreads: c => `<path d="M58 116 C48 90 50 36 100 32 C150 36 152 90 142 116 L133 112 L134 74 C126 56 112 60 100 54 C88 60 74 56 66 74 L67 112 Z" fill="${c}"/><g stroke="#ffffff" stroke-opacity=".08" stroke-width="2" fill="none"><path d="M60 112 C54 88 58 60 76 44"/><path d="M140 112 C146 88 142 60 124 44"/><path d="M88 54 C88 46 92 40 98 36"/><path d="M112 54 C112 46 108 40 104 36"/></g>`,
    swept: c => `<path d="M65 84 C58 44 78 28 104 30 C130 30 142 48 135 82 L131 66 C120 66 98 62 86 50 C82 60 74 64 70 70 Z" fill="${c}"/>`,
    braids: c => `<path d="M66 76 C60 32 140 32 134 76 L130 66 C124 55 76 55 70 66 Z" fill="${c}"/><g stroke="#ffffff" stroke-opacity=".13" stroke-width="2.2" fill="none"><path d="M78 58 C79 53 82 50 85 48"/><path d="M91 55 C91 51 93 48 95 46"/><path d="M109 55 C109 51 107 48 105 46"/><path d="M122 58 C121 53 118 50 115 48"/></g><path d="M62 92 C56 108 58 126 62 138 L70 136 C66 122 66 106 68 94 Z M138 92 C144 108 142 126 138 138 L130 136 C134 122 134 106 132 94 Z" fill="${c}"/>`
  };
  const LIKE = { crop: 'buzz', quiff: 'swept', slick: 'swept' };
  const BEARDS = {
    goatee: c => `<path d="M88 118 C94 113 106 113 112 118 C113 128 106 134 100 134 C94 134 87 128 88 118 Z M94 121.5 L106 121.5 C104 125 96 125 94 121.5 Z" fill="${c}" fill-rule="evenodd" opacity=".85"/>`,
    full: c => `<path d="M67 90 L68 100 C71 114 80 127 88 132 C95 136 105 136 112 132 C120 127 129 114 132 100 L133 90 L129 98 C124 110 114 112 100 112 C86 112 76 110 71 98 Z M92 119 C96 117 104 117 108 119 C105 124 95 124 92 119 Z" fill="${c}" fill-rule="evenodd" opacity=".88"/>`,
    stubble: c => `<path d="M68 96 C71 112 80 127 88 132 C95 136 105 136 112 132 C120 127 129 112 132 96 C124 116 112 114 100 113 C88 114 76 116 68 96 Z" fill="${c}" opacity=".3"/>`
  };
  BEARDS.short = BEARDS.full;

  const shade = (hex, k) => `#${[1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('')}`;

  const jersey = kit => `
    <path d="M34 200 C42 188 46 172 48 158 L70 150 C76 184 124 184 130 150 L152 158 C154 172 158 188 166 200 Z" fill="${kit.main}"/>
    <path d="M118 176 C126 170 129 160 130 150 L152 158 C154 172 158 188 166 200 L112 200 Z" fill="#000" opacity=".2"/>
    <path d="M70 149 C76 184 124 184 130 149" fill="none" stroke="${kit.trim}" stroke-width="5"/>
    <path d="M48 157 C46 172 42 188 34 200 M152 157 C154 172 158 188 166 200" fill="none" stroke="${kit.trim}" stroke-width="4"/>`;

  /** A coach wears his own clothes: a suit, a shirt or a zip top. */
  const jacket = o => `
    <path d="M0 200 L4 176 C10 166 40 160 66 150 C80 176 120 176 134 150 C160 160 190 166 196 176 L200 200 Z" fill="${o.main}"/>
    <path d="M134 150 C160 160 190 166 196 176 L200 200 L122 200 Z" fill="#000" opacity=".2"/>
    ${o.type === 'suit' ? `<path d="M70 148 L100 200 L130 148 L121 140 L79 140 Z" fill="${o.shirt}"/>` : ''}`;

  /** What sits in front of the neck: collar points, and a tie if he wears one. */
  const collar = o => `
    ${o.type === 'suit' && !o.open ? `<path d="M95 160 L105 160 L107 168 L111 200 L89 200 L93 168 Z" fill="${o.tie}"/>` : ''}
    <path d="M78 140 L100 162 L86 174 L68 150 Z M122 140 L100 162 L114 174 L132 150 Z" fill="${o.type === 'zip' ? o.main : o.shirt}" stroke="#000" stroke-opacity=".14"/>
    ${o.type === 'zip' ? `<path d="M100 162 V200" stroke="${o.shirt}" stroke-width="2.5"/>` : ''}`;

  /** The stand-in drawing, as a picture address. */
  function sketch(look, kit) {
    const { skin, number } = look;
    const hair = look.grey > 0.4 ? '#77716b' : look.hair;
    const dark = shade(skin, 0.72);
    const line = shade(skin, 0.42);
    const style = STYLES[LIKE[look.hairstyle] || look.hairstyle];
    const bald = !style;
    const beard = BEARDS[look.beard.style] || (() => '');
    const wide = 1 + look.face.headWidth * 0.05;
    const brow = Math.sign(Math.round(look.face.browAngle));
    const long = !bald && style === STYLES.dreads;

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
      <defs><clipPath id="h"><path d="${HEAD}"/></clipPath><clipPath id="b"><path d="M4 200 C6 176 26 164 62 156 C74 152 78 148 79 140 L121 140 C122 148 126 152 138 156 C174 164 194 176 196 200 Z"/></clipPath></defs>
      ${long ? `<path d="M56 60 C44 90 48 130 58 146 L142 146 C152 130 156 90 144 60 Z" fill="${shade(hair, 0.8)}"/>` : ''}
      <g clip-path="url(#b)">
        <rect y="130" width="200" height="70" fill="${skin}"/>
        <path d="M112 130 L200 130 L200 200 L128 200 Z" fill="${dark}" opacity=".6"/>
        ${kit.outfit ? jacket(kit.outfit) : jersey(kit)}
      </g>
      <path d="M79 118 L121 118 L121 146 C116 160 84 160 79 146 Z" fill="${dark}"/>
      <path d="M79 118 L98 118 L96 154 C88 153 81 150 79 146 Z" fill="${skin}" opacity=".45"/>
      ${kit.outfit ? collar(kit.outfit) : `<text x="100" y="197" text-anchor="middle" font-size="22" font-weight="800" font-family="'Barlow Condensed',sans-serif" fill="${kit.trim}">${number}</text>`}
      <g transform="translate(${(100 - 100 * wide).toFixed(2)} 0) scale(${wide.toFixed(3)} 1)">
        <path d="M67 82 C58 78 57 100 68 103 Z" fill="${skin}"/><path d="M133 82 C142 78 143 100 132 103 Z" fill="${dark}"/>
        <path d="${HEAD}" fill="${skin}"/>
        <g clip-path="url(#h)">
          <path d="M112 30 C120 60 116 84 121 100 C118 118 108 128 104 140 L150 140 L150 30 Z" fill="${dark}" opacity=".62"/>
          ${beard(hair)}
        </g>
        <g fill="none" stroke="${line}" stroke-linecap="round">
          <path d="M76 ${79 + brow} Q84 ${75 - brow} 92 ${79}" stroke-width="3.6" stroke="${hair}"/>
          <path d="M108 79 Q116 ${75 - brow} 124 ${79 + brow}" stroke-width="3.6" stroke="${hair}"/>
          <path d="M97 98 C94 103 95 106 100 106 C105 106 106 103 103 98" stroke-width="2.4"/>
          <path d="M91 118.5 Q100 ${121 + brow} 109 118.5" stroke-width="2.8"/>
        </g>
        <path d="M78 87.5 Q84.5 82.5 91 87.5 Q84.5 91 78 87.5 Z M109 87.5 Q115.5 82.5 122 87.5 Q115.5 91 109 87.5 Z" fill="#f3ece4"/>
        <circle cx="85" cy="87" r="2.7" fill="#1a100b"/><circle cx="115.5" cy="87" r="2.7" fill="#1a100b"/>
        ${style ? style(hair) : `<path d="M77 66 C80 58 86 55 93 54" fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="5" stroke-linecap="round"/>`}
        ${look.headband ? `<path d="M65 72 C76 58 124 58 135 72 L135 62 C124 48 76 48 65 62 Z" fill="${kit.trim}"/>` : ''}
      </g>
    </svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }

  /** The player as he looks today, or at another age. */
  function portrait(p, age) {
    return p ? GM.figure.photoTag(p, age) : '';
  }

  /** Club mark: its logo's middle and the short name on a slab in the club's colours. */
  function crest(teamId, size = '') {
    const team = GM.core.getTeam(teamId);
    return `<span class="crest ${size}" style="${GM.ui.clubVars(team.id)}">${GM.figure.markTag(team.id)}<b>${team.short}</b></span>`;
  }

  /** Blank outline for an empty slot. */
  function noFace(size = 'lg') {
    return `<span class="face ${size} blank"><svg viewBox="0 0 200 200" class="portrait" aria-hidden="true"><ellipse cx="100" cy="88" rx="38" ry="48" fill="currentColor"/><path d="M26 200C30 156 60 146 100 146S170 156 174 200Z" fill="currentColor"/></svg></span>`;
  }

  GM.figure.sketch = sketch;
  Object.assign(GM.ui, { portrait, crest, noFace });
})(window.GM = window.GM || {});
