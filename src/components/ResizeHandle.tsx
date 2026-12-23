import { useState } from 'react';

// Edge that resizes a panel, by dragging or with the arrow keys.
export function ResizeHandle({
  name,
  value,
  min,
  max,
  reversed,
  onChange,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  reversed?: boolean;
  onChange: (n: number) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const clamp = (n: number) => Math.round(Math.min(max, Math.max(min, n)));
  const sign = reversed ? -1 : 1;
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={name}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      className={`resize-handle ${dragging ? 'dragging' : ''}`}
      onKeyDown={(e) => {
        const d = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
        if (d) {
          e.preventDefault();
          onChange(clamp(value + d * sign));
        }
      }}
      onPointerDown={(e) => {
        const el = e.currentTarget;
        const panel = (reversed ? el.nextElementSibling : el.previousElementSibling) as HTMLElement;
        const x = e.clientX;
        let n = value;
        el.setPointerCapture(e.pointerId);
        setDragging(true);
        // Dragging only moves the panel; the width is saved on release.
        const onMove = (m: PointerEvent) => {
          n = clamp(value + (m.clientX - x) * sign);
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
