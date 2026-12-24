import { useT } from '@verbaly/react';
import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { AiOrb } from '@lacrax/components/AiOrb';
import { Button } from '@lacrax/components/ui/Button';
import { Option } from '@lacrax/components/ui/Option';
import { modelsOf } from '@lacrax/utils/ais';
import styles from './ModelMenu.module.css';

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
      className={styles.model}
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
      <Button
        ref={buttonRef}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t`Model: ${name}`}
        onClick={() => setOpen(!open)}
      >
        <AiOrb ai="claude" />
        {name}
        <ChevronDown size={14} aria-hidden />
      </Button>
      {open && (
        <div className={styles.menu} role="menu" aria-label={t`Model`}>
          {models.map((x) => (
            <Option
              key={x.id}
              role="menuitemradio"
              aria-checked={x.id === value}
              className={styles.choice}
              onClick={() => {
                onChange(x.id);
                closeMenu();
              }}
            >
              <span className="grow">
                <b>{x.name}</b>
                <small className="muted">{x.note}</small>
              </span>
              {x.id === value && <Check size={16} aria-hidden />}
            </Option>
          ))}
          {note && <p>{note}</p>}
        </div>
      )}
    </div>
  );
}
