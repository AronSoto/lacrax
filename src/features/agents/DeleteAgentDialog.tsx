import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { type Agent, api } from '@lacrax/lib/api';
import styles from './DeleteAgentDialog.module.css';

// What goes away with an agent, and what does not.
export function DeleteAgentDialog({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const app = useApp();
  const t = useT();
  const { name } = agent;
  const title = t`Delete ${name}`;
  return (
    <Dialog name={title} width={460} onClose={onClose}>
      <div className={styles.body}>
        <h2>{title}</h2>
        <p>{t`Its instructions, its skills and its hooks are deleted from this PC, and there is no way back. The tasks it did stay in the history, and one that it has open goes on.`}</p>
        <div className={styles.actions}>
          <Button
            variant="danger"
            onClick={() => {
              onClose();
              void app.run(() => api.deleteAgent(agent.id), t`${name} was deleted.`);
            }}
          >
            {t`Delete`}
          </Button>
          <Button onClick={onClose}>{t`Keep it`}</Button>
        </div>
      </div>
    </Dialog>
  );
}
