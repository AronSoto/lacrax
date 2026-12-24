import { useT } from '@verbaly/react';
import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/context';
import { AiOrb } from '../../components/AiOrb';
import { modelsOf } from '../../lib/ais';

export function ModelMenu({
  value,
  note,
  onChange,
}: {
  value: string;
  note?: string;
  onChange: (m: string) => void;
}) {
  const t = useT();
  const models = modelsOf(t, useApp().account);
  const name = models.find((m) => m.id === value)?.name ?? value;
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    container.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus();
    const onOutside = (e: PointerEvent) => {
      if (!container.current?.contains(e.target as Node)) setOpen(false);
    };
    addEventListener('pointerdown', onOutside);
    return () => removeEventListener('pointerdown', onOutside);
  }, [open]);
  const closeMenu = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  return (
    <div
      ref={container}
      style={{ position: 'relative' }}
      onKeyDown={(e) => {
        if (!open) return;
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeMenu();
        } else if (e.key === 'Tab') setOpen(false);
        else if (step) {
          e.preventDefault();
          const o = [...container.current!.querySelectorAll<HTMLElement>('[role=menuitemradio]')];
          o[
            (o.indexOf(document.activeElement as HTMLElement) + step + o.length) % o.length
          ]?.focus();
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t`Model: ${name}`}
        onClick={() => setOpen(!open)}
      >
        <AiOrb ai="claude" />
        {name}
        <ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <div className="menu" role="menu" aria-label={t`Model`}>
          {models.map((x) => (
            <button
              key={x.id}
              type="button"
              role="menuitemradio"
              aria-checked={x.id === value}
              className="option"
              onClick={() => {
                onChange(x.id);
                closeMenu();
              }}
            >
              <span className="grow">
                <b style={{ display: 'block', fontWeight: 500 }}>{x.name}</b>
                <small className="muted">{x.note}</small>
              </span>
              {x.id === value && <Check size={16} aria-hidden />}
            </button>
          ))}
          {note && <p>{note}</p>}
        </div>
      )}
    </div>
  );
}
