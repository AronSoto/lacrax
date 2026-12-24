import { useState } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './ResizeHandle.module.css';

// Edge that resizes a panel, by dragging or with the arrow keys.
export function ResizeHandle({
  name,
  value,
  min,
  max,
  onChange,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const clamp = (n: number) => Math.round(Math.min(max, Math.max(min, n)));
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={name}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      className={classes(styles.handle, dragging && styles.dragging)}
      onKeyDown={(e) => {
        const d = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
        if (d) {
          e.preventDefault();
          onChange(clamp(value + d));
        }
      }}
      onPointerDown={(e) => {
        const el = e.currentTarget;
        const panel = el.previousElementSibling as HTMLElement;
        const x = e.clientX;
        let n = value;
        el.setPointerCapture(e.pointerId);
        setDragging(true);
        // Dragging only moves the panel; the width is saved on release.
        const onMove = (m: PointerEvent) => {
          n = clamp(value + m.clientX - x);
          panel.style.width = `${n}px`;
        };
        el.addEventListener('pointermove', onMove);
        el.addEventListener(
          'lostpointercapture',
          () => {
            el.removeEventListener('pointermove', onMove);
            setDragging(false);
            if (n !== value) onChange(n);
          },
          { once: true },
        );
      }}
    />
  );
}
