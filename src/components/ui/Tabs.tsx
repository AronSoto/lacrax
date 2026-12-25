import { classes } from '@lacrax/utils/classes';
import styles from './Tabs.module.css';

// The parts of a page. What each one shows is of who holds them: `panelOf` is what it carries.
export function Tabs<Id extends string>({
  id,
  name,
  tabs,
  chosen,
  className,
  onChoose,
}: {
  // Tells these from the others of the page.
  id: string;
  name: string;
  tabs: (readonly [Id, string])[];
  chosen: Id;
  className?: string;
  onChoose: (tab: Id) => void;
}) {
  return (
    <div
      className={classes(styles.tabs, className)}
      role="tablist"
      aria-label={name}
      onKeyDown={(e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        const now = tabs.findIndex(([tab]) => tab === chosen);
        const next = (now + step + tabs.length) % tabs.length;
        onChoose(tabs[next]![0]);
        (e.currentTarget.children[next] as HTMLElement).focus();
      }}
    >
      {tabs.map(([tab, label]) => (
        <button
          key={tab}
          role="tab"
          id={`${id}-${tab}`}
          aria-controls={`${id}-panel`}
          aria-selected={tab === chosen}
          tabIndex={tab === chosen ? 0 : -1}
          onClick={() => onChoose(tab)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export const panelOf = (id: string, chosen: string) => ({
  role: 'tabpanel',
  id: `${id}-panel`,
  'aria-labelledby': `${id}-${chosen}`,
});
