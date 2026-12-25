import { useT } from '@verbaly/react';
import { LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { useApp } from '@lacrax/app/context';
import { AiOrb } from '@lacrax/components/AiOrb';
import { Composer } from '@lacrax/components/Composer';
import { DecisionCard } from '@lacrax/components/DecisionCard';
import { Face } from '@lacrax/components/Face';
import { Button } from '@lacrax/components/ui/Button';
import { useDraft } from '@lacrax/hooks/useDraft';
import { useSettled } from '@lacrax/hooks/useSettled';
import { type Agent, type AgentPage, api, type Piece, type Prompt } from '@lacrax/lib/api';
import { agentName, nearChanges, whenRuns } from '@lacrax/utils/agents';
import { aiNames } from '@lacrax/utils/ais';
import { explain, type Problem } from '@lacrax/utils/problems';
import { emptyPrompt } from '@lacrax/utils/tasks';
import { BuilderChoice, useBuilder } from '@lacrax/features/agents/BuilderChoice';
import styles from './AgentDock.module.css';

// Where the person says how an agent should be, and says yes or no to what its AI proposes.
export function AgentDock({
  agent,
  page,
  error,
}: {
  agent: Agent;
  page?: AgentPage;
  error?: Problem;
}) {
  const app = useApp();
  const t = useT();
  const { id, is_draft } = agent;
  const last = page?.talk.at(-1)?.by;
  const builder = useBuilder(last);
  const [prompt, write, clear] = useDraft<Prompt>(`agent ${id}`, emptyPrompt(builder.ask('')));
  const { suggestion, to_approve = [], seen = '', is_changed } = page ?? {};
  const { busy, settled, settle } = useSettled(`${suggestion?.id} ${seen}`, app.run);
  const name = agentName(t, agent);
  const by = last ? aiNames[last] : '';
  const isWritten = !!prompt.text.trim();
  const problem = page?.problem ?? error;

  const tell = () => {
    if (!isWritten || agent.builder) return;
    const { text } = prompt;
    void app.run(() => api.tellAgent(id, builder.ask(text))).then((ok) => ok && clear());
  };
  const approve = () =>
    void settle(
      () => api.approveAgent(id, suggestion?.id ?? '', seen),
      is_draft
        ? t`Created. It can take tasks now.`
        : t`Done. It works like this from its next task.`,
      () => {},
    );
  const discard = () =>
    void settle(
      () => api.discardProposal(id),
      is_draft ? t`Discarded. Nothing was created.` : t`Discarded. It stays as it was.`,
      () => {},
    );
  const box = {
    prompt,
    onChange: write,
    send: tell,
    only: 'text' as const,
  };
  const choice = <BuilderChoice {...builder} />;

  if (agent.builder) {
    const now = aiNames[agent.builder];
    return (
      <Dock>
        <DecisionCard waits={false} busy={false} settled={false}>
          <Composer
            {...box}
            send={undefined}
            label={t`Say how it should be`}
            placeholder={t`Write what comes next: you send it when ${now} finishes`}
            after={
              <>
                <span className={styles.now} role="status">
                  <LoaderCircle size={14} className="spin" aria-hidden />
                  {is_draft
                    ? t`${now} is putting it together`
                    : t`${now} is thinking of the change`}
                </span>
                <Button onClick={() => void app.run(() => api.stopAgent(id))}>{t`Stop`}</Button>
              </>
            }
          />
        </DecisionCard>
      </Dock>
    );
  }
  const trouble = problem && (
    <p className={styles.problem} role="alert">
      {explain(t, problem)}
    </p>
  );
  if (suggestion) {
    const { edits } = suggestion;
    const title = is_draft
      ? by
        ? t`${by} put this agent together. Is it right?`
        : t`This is what the plugin brings. Is it right?`
      : t`{${edits.length} | one: # change | other: # changes} for ${name}. Are they right?`;
    return (
      <Dock>
        <DecisionCard
          face={
            is_draft || !last ? (
              <Face ai={agent.ai} seed={agent.face} size={24} />
            ) : (
              <AiOrb ai={last} size={24} />
            )
          }
          title={title}
          busy={busy}
          settled={settled}
          about={
            <>
              {trouble}
              {!is_draft && (
                <div
                  className={styles.edits}
                  tabIndex={0}
                  role="region"
                  aria-label={t`What changes`}
                >
                  {edits.map(({ file, lines }) => (
                    <div key={file} className="code selectable">
                      <b>{file || t`Its name and what it does`}</b>
                      {nearChanges(lines).map((line, i) => (
                        <div
                          key={i}
                          className={{ '+': styles.added, '-': styles.removed }[line[0]!]}
                        >
                          {line || '\u00a0'}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
              <ActsAlone pieces={to_approve} />
            </>
          }
        >
          <Composer
            {...box}
            label={t`Or ask for something else`}
            placeholder={t`Or ask for something else`}
            before={
              <>
                <Button variant="primary" disabled={busy} onClick={approve}>
                  {is_draft ? t`Create it` : t`Apply`}
                </Button>
                <Button disabled={busy || !isWritten} onClick={tell}>
                  {t`Ask for the change`}
                </Button>
                <Button variant="quiet" disabled={busy} onClick={discard}>
                  {t`Discard`}
                </Button>
              </>
            }
            after={choice}
          />
        </DecisionCard>
      </Dock>
    );
  }
  if (is_changed && !problem)
    return (
      <Dock>
        <DecisionCard
          face={<Face ai={agent.ai} seed={agent.face} size={24} />}
          title={t`Somebody changed by hand what runs on its own in ${name}`}
          busy={busy}
          settled={settled}
          about={
            <>
              <p className="muted">{t`Until you approve it, it takes no tasks.`}</p>
              <ActsAlone pieces={to_approve} />
            </>
          }
        >
          <div className={styles.actions}>
            <Button variant="primary" disabled={busy} onClick={approve}>
              {t`Approve`}
            </Button>
          </div>
        </DecisionCard>
      </Dock>
    );
  return (
    <Dock>
      <DecisionCard waits={is_draft} about={trouble} busy={busy} settled={settled}>
        <Composer
          {...box}
          label={t`Say how it should be`}
          placeholder={is_draft ? t`Say what you want it for` : t`Tell ${name} how it should be`}
          after={
            <>
              {choice}
              {is_draft && (
                <Button disabled={busy} onClick={discard}>
                  {t`Discard`}
                </Button>
              )}
              <Button variant="primary" disabled={!isWritten} onClick={tell}>
                {t`Send`}
              </Button>
            </>
          }
        />
      </DecisionCard>
    </Dock>
  );
}

const Dock = ({ children }: { children: ReactNode }) => (
  <div className={styles.dock}>{children}</div>
);

// What will run without asking once the person says yes: whole, since that is what they approve.
function ActsAlone({ pieces }: { pieces: Piece[] }) {
  const t = useT();
  if (!pieces.length) return null;
  return (
    <div className={styles.alone}>
      <p>{t`By saying yes you approve this, which runs on its own:`}</p>
      <ul>
        {pieces.map((piece, i) => (
          <li key={i}>
            <span className="muted">
              {piece.kind === 'hook' ? whenRuns(t, piece) : t`Connection ${piece.name}`}
            </span>
            <code className="selectable">{piece.text}</code>
            {piece.docs.map((doc) => (
              <details key={doc.path}>
                <summary>{t`See ${doc.path}`}</summary>
                <pre className="code selectable">{doc.text}</pre>
              </details>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
