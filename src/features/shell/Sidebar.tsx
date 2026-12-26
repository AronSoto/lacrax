import { useT } from '@verbaly/react';
import { Plus, SlidersHorizontal } from 'lucide-react';
import { useApp } from '@lacrax/state/context';
import { Button } from '@lacrax/components/ui/Button';
import { Option } from '@lacrax/components/ui/Option';
import { AiList } from '@lacrax/features/ais/AiList';
import { ownAis } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { AgentSection } from './AgentSection';
import { ChatSection } from './ChatSection';
import { ProjectSection } from './ProjectSection';
import styles from './Sidebar.module.css';

// Whoever works for the person, where, and what they talk about. What waits has the orange piece.
export function Sidebar({ width }: { width: number }) {
  const app = useApp();
  const t = useT();
  const newChat = t`New chat`;
  const settings = t`Settings`;
  return (
    <aside
      className={styles.sidebar}
      data-folded={app.folded || undefined}
      style={app.folded ? undefined : { width }}
    >
      <Button
        className={styles.new}
        tip={`${newChat} (Ctrl N)`}
        aria-current={app.view === 'home' ? 'page' : undefined}
        onClick={app.goHome}
      >
        <Plus size={16} aria-hidden />
        <span className="grow label">{newChat}</span>
        <kbd className="unfolded-only" aria-hidden>
          Ctrl N
        </kbd>
      </Button>
      <AgentSection />
      <ProjectSection />
      <ChatSection />
      <div className={styles.space} />
      <section aria-labelledby="sidebar-ais">
        <h2 id="sidebar-ais" className={classes(styles.aisTitle, 'label')}>{t`Your AIs`}</h2>
        <AiList ais={ownAis(app.ais)} />
      </section>
      <Option tip={`${settings} (Ctrl ,)`} onClick={() => app.openDialog('settings')}>
        <SlidersHorizontal size={16} aria-hidden />
        <span className="label">{settings}</span>
      </Option>
    </aside>
  );
}
