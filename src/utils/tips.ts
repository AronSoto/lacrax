// Its text does not fit, and what is seen of it ends in "…".
const isCut = (x: Element) =>
  x.scrollWidth > x.clientWidth + 1 || x.scrollHeight > x.clientHeight + 1;

// A tip that repeats what can be read whole is only in the way.
export const saysMore = (x: HTMLElement) =>
  x.dataset.tip !== x.textContent.trim() || [x, ...x.querySelectorAll('*')].some(isCut);

interface Size {
  width: number;
  height: number;
}
const GAP = 6;
const EDGE = 8;

// Under what it talks about, or over it when there is no room, and always whole.
export function spotFor(of: DOMRect, tip: Size, screen: Size) {
  const within = (wanted: number, own: number, all: number) =>
    Math.max(EDGE, Math.min(wanted, all - EDGE - own));
  const below = of.bottom + GAP;
  const fits = below + tip.height <= screen.height - EDGE;
  return {
    x: within(of.left + of.width / 2 - tip.width / 2, tip.width, screen.width),
    y: within(fits ? below : of.top - GAP - tip.height, tip.height, screen.height),
  };
}
