const LASTS = 120;

const isCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// React takes it away at once. The same node, already of nobody, leaves the way it came.
export function farewell(el: HTMLElement, isOverAll = false) {
  const home = isOverAll ? document.body : el.parentElement;
  // Where nothing moves, as in the tests, or with nobody looking, its animation would never end.
  if (!home || !el.showPopover || document.hidden || isCalm()) return;
  queueMicrotask(() => {
    // Something else took it away, or it is still there.
    if (el.isConnected || !home.isConnected) return;
    el.inert = true;
    el.setAttribute('aria-hidden', 'true');
    if (isOverAll) el.popover = 'manual';
    home.append(el);
    if (isOverAll) el.showPopover();
    const how = { duration: LASTS, easing: 'ease-in', fill: 'forwards' } as const;
    const { translate, scale } = { translate: '0 4px', scale: '0.985' };
    if (isOverAll) el.animate({ opacity: [1, 0] }, { ...how, pseudoElement: '::backdrop' });
    void el.animate({ opacity: 0, translate, scale }, how).finished.finally(() => el.remove());
  });
}
