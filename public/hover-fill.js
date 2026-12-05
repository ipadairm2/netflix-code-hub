/**
 * Position-aware hover fill (matching tori's src/lib/hover-fill.ts).
 * Records pointer entry/exit coordinates on `.fx` elements; all motion lives in CSS.
 */

export function fillDiameter(x, y, width, height) {
  return Math.ceil(2 * Math.hypot(Math.max(x, width - x), Math.max(y, height - y)));
}

export function trackFill(e, entering) {
  if (e.pointerType === 'touch' || globalThis.matchMedia?.('(hover: none)').matches) {
    return;
  }
  const el = e.target?.closest?.('.fx');
  if (!el || el.contains(e.relatedTarget)) {
    return;
  }
  const box = el.getBoundingClientRect();
  const x = e.clientX - box.left;
  const y = e.clientY - box.top;
  el.style.setProperty('--fx-x', `${x}px`);
  el.style.setProperty('--fx-y', `${y}px`);
  el.style.setProperty('--fx-d', `${fillDiameter(x, y, box.width, box.height)}px`);
  el.style.setProperty('--fx-ix', String(Math.max(0, Math.round(x))));
  el.style.setProperty('--fx-iy', String(Math.max(0, Math.round(y))));
  if (entering) {
    el.dataset.fxOn = '';
    void el.offsetWidth;
    el.dataset.fxIn = '';
  } else {
    delete el.dataset.fxIn;
  }
}

export function initHoverFill() {
  document.addEventListener('pointerover', (e) => trackFill(e, true), { passive: true });
  document.addEventListener('pointerout', (e) => trackFill(e, false), { passive: true });
}
