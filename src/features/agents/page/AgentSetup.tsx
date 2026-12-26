import { useT } from '@verbaly/react';
import { MessageCircle, PanelRight, SlidersHorizontal } from 'lucide-react';
import { useRef, useState } from 'react';
import { Face } from '@lacrax/components/who/Face';
import { ItemDots } from '@lacrax/components/page/ItemDots';
import { SheetHeader } from '@lacrax/components/page/SheetHeader';
import { Thread } from '@lacrax/components/talk/Thread';
import { Button } from '@lacrax/components/ui/Button';
import { Lines, Skeleton } from '@lacrax/components/ui/Skeleton';
import { nothingAsked, useBuilder } from '@lacrax/features/agents/Builder';
import { AgentPanel } from '@lacrax/features/agents/sheet/AgentPanel';
import { useBackendEvent } from '@lacrax/hooks/useBackendEvent';
import { useLoad } from '@lacrax/hooks/useLoad';
import { useMedia } from '@lacrax/hooks/useMedia';
import { type Agent, api } from '@lacrax/lib/api';
import { agentName, ROOMY } from '@lacrax/utils/agents';
import { classes } from '@lacrax/utils/classes';
import { explain } from '@lacrax/utils/problems';
import { AgentBox } from './AgentBox';
import { AgentDecision } from './AgentDecision';
import { AgentTalk } from './AgentTalk';
import styles from './AgentSetup.module.css';

// The conversation where an agent is built and changed, and next to it how it is becoming.
export function AgentSetup({ agent, onBack }: { agent: Agent; onBack: () => void }) {
  const t = useT();
  const { id, is_draft } = agent;
  const page = useLoad(id, () => api.agentPage(id), 'agent');
  const { data } = page;
  useBackendEvent('tasks', () => void page.refresh());
  // While its AI writes, each piece is there as soon as it is whole.
  useBackendEvent<string>('conversation', (of) => {
    if (of === id) void page.refresh();
  });
  // Where it would cover the conversation, it opens only when it is asked for.
  const [isOpen, setOpen] = useState(useMedia(ROOMY));
  const button = useRef<HTMLButtonElement>(null);
  const talk = data?.talk ?? [];
  const last = talk.at(-1);
  const builder = useBuilder(last?.by);
  const name = agentName(t, { ...agent, name: data?.name ?? agent.name });
  const problem = agent.builder ? null : data?.problem;
  const waits = !agent.builder && (!!data?.suggestion || !!data?.is_changed);
  const isUnanswered = !!last && !last.answer && !last.made.length;
  const again = () => api.askAgentAgain(id, builder.asked(nothingAsked(agent)));
  const job = data?.job ?? agent.job;
  return (
    <main className={classes(styles.agent, 'arrives')} aria-label={name}>
      <SheetHeader
        picture={<Face ai={agent.ai} seed={agent.face} />}
        name={name}
        item={{ kind: 'agent', id, spot: 'page' }}
        about={is_draft ? t`Not created yet` : job}
      >
        <Button ref={button} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
          <PanelRight size={16} aria-hidden />
          {t`How it is`}
        </Button>
        {!is_draft && (
          <Button onClick={onBack}>
            <MessageCircle size={16} aria-hidden />
            {t`Back to the chat`}
          </Button>
        )}
        <ItemDots item={{ kind: 'agent', id, spot: 'page' }} name={t`More about this agent`} />
      </SheetHeader>
      {!is_draft && (
        <p className={styles.band}>
          <SlidersHorizontal size={16} aria-hidden />
          <span>
            <b>{t`You are changing how ${name} is.`}</b> {t`What you write here is not a task.`}
          </span>
        </p>
      )}
      <div className={styles.sheet}>
        <div className={styles.main}>
          <Thread
            news={[data, agent.builder]}
            asked={`${data?.suggestion?.id} ${data?.seen} ${agent.builder}`}
            waits={waits}
            decision={
              data &&
              !agent.builder && (
                <AgentDecision
                  key={`${data.suggestion?.id} ${data.seen}`}
                  agent={agent}
                  page={data}
                  problem={problem}
                  onAgain={problem && isUnanswered ? again : undefined}
                  onCreated={onBack}
                />
              )
            }
          >
            {page.error ? (
              <p className="red" role="alert">
                {explain(t, page.error)}
              </p>
            ) : !data ? (
              <Skeleton name={t`Loading the conversation…`}>
                <Lines of={4} />
              </Skeleton>
            ) : talk.length ? (
              <AgentTalk talk={talk} isDraft={is_draft} />
            ) : (
              !data.suggestion && (
                <p className="muted">{t`You have not asked anything of it yet.`}</p>
              )
            )}
          </Thread>
          <AgentBox agent={agent} hasProposal={!!data?.suggestion} builder={builder} />
        </div>
        {isOpen && (
          <AgentPanel
            agent={agent}
            page={data}
            onClose={() => {
              setOpen(false);
              button.current?.focus();
            }}
          />
        )}
      </div>
    </main>
  );
}
