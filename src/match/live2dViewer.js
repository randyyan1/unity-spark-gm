(function (GM) {
  'use strict';

  GM.match = GM.match || {};

  let matchAnimId = null;

  function stopMatchLoop() {
    if (matchAnimId) {
      cancelAnimationFrame(matchAnimId);
      matchAnimId = null;
    }
  }

  /**
   * Match viewer adapter: isolates 2D canvas rendering from front-office state.
   * Can be swapped for a tactical 2D engine, Three.js 3D court, or Unity bridge.
   */
  function startLiveMatchCanvas({ canvas, homeScoreEl, awayScoreEl, clockEl }) {
    stopMatchLoop();
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let t = 0;
    let homePts = 0;
    let awayPts = 0;
    const ball = { x: 480, y: 270, vx: 3.4, vy: 1.9 };

    function drawCourt() {
      if (!document.body.contains(canvas)) {
        stopMatchLoop();
        return;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#0f362a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 3;
      ctx.strokeRect(48, 36, canvas.width - 96, canvas.height - 72);

      // Half court
      ctx.beginPath();
      ctx.moveTo(canvas.width / 2, 36);
      ctx.lineTo(canvas.width / 2, canvas.height - 36);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(canvas.width / 2, canvas.height / 2, 70, 0, Math.PI * 2);
      ctx.stroke();

      // Paint boxes
      ctx.strokeRect(48, 175, 160, 190);
      ctx.strokeRect(canvas.width - 208, 175, 160, 190);

      // Players
      for (let i = 0; i < 5; i++) {
        const hx = 220 + Math.sin(t * 0.03 + i) * 140;
        const hy = 120 + i * 72 + Math.cos(t * 0.02 + i) * 16;
        ctx.fillStyle = '#10b981';
        ctx.beginPath();
        ctx.arc(hx, hy, 14, 0, Math.PI * 2);
        ctx.fill();

        const ax = 740 + Math.cos(t * 0.03 + i) * 140;
        const ay = 120 + i * 72 + Math.sin(t * 0.02 + i) * 16;
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(ax, ay, 14, 0, Math.PI * 2);
        ctx.fill();
      }

      // Ball
      ball.x += ball.vx;
      ball.y += ball.vy;
      if (ball.x < 70 || ball.x > canvas.width - 70) {
        ball.vx *= -1;
        if (Math.random() < 0.5) homePts += Math.random() < 0.35 ? 3 : 2;
        else awayPts += Math.random() < 0.35 ? 3 : 2;
      }
      if (ball.y < 58 || ball.y > canvas.height - 58) ball.vy *= -1;

      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, 10, 0, Math.PI * 2);
      ctx.fill();

      if (homeScoreEl && awayScoreEl && clockEl) {
        homeScoreEl.textContent = homePts;
        awayScoreEl.textContent = awayPts;
        const q = Math.min(4, 1 + Math.floor(t / 300));
        clockEl.textContent = `Q${q} • LIVE`;
      }

      t += 1;
      matchAnimId = requestAnimationFrame(drawCourt);
    }

    drawCourt();
  }

  function finishLiveMatch(homeId, awayId) {
    const { CBA } = GM.data;
    const { getState, getTeam, saveState } = GM.core;
    stopMatchLoop();

    const state = getState();
    const isPlayoff = state.phaseIndex === 5;
    const res = GM.sim.simGamePair(homeId, awayId, { isPlayoff });
    if (state.phaseIndex === 0) state.phaseIndex = 1;
    if (!isPlayoff && state.gamesPlayed < CBA.REG_GAMES) {
      state.gamesPlayed += 1;
      if (state.gamesPlayed >= CBA.REG_GAMES) {
        state.phaseIndex = 5;
        GM.sim.setupPlayoffs();
      } else if (state.gamesPlayed >= 58 && state.phaseIndex < 3) {
        state.phaseIndex = 3;
      } else if (state.gamesPlayed >= 52 && state.phaseIndex < 2) {
        state.phaseIndex = 2;
      }
    }
    state.dayOfYear = (state.dayOfYear || 1) + 1;
    saveState();

    return {
      res,
      message: `Final: ${getTeam(homeId).short} ${res.hScore} – ${res.aScore} ${getTeam(awayId).short}`
    };
  }

  Object.assign(GM.match, {
    stopMatchLoop,
    startLiveMatchCanvas,
    finishLiveMatch
  });
})(window.GM = window.GM || {});
