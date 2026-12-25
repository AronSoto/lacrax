import { useT } from '@verbaly/react';
import { useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { api } from '@lacrax/lib/api';
import { hasAgent } from '@lacrax/utils/tasks';
import styles from './LeaveDialog.module.css';

// Quitting stops the agents, so it is asked, and only while there is one.
export function LeaveDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const t = useT();
  // How many there were on pressing it: they go one by one while it closes.
  const [stopping, setStopping] = useState(0);
  const building = app.agents.filter((agent) => agent.builder).length;
  const active = stopping || app.tasks.filter(hasAgent).length + building;
  const title = active
    ? t`{${active} | one: # agent is still active | other: # agents are still active}`
    : t`Your agents have finished`;
  const quit = async () => {
    setStopping(active);
    if (!(await app.run(api.quit))) setStopping(0);
  };
  const stay = () => {
    onClose();
    void app.run(api.stayOpen);
  };
  return (
    <Dialog name={title} width={460} onClose={onClose}>
      <div className={styles.leave}>
        <h2>{title}</h2>
        <p>
          {active
            ? t`{${active} | one: If you quit, it stops. Its work is kept, and you can resume it later. | other: If you quit, they stop. Their work is kept, and you can resume them later.}`
            : t`What they did waits for you in the inbox.`}
        </p>
        <div className={styles.actions}>
          <Button variant="primary" disabled={stopping > 0} onClick={() => void quit()}>
            {stopping ? t`Stopping…` : active ? t`Stop and quit` : t`Quit Lacrax`}
          </Button>
          <Button disabled={stopping > 0} onClick={stay}>
            {t`Stay next to the clock`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
