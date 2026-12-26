import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { Composer } from '@lacrax/components/write/Composer';
import { DecisionCard } from '@lacrax/components/talk/DecisionCard';
import { SendButton } from '@lacrax/components/write/SendButton';
import { Button } from '@lacrax/components/ui/Button';
import { useDraft } from '@lacrax/hooks/useDraft';
import { type Agent, api, type Prompt } from '@lacrax/lib/api';
import { BuiltBy, nothingAsked, type useBuilder } from '@lacrax/features/agents/Builder';
import { agentName } from '@lacrax/utils/agents';
import { aiNames } from '@lacrax/utils/ais';
import styles from './AgentBox.module.css';

// Where the person says how an agent should be. It is always there, whatever happens above.
export function AgentBox({
  agent,
  hasProposal,
  builder: { asked, choose },
}: {
  agent: Agent;
  hasProposal: boolean;
  builder: ReturnType<typeof useBuilder>;
}) {
  const app = useApp();
  const t = useT();
  const { id, is_draft, builder } = agent;
  const [kept, write, clear] = useDraft<Prompt>(`agent ${id}`, nothingAsked(agent));
  const prompt = asked(kept);
  const canSend = !builder && !!prompt.text.trim();
  const name = agentName(t, agent);
  const now = builder && aiNames[builder];
  const send = () => {
    if (canSend) void app.run(() => api.tellAgent(id, prompt)).then((ok) => ok && clear());
  };
  return (
    <div className={styles.dock}>
      <DecisionCard waits={false} label={t`Say how it should be`} busy={false} settled={false}>
        <Composer
          only="files"
          folder={t`Only its README, its instructions and the names of its files`}
          prompt={prompt}
          onChange={write}
          send={send}
          label={t`Say how it should be`}
          placeholder={
            now
              ? t`Write what comes next: you send it when ${now} finishes`
              : hasProposal
                ? t`Or ask for something else`
                : is_draft
                  ? t`Say what you want it for`
                  : t`Tell ${name} how it should be`
          }
          place={<BuiltBy prompt={prompt} choose={choose} />}
          after={
            // Side by side: a click for one never lands on the other.
            <>
              {builder && (
                <Button variant="quiet" onClick={() => void app.run(() => api.stopAgent(id))}>
                  {t`Stop`}
                </Button>
              )}
              <SendButton name={t`Send`} disabled={!canSend} onClick={send} />
            </>
          }
        />
      </DecisionCard>
    </div>
  );
}
