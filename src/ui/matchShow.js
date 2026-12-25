(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  /**
   * The show around the game, drawn over the 3D arena like a broadcast: a pregame intro (welcome, anthem,
   * starting lineups with each player's ritual) and fan cam cutaways to a fan's sign after a basket.
   * Plain HTML and SVG, so it works with the current Unity build and on the built-in court.
   */

  const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const CROWD = 50000;

  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const RITUALS = [
    'Tosses chalk into the air at the scorer\'s table',
    'Slaps hands all the way down the bench',
    'Points to the sky, then to his family behind the bench',
    'Taps the floor twice and salutes the student section',
    'Secret handshake with the equipment manager',
    'Hangs on the rim for a second before every game',
    'Bows to the crowd at center court',
    'Pounds his chest three times and roars',
    'Kneels at the baseline for a quiet moment',
    'Spins the ball on one finger all the way out',
    'Chest bump with the big man, every single night',
    'Laces up a fresh pair of sneakers right before the intro'
  ];

  const SINGERS = ['the University Chorale', 'a local high school choir', 'the city\'s youth orchestra', 'a hometown jazz singer', 'the Army band'];
  const CANADIAN = ['TOR'];

  const feet = cm => { const inches = Math.round((cm || 200) / 2.54); return `${Math.floor(inches / 12)}'${inches % 12}"`; };
  const real = p => (GM.core.findPlayerById ? GM.core.findPlayerById(p.id) : null) || p;
  const face = p => (GM.ui.portrait ? GM.ui.portrait(real(p)) : '');

  function starters(m, i) {
    const side = m.sides[i];
    return side.lineup.map(id => side.players[id]);
  }

  /** The intro, step by step. Each step has a kind and how long it stays up, in milliseconds. */
  function introSteps(m) {
    const [home, away] = m.sides;
    const steps = [{ kind: 'welcome', ms: 4200 }, { kind: 'anthem', ms: 4600 }, { kind: 'visitors', ms: 4200 }, { kind: 'callout', ms: 2400 }];
    starters(m, 0).forEach((p, i) => steps.push({ kind: 'starter', ms: 2600, index: i, player: p }));
    steps.push({ kind: 'tip', ms: 2600 });
    steps.home = home;
    steps.away = away;
    return steps;
  }

  /**
   * Photos are drawn only for pictures on screen. An invisible strip of every player's face during the
   * intro gets them drawn in time for the starters and for the fans' signs later.
   */
  function warmFaces(m) {
    return m.sides.map(side => Object.values(side.players).map(p => `<span>${face(p)}</span>`).join('')).join('');
  }

  /** A camera for each part of the intro, from the cameras the Unity match already has. */
  const CAMERA_FOR = { welcome: 'broadcast', anthem: 'courtside', visitors: 'baseline', callout: 'courtside', starter: 'coach', tip: 'broadcast' };

  function introHtml(m, steps, index, colors) {
    const step = steps[index];
    if (!step) return '';
    const [home, away] = m.sides;
    const team = GM.core.getTeam(home.id) || {};
    const city = team.city || home.name.split(' ')[0];
    const [c1, c2] = colors[0];
    const record = t => { const x = GM.core.getTeam(t.id); return x ? `${x.w}-${x.l}` : ''; };
    let body = '';
    if (step.kind === 'welcome') {
      body = `
        <div class="sh-center">
          <p class="sh-kicker">${esc(m.label || 'Tonight')}</p>
          <h1 class="sh-title">Welcome to ${esc(city)}</h1>
          <p class="sh-sub">${CROWD.toLocaleString('en-US')} strong and on their feet</p>
          <div class="sh-vs"><span>${esc(away.name)}<small>${record(away)}</small></span><em>at</em><span>${esc(home.name)}<small>${record(home)}</small></span></div>
        </div>`;
    } else if (step.kind === 'anthem') {
      const canada = CANADIAN.includes(home.id) || CANADIAN.includes(away.id);
      const singer = SINGERS[hash(home.id + away.id) % SINGERS.length];
      body = `
        <div class="sh-center">
          <p class="sh-kicker">Ladies and gentlemen, please rise</p>
          <h1 class="sh-title">${canada ? 'O Canada, then The Star-Spangled Banner' : 'The National Anthem'}</h1>
          <p class="sh-sub">Performed by ${esc(singer)}. Both teams line the baseline, hands on hearts, while the lights go down.</p>
        </div>`;
    } else if (step.kind === 'visitors') {
      body = `
        <div class="sh-card sh-visitors">
          <p class="sh-kicker">Starting for the visitors</p>
          <h2>${esc(away.name)}</h2>
          ${starters(m, 1).map(p => `<div class="sh-row"><b>${p.number}</b><span>${esc(p.name)}</span><em>${p.pos} · ${feet(real(p).heightCm || p.heightCm)}</em></div>`).join('')}
        </div>`;
    } else if (step.kind === 'callout') {
      body = `
        <div class="sh-center">
          <p class="sh-kicker">The lights go out</p>
          <h1 class="sh-title sh-shout">And now, your ${esc(home.name)}!</h1>
        </div>`;
    } else if (step.kind === 'starter') {
      const p = step.player;
      const r = real(p);
      const ritual = RITUALS[hash(String(p.id)) % RITUALS.length];
      const from = r.college ? `from ${r.college}` : r.nationality && r.nationality !== 'USA' ? `from ${r.nationality}` : '';
      body = `
        <div class="sh-starter" style="--n:${step.index}">
          <div class="sh-face">${face(p)}</div>
          <div class="sh-intro">
            <p class="sh-kicker">At ${p.pos === 'PG' || p.pos === 'SG' ? 'guard' : p.pos === 'C' ? 'center' : 'forward'}, ${feet(r.heightCm || p.heightCm)}${from ? `, ${esc(from)}` : ''}</p>
            <h1 class="sh-name"><b>#${p.number}</b> ${esc(p.name)}</h1>
            <p class="sh-ritual">${esc(ritual)}</p>
          </div>
        </div>`;
    } else if (step.kind === 'tip') {
      body = `
        <div class="sh-center">
          <p class="sh-kicker">Captains meet at center court</p>
          <h1 class="sh-title">Let's play basketball</h1>
        </div>`;
    }
    return `
      <div class="sh-intro-wrap sh-step-${step.kind}" style="--c1:${c1};--c2:${c2}">
        <div class="sh-lights"></div>
        ${body}
        <div class="sh-warm" aria-hidden="true">${warmFaces(m)}</div>
        <footer class="sh-foot"><span class="sh-steps">${steps.map((_, i) => `<i class="${i === index ? 'on' : i < index ? 'done' : ''}"></i>`).join('')}</span>
          <button class="mv-btn" data-do="intro:next">Next</button><button class="mv-btn go" data-do="intro:skip">Skip intro</button></footer>
      </div>`;
  }

  // ---- fan cam -----------------------------------------------------------------

  /** What the fan wrote on the sign, from who the player is and how his night is going. */
  function signFor(p, box, city, seed) {
    const r = real(p);
    const last = String(p.last || p.name).toUpperCase();
    const pts = (box && box.pts) || 0;
    const pool = [`${last} IS THE BEST`, `${last} > EVERYONE`, `WE LOVE #${p.number}`, `${String(city).toUpperCase()} ❤ ${last}`];
    if ((r.age || 26) <= 21) pool.push('BEST ROOKIE!', `ROOKIE OF THE YEAR ${last}`);
    if ((p.overall || 70) >= 84) pool.push('NEXT MJ', 'M-V-P! M-V-P!');
    if (pts >= 18) pool.push(`${last} IS ON FIRE`, `${pts} AND COUNTING`);
    const text = pool[seed % pool.length];
    return { text, withFace: seed % 3 !== 1 };
  }

  const SKINS = ['#f1c9a5', '#e0ac85', '#c68863', '#9a6545', '#6f4630', '#4b2e20'];
  const HAIR = ['#1b1410', '#3a2518', '#6b4423', '#b88a4a', '#222', '#8a8a8a'];

  /** Rows of fans behind the one on camera, out of focus. */
  function crowdSvg(colors, seed) {
    const r = rng(seed);
    const shirts = [colors[0], colors[0], colors[1], '#2b2f3a', '#e9e9e9', colors[0]];
    let out = '';
    for (let row = 0; row < 5; row++) {
      const y = 150 + row * 120;
      const size = 34 + row * 9;
      for (let x = -40 + (row % 2) * 40; x < 1640; x += size * 1.9 + r() * 20) {
        const shirt = shirts[Math.floor(r() * shirts.length)];
        const skin = SKINS[Math.floor(r() * SKINS.length)];
        const up = r() < 0.35;
        const dy = (r() - 0.5) * 20;
        out += `<g opacity="${0.55 + row * 0.08}"><ellipse cx="${x}" cy="${y + size * 1.9 + dy}" rx="${size * 0.95}" ry="${size * 1.1}" fill="${shirt}"/>`
          + (up ? `<rect x="${x - size * 1.05}" y="${y + dy - size * 0.9}" width="${size * 0.28}" height="${size * 1.7}" rx="${size * 0.14}" fill="${skin}" transform="rotate(-14 ${x} ${y})"/><rect x="${x + size * 0.8}" y="${y + dy - size * 0.9}" width="${size * 0.28}" height="${size * 1.7}" rx="${size * 0.14}" fill="${skin}" transform="rotate(14 ${x} ${y})"/>` : '')
          + `<circle cx="${x}" cy="${y + dy + size * 0.35}" r="${size * 0.62}" fill="${skin}"/></g>`;
      }
    }
    return out;
  }

  /** One fan holding a sign above their head, with a friend cheering beside them. */
  function fanSvg(colors, seed, number) {
    const r = rng(seed + 7);
    const skin = SKINS[Math.floor(r() * SKINS.length)];
    const hair = HAIR[Math.floor(r() * HAIR.length)];
    const skin2 = SKINS[Math.floor(r() * SKINS.length)];
    const [c1, c2] = colors;
    return `
      <g class="sh-friend"><circle cx="1128" cy="522" r="24" fill="${skin2}"/><circle cx="1372" cy="522" r="24" fill="${skin2}"/><path d="M1130 900 C1120 760 1170 690 1250 690 C1330 690 1380 760 1370 900 Z" fill="${c2}" stroke="${c1}" stroke-width="10"/>
        <rect x="1135" y="520" width="34" height="190" rx="17" fill="${skin2}" transform="rotate(-22 1150 700)"/><rect x="1335" y="520" width="34" height="190" rx="17" fill="${skin2}" transform="rotate(22 1350 700)"/>
        <circle cx="1250" cy="620" r="62" fill="${skin2}"/><path d="M1190 600 Q1250 530 1312 600 Q1300 560 1250 552 Q1200 560 1190 600Z" fill="${HAIR[(seed >> 3) % HAIR.length]}"/>
        <ellipse cx="1250" cy="648" rx="20" ry="14" fill="#5a1d1d"/></g>
      <g class="sh-fan">
        <path d="M560 900 C545 720 610 640 720 640 C830 640 895 720 880 900 Z" fill="${c1}"/>
        <path d="M640 652 L720 720 L800 652" fill="none" stroke="${c2}" stroke-width="14"/>
        <text x="720" y="850" text-anchor="middle" font-size="120" font-weight="800" fill="${c2}" font-family="Barlow Condensed, sans-serif">${number}</text>
        <rect x="560" y="330" width="44" height="340" rx="22" fill="${skin}" transform="rotate(-8 582 660)"/>
        <rect x="836" y="330" width="44" height="340" rx="22" fill="${skin}" transform="rotate(8 858 660)"/>
        <circle cx="586" cy="338" r="30" fill="${skin}"/><circle cx="854" cy="338" r="30" fill="${skin}"/>
        <circle cx="720" cy="560" r="78" fill="${skin}"/>
        <path d="M644 540 Q720 450 798 540 Q790 490 720 478 Q650 490 644 540Z" fill="${hair}"/>
        <ellipse cx="720" cy="592" rx="24" ry="17" fill="#5a1d1d"/>
        <circle cx="692" cy="548" r="7" fill="#1a1a1a"/><circle cx="748" cy="548" r="7" fill="#1a1a1a"/>
      </g>`;
  }

  /**
   * A cut to a fan's sign. With live set, the 3D arena behind shows through, blurred, as the real crowd;
   * otherwise a drawn crowd fills the frame.
   */
  function fanCamHtml({ player, box, colors, teamName, city, seed, live = false }) {
    const sign = signFor(player, box, city, seed);
    const last = player.last || player.name;
    return `
      <div class="sh-fancam ${live ? 'live' : ''}" style="--c1:${colors[0]};--c2:${colors[1]}">
        <div class="sh-fancam-stage">
          <svg viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true">
            <defs><filter id="sh-blur"><feGaussianBlur stdDeviation="5"/></filter>
              <radialGradient id="sh-spot" cx="45%" cy="45%" r="70%"><stop offset="0" stop-color="#3b3f52"/><stop offset="1" stop-color="#07080d"/></radialGradient></defs>
            ${live ? '' : `<rect width="1600" height="900" fill="url(#sh-spot)"/><g filter="url(#sh-blur)">${crowdSvg(colors, seed)}</g>`}
            ${live ? '' : fanSvg(colors, seed, player.number)}
          </svg>
          <div class="sh-sign ${sign.withFace ? 'face' : ''}" style="--skin:${SKINS[seed % SKINS.length]}">${sign.withFace ? `<span class="sh-sign-face">${face(player)}</span>` : ''}<b>${esc(sign.text)}</b>${live ? '<i class="sh-grip l"></i><i class="sh-grip r"></i>' : ''}</div>
        </div>
        <span class="sh-bug">FAN CAM</span>
        <div class="sh-lower"><b>${esc(teamName)} fans</b><span>${esc(last)} has the building rocking</span></div>
      </div>`;
  }

  GM.ui.matchShow = { introSteps, introHtml, fanCamHtml, CAMERA_FOR, CROWD, hash };
})(window.GM = window.GM || {});
