(function (GM) {
  'use strict';

  GM.match = GM.match || {};

  /** Flat tactics-board view of a playback frame. Also the fallback when 3D graphics are unavailable. */
  function createCourt2D({ canvas, match, colors, onPick }) {
    const ctx = canvas.getContext('2d');
    let scale = 1;
    let ox = 0;
    let oy = 0;
    let last = null;

    const X = x => ox + x * scale;
    const Z = z => oy + z * scale;

    function resize(insets = {}) {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const left = insets.left || 0;
      const right = insets.right || 0;
      const top = insets.top || 0;
      const bottom = insets.bottom || 0;
      const fw = w - left - right;
      const fh = h - top - bottom;
      scale = Math.max(2, Math.min(fw / 100, fh / 56));
      ox = left + fw / 2;
      oy = top + fh / 2;
    }

    function court() {
      ctx.fillStyle = '#0a101c';
      ctx.fillRect(0, 0, canvas.clientWidth, canvas.clientHeight);
      ctx.fillStyle = '#c08a55';
      ctx.fillRect(X(-47), Z(-25), 94 * scale, 50 * scale);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = Math.max(1, scale * 0.17);
      ctx.strokeRect(X(-47), Z(-25), 94 * scale, 50 * scale);
      ctx.beginPath();
      ctx.moveTo(X(0), Z(-25));
      ctx.lineTo(X(0), Z(25));
      ctx.moveTo(X(6), Z(0));
      ctx.arc(X(0), Z(0), 6 * scale, 0, Math.PI * 2);
      ctx.stroke();
      [1, -1].forEach(s => {
        ctx.fillStyle = `${colors[0][0]}66`;
        ctx.fillRect(Math.min(X(47 * s), X(28 * s)), Z(-8), 19 * scale, 16 * scale);
        ctx.strokeRect(Math.min(X(47 * s), X(28 * s)), Z(-8), 19 * scale, 16 * scale);
        ctx.beginPath();
        ctx.arc(X(28 * s), Z(0), 6 * scale, 0, Math.PI * 2);
        ctx.stroke();
        const a = Math.asin(22 / 23.75);
        const facing = s > 0 ? Math.PI : 0;
        ctx.beginPath();
        ctx.moveTo(X(47 * s), Z(-22));
        ctx.lineTo(X((41.75 - Math.cos(a) * 23.75) * s), Z(-22));
        ctx.moveTo(X(47 * s), Z(22));
        ctx.lineTo(X((41.75 - Math.cos(a) * 23.75) * s), Z(22));
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(X(41.75 * s), Z(0), 23.75 * scale, facing - a, facing + a);
        ctx.stroke();
        ctx.beginPath();
        ctx.strokeStyle = '#ff6b2c';
        ctx.arc(X(41.75 * s), Z(0), 0.9 * scale, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      });
    }

    function render(frame, options = {}) {
      last = frame;
      court();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      frame.players.forEach(p => {
        const info = match.sides[p.side].players[p.id];
        const r = scale * 1.55;
        ctx.beginPath();
        ctx.arc(X(p.x), Z(p.z), r, 0, Math.PI * 2);
        ctx.fillStyle = p.side === 0 ? '#f4f4f0' : colors[1][0];
        ctx.fill();
        ctx.lineWidth = scale * 0.32;
        ctx.strokeStyle = p.id === options.selected ? '#facc15' : p.side === 0 ? colors[0][0] : colors[1][1];
        ctx.stroke();
        ctx.fillStyle = p.side === 0 ? colors[0][0] : '#ffffff';
        ctx.font = `700 ${Math.max(9, scale * 1.5)}px Inter, sans-serif`;
        ctx.fillText(info.number, X(p.x), Z(p.z) + 0.5);
        ctx.fillStyle = 'rgba(15,10,5,0.85)';
        ctx.font = `600 ${Math.max(9, scale * 1.15)}px Inter, sans-serif`;
        ctx.fillText(info.last, X(p.x), Z(p.z) + r + scale * 0.95);
      });
      ctx.beginPath();
      ctx.arc(X(frame.ball.x), Z(frame.ball.z), scale * (0.62 + frame.ball.y * 0.035), 0, Math.PI * 2);
      ctx.fillStyle = '#f97316';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#431407';
      ctx.stroke();
    }

    function onClick(e) {
      if (!last || !onPick) return;
      const box = canvas.getBoundingClientRect();
      const x = (e.clientX - box.left - ox) / scale;
      const z = (e.clientY - box.top - oy) / scale;
      const hit = last.players
        .map(p => ({ p, d: Math.hypot(p.x - x, p.z - z) }))
        .sort((a, b) => a.d - b.d)[0];
      if (hit && hit.d < 3) onPick(hit.p.id);
    }
    canvas.addEventListener('click', onClick);

    return {
      kind: '2d',
      render,
      resize,
      setCamera() {},
      dispose() { canvas.removeEventListener('click', onClick); }
    };
  }

  GM.match.createCourt2D = createCourt2D;
})(window.GM = window.GM || {});
