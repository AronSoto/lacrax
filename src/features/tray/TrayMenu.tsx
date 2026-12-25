import { Inbox, Plus, Power, RefreshCw } from 'lucide-react';
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AiOrb } from '@lacrax/components/AiOrb';
import { Meter } from '@lacrax/components/ui/Meter';
import { Option } from '@lacrax/components/ui/Option';
import { useBackendEvent } from '@lacrax/hooks/useBackendEvent';
import { api, type TrayLine, type TrayPlan, type TrayWords } from '@lacrax/lib/api';
import { moveFocus } from '@lacrax/utils/focus';
import styles from './TrayMenu.module.css';

interface Line {
  key: string;
  does: TrayLine;
  icon: ReactNode;
  text: ReactNode;
}

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true };

// What is asked for without opening Lacrax. Its words are written by the window, in useTray.
export function TrayMenu() {
  const [words, setWords] = useState<TrayWords | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  useBackendEvent<TrayWords>('tray-words', setWords);
  useEffect(() => {
    // One that came meanwhile is newer.
    void api.trayWords().then((first) => setWords((now) => now ?? first));
  }, []);
  useLayoutEffect(() => {
    if (!words) return;
    document.documentElement.dataset.theme = words.theme;
    document.documentElement.lang = words.language;
    void api.fitTrayMenu(menu.current!.offsetHeight);
  }, [words]);
  // Each time it opens, with no line chosen: the arrows start from there.
  useEffect(() => {
    const start = () => menu.current?.focus();
    addEventListener('focus', start);
    return () => removeEventListener('focus', start);
  }, []);
  if (!words) return null;
  const close = () => void api.closeTrayMenu();
  return (
    <div
      className={styles.around}
      onClick={(e) => e.target === e.currentTarget && close()}
      onContextMenu={(e) => {
        e.preventDefault();
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={menu}
        role="menu"
        aria-label="Lacrax"
        tabIndex={-1}
        className={styles.menu}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
          moveFocus(e, '[role=menuitem]');
        }}
      >
        {groupsOf(words).map((lines, i) => (
          <Fragment key={lines[0]!.does}>
            {i > 0 && <hr />}
            {lines.map(({ key, does, icon, text }) => (
              <Option
                key={key}
                role="menuitem"
                className={styles.line}
                onClick={() => void api.pressTray(does)}
              >
                <span className={styles.icon}>{icon}</span>
                {text}
              </Option>
            ))}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

function groupsOf(words: TrayWords): Line[][] {
  const line = (does: TrayLine, icon: ReactNode, text: ReactNode, key: string = does) => ({
    key,
    does,
    icon,
    text,
  });
  const groups = [
    [
      line(
        'open',
        <Inbox {...ICON} />,
        <>
          <span className="grow">{words.open}</span>
          {words.waiting && (
            <span className={styles.waiting}>
              <i className="piece" />
              {words.waiting}
            </span>
          )}
        </>,
      ),
      line('new_task', <Plus {...ICON} />, words.new_task),
    ],
    words.plans.map((plan) => line('ais', <AiOrb ai={plan.ai} />, <Plan plan={plan} />, plan.ai)),
    [
      ...(words.update ? [line('update', <RefreshCw {...ICON} />, words.update)] : []),
      line('quit', <Power {...ICON} />, words.quit),
    ],
  ];
  return groups.filter((lines) => lines.length > 0);
}

const Plan = ({ plan: { name, used, words, tone } }: { plan: TrayPlan }) => (
  <>
    <span className={styles.name}>{name}</span>
    {used !== null && <Meter className={styles.meter} name={name} used={used} />}
    <span className={`${styles.words} ${tone}`}>{words}</span>
  </>
);
