/**
 * Interactive monochrome dot-grid background for desktop fine-pointer devices.
 * Ported directly from tori's `dot-grid.ts` + `InteractiveDotGrid.tsx`.
 * Zero CPU when idle; automatically disabled on touch or reduced-motion devices.
 */

const GRID_STEP = 20;
const GRID_HALF_STEP = GRID_STEP / 2;
const CURSOR_RADIUS = 148;
const CURSOR_MAX_PUSH = 5.2;
const DOT_BASE_RADIUS = 1;
const DOT_MAX_RADIUS = 2.25;

const WAVE_MAX_RADIUS = 190;
const WAVE_DURATION_MS = 380;
const WAVE_WIDTH = 46;
const WAVE_MAX_PUSH = 3.8;

const PUSH_PEAK = 0.4 * 0.6 * Math.sqrt(0.6);
const INV_PUSH_PEAK = 1 / PUSH_PEAK;

const FINE_HOVER_QUERY = '(hover: hover) and (pointer: fine)';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

const MAX_ACTIVE_WAVES = 6;
const IDLE_SETTLE_MS = 60;
const POS_EPSILON = 0.15;
const PRESENCE_EPSILON = 0.004;
const TWO_PI = Math.PI * 2;

const PALETTE = {
  ink: 'rgb(228, 228, 228)',
  restAlpha: 0.09,
  peakAlpha: 0.5,
  crosshairAlpha: 0.28
};

function dotReaction(dx, dy, radius = CURSOR_RADIUS, maxPush = CURSOR_MAX_PUSH) {
  const distSq = dx * dx + dy * dy;
  if (distSq >= radius * radius) return { offsetX: 0, offsetY: 0, proximity: 0 };

  const dist = Math.sqrt(distSq);
  const u = 1 - dist / radius;
  const proximity = u * u * (3 - 2 * u);

  if (maxPush === 0 || dist === 0) {
    return { offsetX: 0, offsetY: 0, proximity };
  }

  const scale = (maxPush * u * Math.sqrt(u) * INV_PUSH_PEAK) / radius;
  return { offsetX: dx * scale, offsetY: dy * scale, proximity };
}

function waveOffset(dist, waveRadius, waveWidth, strength) {
  if (dist < 0 || waveWidth <= 0 || strength <= 0) return 0;
  const halfWidth = waveWidth * 0.5;
  const delta = Math.abs(dist - waveRadius);
  if (delta >= halfWidth) return 0;
  return strength * 0.5 * (1 + Math.cos((Math.PI * delta) / halfWidth));
}

