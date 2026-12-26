import { useState } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './ResizeHandle.module.css';

// Let go this far below its smallest width, the panel folds.
const FOLDS_AT = 60;

// Edge that resizes a panel, by dragging or with the arrow keys.
export function ResizeHandle({
  name,
  edge = 'right',
  value,
  min,
  max,
  onChange,
  onFold,
}: {
  name: string;
  // The side of the panel where it is: that is where it grows to.
  edge?: 'left' | 'right';
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
  onFold?: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const grows = edge === 'left' ? -1 : 1;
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
      data-dragging={dragging || undefined}
      className={classes(styles.handle, dragging && styles.dragging)}
      onKeyDown={(e) => {
        const d = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
        if (d) {
          e.preventDefault();
          const next = clamp(value + d * grows);
          if (next !== value) onChange(next);
        }
      }}
      onPointerDown={(e) => {
        const el = e.currentTarget;
        const beside = edge === 'left' ? el.nextElementSibling : el.previousElementSibling;
        const panel = beside as HTMLElement;
        const x = e.clientX;
        let wanted = value;
        el.setPointerCapture(e.pointerId);
        setDragging(true);
        // Dragging only moves the panel; the width is saved on release.
        const onMove = (m: PointerEvent) => {
          wanted = value + (m.clientX - x) * grows;
          panel.style.width = `${clamp(wanted)}px`;
        };
        el.addEventListener('pointermove', onMove);
        el.addEventListener(
          'lostpointercapture',
          () => {
            el.removeEventListener('pointermove', onMove);
            setDragging(false);
            if (onFold && wanted < min - FOLDS_AT) onFold();
            else if (clamp(wanted) !== value) onChange(clamp(wanted));
          },
          { once: true },
        );
      }}
    />
  );
}
