import { useT } from '@verbaly/react';
import { SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@lacrax/state/context';
import { useOwnTask } from '@lacrax/state/useNewTask';
import { Face } from '@lacrax/components/who/Face';
import { ItemDots } from '@lacrax/components/page/ItemDots';
import { SheetHeader } from '@lacrax/components/page/SheetHeader';
import { StartBox, useStart } from '@lacrax/components/write/StartBox';
import { TaskList } from '@lacrax/components/page/TaskList';
import { Button } from '@lacrax/components/ui/Button';
import type { Agent } from '@lacrax/lib/api';
import { agentName, lastPlaceOf } from '@lacrax/utils/agents';
import { listOf } from '@lacrax/utils/lists';
import { worksWith } from '@lacrax/utils/models';
import { AgentSetup } from './AgentSetup';
import styles from './AgentView.module.css';

// An agent begins in the box to ask it for something. How it is, is another page, and says so.
export function AgentView({ agent }: { agent: Agent }) {
  const { showsHow } = useApp();
  // Something of how it is waits for the person: that is what they come for.
  const [isChanging, setChanging] = useState(agent.is_waiting || showsHow);
  // Until it is created it takes no tasks: there is only how it will be.
  return agent.is_draft || isChanging ? (
    <AgentSetup agent={agent} onBack={() => setChanging(false)} />
  ) : (
    <AgentStart agent={agent} onChange={() => setChanging(true)} />
  );
}

function AgentStart({ agent, onChange }: { agent: Agent; onChange: () => void }) {
  const app = useApp();
  const t = useT();
  const { id } = agent;
  const own = app.tasks.filter((task) => task.agent === id);
  const project = lastPlaceOf(own, app.projects);
  const start = useStart(`start agent ${id}`, useOwnTask({ agent, project }));
  const name = agentName(t, agent);
  const works = worksWith(t, app.ais, agent);
  return (
    <main className={styles.agent} aria-label={name}>
      <SheetHeader
        picture={<Face ai={agent.ai} seed={agent.face} />}
        name={name}
        item={{ kind: 'agent', id, spot: 'page' }}
        about={agent.job ? t`${agent.job}, with ${works}` : t`With ${works}`}
      >
        <Button onClick={onChange}>
          <SlidersHorizontal size={16} aria-hidden />
          {t`Configure`}
        </Button>
        <ItemDots item={{ kind: 'agent', id, spot: 'page' }} name={t`More about this agent`} />
      </SheetHeader>
      <StartBox
        start={start}
        picture={<Face ai={agent.ai} seed={agent.face} size={64} />}
        title={t`What do you ask of ${name}?`}
        about={agent.about}
        placeholder={t`Ask ${name} for something`}
      >
        <TaskList title={t`What it has done`} tasks={listOf(own)} />
      </StartBox>
    </main>
  );
}
