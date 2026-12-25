import { useT } from '@verbaly/react';
import { Ellipsis, Info, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { useNewTask } from '@lacrax/app/useNewTask';
import { Face } from '@lacrax/components/Face';
import { ModelMenu } from '@lacrax/components/ModelMenu';
import { PageHeader } from '@lacrax/components/PageHeader';
import { Pieces, PiecesComing } from '@lacrax/components/Pieces';
import { Button } from '@lacrax/components/ui/Button';
import { EmptyState } from '@lacrax/components/ui/EmptyState';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Option } from '@lacrax/components/ui/Option';
import { Popover } from '@lacrax/components/ui/Popover';
import { panelOf, Tabs } from '@lacrax/components/ui/Tabs';
import { useBackendEvent } from '@lacrax/hooks/useBackendEvent';
import { useLoad } from '@lacrax/hooks/useLoad';
import { type Agent, api } from '@lacrax/lib/api';
import { agentName, askedOf, isLeftOut, leftOut } from '@lacrax/utils/agents';
import { aiNames } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { emptyPrompt, permissionModes } from '@lacrax/utils/tasks';
import { AgentDock } from './AgentDock';
import { AgentTalk } from './AgentTalk';
import { DeleteAgentDialog } from './DeleteAgentDialog';
import { GuideMenu } from './GuideMenu';
import { LookDialog } from './LookDialog';
import styles from './AgentView.module.css';

const TABS = ['pieces', 'talk'] as const;

// An agent of the person: what it is made of, and the box to say how it should be.
export function AgentView({ agent }: { agent: Agent }) {
  const app = useApp();
  const t = useT();
  const { id } = agent;
  const startTask = useNewTask();
  const [tab, setTab] = useState<(typeof TABS)[number]>('pieces');
  const [isDressing, setDressing] = useState(false);
  const page = useLoad(id, () => api.agentPage(id), 'agent');
  // Until it is read, nobody says that there is nothing of it.
  const isComing = !page.data && !page.error;
  useBackendEvent('tasks', () => void page.refresh());
  const name = agentName(t, agent);
  const names = { pieces: t`How it is`, talk: t`What you asked of it` };
  const pieces = page.data?.pieces ?? [];
  const how = permissionModes(t).find(([mode]) => mode === agent.permissions)?.[1];
  const builder = agent.builder && aiNames[agent.builder];
  const [ai, whole] = [aiNames[agent.ai], aiNames.claude];
  const leavesOut = leftOut(t, agent.ai, pieces);
  return (
    <main className={classes(styles.agent, 'arrives')} aria-label={name}>
      <PageHeader
        picture={
          <button
            type="button"
            className={styles.face}
            aria-label={t`Change its face and its name`}
            data-tip={t`Change its face and its name`}
            onClick={() => setDressing(true)}
          >
            <Face ai={agent.ai} seed={agent.face} size={52} />
            <Pencil size={18} aria-hidden />
          </button>
        }
        name={name}
        about={agent.job && <p className="muted">{agent.job}</p>}
        actions={
          agent.is_draft ? (
            <>
              <span className="muted">{t`Not created yet`}</span>
              <Button onClick={() => setDressing(true)}>{t`Personalize`}</Button>
            </>
          ) : (
            <>
              <Button onClick={() => setDressing(true)}>{t`Personalize`}</Button>
              <Button onClick={() => startTask((draft) => askedOf(t, app.ais, draft, agent))}>
                <Plus size={16} aria-hidden />
                {t`New task`}
              </Button>
              <AgentMenu agent={agent} />
            </>
          )
        }
      >
        {agent.about && <p className={styles.about}>{agent.about}</p>}
        {!agent.is_draft && (
          <div className={styles.chips}>
            <ModelMenu
              prompt={{ ...emptyPrompt(agent), agent: id }}
              note={t`What you choose is for its next tasks.`}
              onChange={(p) =>
                void app.run(() => api.setAgentOptions(id, p.ai, p.model, p.effort, p.permissions))
              }
            />
            <span className="muted">{how}</span>
            {pieces.length > 0 && <GuideMenu pieces={pieces} />}
          </div>
        )}
        {!agent.is_draft && leavesOut && (
          <p className={styles.leftOut}>
            <Info size={16} aria-hidden />
            <span>{`${leavesOut.whole} ${t`Everything else, as with ${whole}.`}`}</span>
          </p>
        )}
        <Tabs
          id="agent"
          name={t`Parts of the agent`}
          className={styles.tabs}
          tabs={TABS.map((x) => [x, names[x]])}
          chosen={tab}
          onChoose={setTab}
        />
      </PageHeader>
      <div className={styles.part} {...panelOf('agent', tab)}>
        {isComing ? (
          <PiecesComing />
        ) : tab === 'talk' ? (
          <AgentTalk talk={page.data?.talk ?? []} />
        ) : pieces.length ? (
          <Pieces
            pieces={pieces}
            general={t`How it works`}
            idle={{
              has: (piece) => isLeftOut(agent.ai, piece),
              label: t`Not with ${ai}`,
              note: t`${ai} does not run it. It is back when ${name} works with ${whole}.`,
            }}
            onEdit={
              agent.is_draft ? undefined : (file) => void app.run(() => api.openAgentFile(id, file))
            }
            onTurn={
              agent.is_draft
                ? undefined
                : (hook, on) => void app.run(() => api.turnHook(id, hook, on))
            }
          />
        ) : (
          <EmptyState role="status">
            {builder
              ? t`${builder} is putting it together. It takes a minute or two.`
              : t`There is nothing of it yet.`}
          </EmptyState>
        )}
      </div>
      <AgentDock agent={agent} page={page.data} error={page.error} />
      {isDressing && <LookDialog agent={agent} onClose={() => setDressing(false)} />}
    </main>
  );
}

function AgentMenu({ agent }: { agent: Agent }) {
  const t = useT();
  const [isDeleting, setDeleting] = useState(false);
  const more = t`More about this agent`;
  return (
    <>
      <Popover
        name={more}
        side="end"
        className={styles.panel}
        button={(opens) => (
          <IconButton name={more} {...opens}>
            <Ellipsis size={16} />
          </IconButton>
        )}
      >
        {(close) => (
          <Option
            onClick={() => {
              close();
              setDeleting(true);
            }}
          >
            <Trash2 size={16} aria-hidden />
            {t`Delete the agent…`}
          </Option>
        )}
      </Popover>
      {isDeleting && <DeleteAgentDialog agent={agent} onClose={() => setDeleting(false)} />}
    </>
  );
}
