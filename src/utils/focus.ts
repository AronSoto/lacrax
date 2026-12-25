interface Pressed {
  key: string;
  currentTarget: HTMLElement;
  preventDefault: () => void;
}

// In a menu, the arrows go from one line to the next, and around.
export function moveFocus(e: Pressed, lines: string) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>(lines)];
  const now = all.indexOf(document.activeElement as HTMLElement);
  // With none focused, up is the last one.
  all.at(Math.max(now + step, -1) % all.length)?.focus();
}
