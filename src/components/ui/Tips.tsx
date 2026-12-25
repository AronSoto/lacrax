import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { saysMore, spotFor } from '@lacrax/utils/tips';
import styles from './Tips.module.css';

const WAIT = 500;

// What a control says when the mouse or the keyboard stays on it, from its `data-tip`.
export function Tips() {
  const box = useRef<HTMLDivElement>(null);
  const [from, setFrom] = useState<HTMLElement | null>(null);

  useEffect(() => {
    let timer = 0;
    let on: HTMLElement | null = null;
    const leave = () => {
      clearTimeout(timer);
      on = null;
      setFrom(null);
    };
    const come = (next: HTMLElement | null) => {
      if (next === on) return;
      leave();
      on = next;
      if (next)
        timer = window.setTimeout(() => {
          if (next.isConnected && saysMore(next)) setFrom(next);
        }, WAIT);
    };
    const tipped = (e: Event) =>
      e.target instanceof Element ? e.target.closest<HTMLElement>('[data-tip]') : null;
    const onOver = (e: Event) => come(tipped(e));
    // A click also focuses, and whoever presses already knows what it is.
    const onFocus = (e: Event) =>
      (e.target as Element).matches(':focus-visible') && come(tipped(e));
    const gone = ['pointerdown', 'keydown', 'focusout', 'scroll', 'blur'];
    addEventListener('pointerover', onOver);
    addEventListener('focusin', onFocus);
    for (const name of gone) addEventListener(name, leave, true);
    return () => {
      leave();
      removeEventListener('pointerover', onOver);
      removeEventListener('focusin', onFocus);
      for (const name of gone) removeEventListener(name, leave, true);
    };
  }, []);

  useLayoutEffect(() => {
    const tip = box.current;
    if (!from || !tip) return;
    // Over everything, also a dialog. Where there are no popovers, as in the tests, it is there.
    tip.showPopover?.();
    const { x, y } = spotFor(from.getBoundingClientRect(), tip.getBoundingClientRect(), {
      width: innerWidth,
      height: innerHeight,
    });
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
    return () => tip.hidePopover?.();
  }, [from]);

  return (
    <div ref={box} popover="manual" role="tooltip" className={styles.tip}>
      {from?.dataset.tip}
    </div>
  );
}