function easeOutCubic(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

function scrollGridOffset(scrollPos, step = GRID_STEP) {
  const mod = ((scrollPos % step) + step) % step;
  return mod === 0 ? 0 : -mod;
}

function buildRestPattern(ctx, dpr) {
  const canScale = typeof DOMMatrix !== 'undefined' && typeof CanvasPattern !== 'undefined';
  const tileScale = canScale ? dpr : 1;
  const tileSize = Math.max(1, Math.round(GRID_STEP * tileScale));

  const tile = document.createElement('canvas');
  tile.width = tileSize;
  tile.height = tileSize;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  tctx.setTransform(tileScale, 0, 0, tileScale, 0, 0);
  tctx.fillStyle = PALETTE.ink;
  tctx.globalAlpha = PALETTE.restAlpha;
  tctx.beginPath();
  tctx.arc(GRID_HALF_STEP, GRID_HALF_STEP, DOT_BASE_RADIUS, 0, TWO_PI);
  tctx.fill();

  const pattern = ctx.createPattern(tile, 'repeat');
  if (pattern && canScale && typeof pattern.setTransform === 'function') {
    pattern.setTransform(new DOMMatrix().scale(1 / tileScale));
  }
  return pattern;
}

export function initDotGrid(onCoords) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  const hoverMq = window.matchMedia(FINE_HOVER_QUERY);
  const motionMq = window.matchMedia(REDUCED_MOTION_QUERY);
  if (!hoverMq.matches || motionMq.matches) return;

  const canvas = document.getElementById('dot-grid-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const root = document.documentElement;
  root.dataset.dotGrid = 'active';

  let viewW = 0;
  let viewH = 0;
  let dpr = 1;
  let restPattern = null;

  let targetX = 0;
  let targetY = 0;
  let curX = 0;
  let curY = 0;
  let pointerInside = false;
  let pointerPresence = 0;
  let lastMoveTime = 0;
  let lastFrameTime = 0;
  let rafId = 0;

  const waves = [];
  const activeWaves = [];
  const dirtyBoxes = [];

  const resizeCanvas = () => {
    const nextW = window.innerWidth;
    const nextH = window.innerHeight;
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    const dprChanged = nextDpr !== dpr;
    viewW = nextW;
    viewH = nextH;
    dpr = nextDpr;
    canvas.width = Math.max(1, Math.round(viewW * dpr));
    canvas.height = Math.max(1, Math.round(viewH * dpr));
    if (dprChanged || !restPattern) {
      restPattern = buildRestPattern(ctx, dpr);
    }
  };

  const pushDirtyBox = (cx, cy, radius, originX, originY, maxCol, maxRow) => {
    const c0 = Math.max(0, Math.floor((cx - radius - originX - GRID_HALF_STEP) / GRID_STEP));
    const c1 = Math.min(maxCol, Math.ceil((cx + radius - originX - GRID_HALF_STEP) / GRID_STEP));
    const r0 = Math.max(0, Math.floor((cy - radius - originY - GRID_HALF_STEP) / GRID_STEP));
    const r1 = Math.min(maxRow, Math.ceil((cy + radius - originY - GRID_HALF_STEP) / GRID_STEP));
    if (c0 <= c1 && r0 <= r1) {
      dirtyBoxes.push({ c0, c1, r0, r1 });
    }
  };

  const drawFrame = (now) => {
    if (viewW <= 0 || viewH <= 0) return;

    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    const originX = scrollGridOffset(scrollX, GRID_STEP);
    const originY = scrollGridOffset(scrollY, GRID_STEP);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewW, viewH);

    if (restPattern) {
      ctx.save();
      ctx.translate(originX, originY);
      ctx.fillStyle = restPattern;
      ctx.fillRect(-originX, -originY, viewW, viewH);
      ctx.restore();
    }

    activeWaves.length = 0;
    for (let i = waves.length - 1; i >= 0; i--) {
      const w = waves[i];
      const elapsed = now - w.start;
      if (elapsed >= WAVE_DURATION_MS) {
        waves.splice(i, 1);
        continue;
      }
      const progress = Math.max(0, elapsed / WAVE_DURATION_MS);
      const inv = 1 - progress;
      activeWaves.push({
        x: w.docX - scrollX,
        y: w.docY - scrollY,
        radius: easeOutCubic(progress) * WAVE_MAX_RADIUS,
        strength: inv * inv
      });
    }

    const hasPointer = pointerPresence > PRESENCE_EPSILON;
    if (!hasPointer && activeWaves.length === 0) return;

    const maxCol = Math.ceil((viewW - originX) / GRID_STEP);
    const maxRow = Math.ceil((viewH - originY) / GRID_STEP);

    dirtyBoxes.length = 0;
    if (hasPointer) {
      pushDirtyBox(curX, curY, CURSOR_RADIUS + GRID_STEP, originX, originY, maxCol, maxRow);
    }
    for (let i = 0; i < activeWaves.length; i++) {
      const aw = activeWaves[i];
      pushDirtyBox(aw.x, aw.y, aw.radius + WAVE_WIDTH * 0.5 + GRID_STEP, originX, originY, maxCol, maxRow);
    }

    if (dirtyBoxes.length === 0) return;

    for (let i = 0; i < dirtyBoxes.length; i++) {
      const b = dirtyBoxes[i];
      ctx.clearRect(
        originX + b.c0 * GRID_STEP,
        originY + b.r0 * GRID_STEP,
        (b.c1 - b.c0 + 1) * GRID_STEP,
        (b.r1 - b.r0 + 1) * GRID_STEP
      );
    }

    const alphaSpan = PALETTE.peakAlpha - PALETTE.restAlpha;
    const radiusSpan = DOT_MAX_RADIUS - DOT_BASE_RADIUS;
    const maxAlpha = Math.min(0.68, PALETTE.peakAlpha + 0.08);
    const maxDotRadius = DOT_MAX_RADIUS + 0.35;

    ctx.fillStyle = PALETTE.ink;
    for (let bi = 0; bi < dirtyBoxes.length; bi++) {
      const b = dirtyBoxes[bi];
      for (let r = b.r0; r <= b.r1; r++) {
        const baseY = originY + GRID_HALF_STEP + r * GRID_STEP;
        for (let c = b.c0; c <= b.c1; c++) {
          let seen = false;
          for (let j = 0; j < bi; j++) {
            const prev = dirtyBoxes[j];
            if (c >= prev.c0 && c <= prev.c1 && r >= prev.r0 && r <= prev.r1) {
              seen = true;
              break;
            }
          }
          if (seen) continue;

          const baseX = originX + GRID_HALF_STEP + c * GRID_STEP;
          let ox = 0;
          let oy = 0;
          let radius = DOT_BASE_RADIUS;
          let alpha = PALETTE.restAlpha;

          if (hasPointer) {
            const react = dotReaction(baseX - curX, baseY - curY);
            if (react.proximity > 0) {
              ox += react.offsetX * pointerPresence;
              oy += react.offsetY * pointerPresence;
              const p = react.proximity * pointerPresence;
              radius += radiusSpan * p;
              alpha += alphaSpan * p;
            }
          }

          for (let wi = 0; wi < activeWaves.length; wi++) {
            const aw = activeWaves[wi];
            const wdx = baseX - aw.x;
            const wdy = baseY - aw.y;
            const dist = Math.hypot(wdx, wdy);
            const wAmp = waveOffset(dist, aw.radius, WAVE_WIDTH, aw.strength);
            if (wAmp > 0) {
              if (dist > 0.001) {
                const push = (wAmp * WAVE_MAX_PUSH) / dist;
                ox += wdx * push;
                oy += wdy * push;
              }
              radius += wAmp * 0.75;
              alpha += wAmp * 0.24;
            }
          }

          if (radius > maxDotRadius) radius = maxDotRadius;
          if (alpha > maxAlpha) alpha = maxAlpha;

          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(baseX + ox, baseY + oy, radius, 0, TWO_PI);
          ctx.fill();
        }
      }
    }

    // Razor-sharp 5px crosshair snapped to nearest grid dot
    if (hasPointer) {
      const snapX = Math.round(
        originX + GRID_HALF_STEP + Math.round((curX - originX - GRID_HALF_STEP) / GRID_STEP) * GRID_STEP
      );
      const snapY = Math.round(
        originY + GRID_HALF_STEP + Math.round((curY - originY - GRID_HALF_STEP) / GRID_STEP) * GRID_STEP
      );
      ctx.globalAlpha = PALETTE.crosshairAlpha * pointerPresence;
      ctx.fillRect(snapX - 2, snapY, 5, 1);
      ctx.fillRect(snapX, snapY - 2, 1, 2);
      ctx.fillRect(snapX, snapY + 1, 1, 2);
    }

    ctx.globalAlpha = 1;
  };

  const tick = (now) => {
    rafId = 0;
    if (document.hidden) return;

    const dt = lastFrameTime > 0 ? Math.min(50, Math.max(0, now - lastFrameTime)) : 16;
    lastFrameTime = now;

    const targetPresence = pointerInside ? 1 : 0;
    const posFactor = 1 - Math.exp(-dt * 0.022);
    const presenceFactor = 1 - Math.exp(-dt * (pointerInside ? 0.024 : 0.012));

    curX += (targetX - curX) * posFactor;
    curY += (targetY - curY) * posFactor;
    pointerPresence += (targetPresence - pointerPresence) * presenceFactor;

    const posDelta = Math.hypot(targetX - curX, targetY - curY);
    const presenceDelta = Math.abs(targetPresence - pointerPresence);
    const idleEnough = !pointerInside || now - lastMoveTime > IDLE_SETTLE_MS;

    if (posDelta < POS_EPSILON) {
      curX = targetX;
      curY = targetY;
    }
    if (presenceDelta < PRESENCE_EPSILON) {
      pointerPresence = targetPresence;
    }

    drawFrame(now);

    if (waves.length > 0 || posDelta >= POS_EPSILON || presenceDelta >= PRESENCE_EPSILON || !idleEnough) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      lastFrameTime = 0;
    }
  };

  const scheduleFrame = () => {
    if (document.hidden || rafId !== 0) return;
    rafId = window.requestAnimationFrame(tick);
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      targetX = e.clientX;
      targetY = e.clientY;
      if (!pointerInside && pointerPresence <= PRESENCE_EPSILON) {
        curX = targetX;
        curY = targetY;
      }
      pointerInside = true;
      lastMoveTime = performance.now();
      if (onCoords) onCoords(Math.round(targetX), Math.round(targetY));
      scheduleFrame();
    },
    { passive: true }
  );

  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch') return;
      const now = performance.now();
      targetX = e.clientX;
      targetY = e.clientY;
      pointerInside = true;
      lastMoveTime = now;
      if (waves.length >= MAX_ACTIVE_WAVES) waves.shift();
      waves.push({ docX: e.clientX + window.scrollX, docY: e.clientY + window.scrollY, start: now });
      scheduleFrame();
    },
    { passive: true }
  );

  const onExit = () => {
    if (!pointerInside && pointerPresence <= PRESENCE_EPSILON) return;
    pointerInside = false;
    scheduleFrame();
  };

  root.addEventListener('mouseleave', onExit, { passive: true });
  window.addEventListener('blur', onExit, { passive: true });
  window.addEventListener('scroll', scheduleFrame, { passive: true });
  window.addEventListener('resize', () => {
    resizeCanvas();
    scheduleFrame();
  }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && rafId !== 0) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
      lastFrameTime = 0;
      waves.length = 0;
    } else if (!document.hidden) {
      scheduleFrame();
    }
  });

  resizeCanvas();
  drawFrame(performance.now());
}
