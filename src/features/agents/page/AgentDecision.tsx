import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { DecisionCard } from '@lacrax/components/talk/DecisionCard';
import { Face } from '@lacrax/components/who/Face';
import { Button } from '@lacrax/components/ui/Button';
import { useSettled } from '@lacrax/hooks/useSettled';
import { type Agent, type AgentPage, api, type Piece } from '@lacrax/lib/api';
import { agentName } from '@lacrax/utils/agents';
import { nearChanges, whenRuns } from '@lacrax/utils/pieces';
import { explain, type Problem } from '@lacrax/utils/problems';
import styles from './AgentDecision.module.css';

// What its AI proposes, or what went wrong, for the person to say yes or no.
export function AgentDecision({
  agent,
  page,
  problem,
  onAgain,
  onCreated,
}: {
  agent: Agent;
  page: AgentPage;
  problem?: Problem | null;
  // Asks once more for what got no answer. Nothing: there is nothing like that.
  onAgain?: () => Promise<unknown>;
  onCreated: () => void;
}) {
  const app = useApp();
  const t = useT();
  const { id, is_draft } = agent;
  const { suggestion, to_approve, seen, is_changed } = page;
  const { busy, settled, settle } = useSettled(`${suggestion?.id} ${seen}`, app.run);
  const name = agentName(t, { ...agent, name: page.name });
  const own = { busy, settled, face: <Face ai={agent.ai} seed={agent.face} size={24} /> };
  const approve = () =>
    void settle(
      () => api.approveAgent(id, suggestion?.id ?? '', seen),
      is_draft ? t`${name} can take tasks now.` : t`Done. It works like this from its next task.`,
      () => is_draft && onCreated(),
    );
  const discard = () =>
    void settle(
      () => api.discardProposal(id),
      is_draft ? t`Discarded. Nothing was created.` : t`Discarded. It stays as it was.`,
      () => {},
    );
  // Of a task it is said that its work is kept, and of this nothing is.
  const isStopped = problem?.reason === 'stopped_by_person';
  const trouble = problem && (
    <p className={isStopped ? 'muted' : styles.problem} role="alert">
      {isStopped ? t`You stopped it. Nothing of this was kept.` : explain(t, problem)}
    </p>
  );
  const again = onAgain && (
    <Button disabled={busy} onClick={() => void settle(onAgain, '', () => {})}>
      {t`Ask for it again`}
    </Button>
  );
  const leave = (
    <Button variant="quiet" disabled={busy} onClick={discard}>
      {t`Discard`}
    </Button>
  );

  if (suggestion) {
    const { edits } = suggestion;
    return (
      <DecisionCard
        {...own}
        title={
          is_draft
            ? t`Do we create ${name}?`
            : t`{${edits.length} | one: # change | other: # changes} for ${name}. Are they right?`
        }
        about={
          <>
            {trouble}
            {is_draft ? (
              <p className="muted">
                {page.talk.length
                  ? t`With your yes it can take tasks. You can change whatever you want later.`
                  : t`This is what the plugin brings. With your yes it can take tasks.`}
              </p>
            ) : (
              <div className={styles.edits} tabIndex={0} role="region" aria-label={t`What changes`}>
                {edits.map(({ file, lines }) => (
                  <div key={file} className="code selectable">
                    <b>
                      {!file
                        ? t`Its name and what it does`
                        : file === 'instructions.md'
                          ? t`How it works`
                          : file}
                    </b>
                    {nearChanges(lines).map((line, i) => (
                      <div key={i} className={{ '+': styles.added, '-': styles.removed }[line[0]!]}>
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
        <div className={styles.actions}>
          <Button variant="decide" disabled={busy} onClick={approve}>
            {is_draft ? t`Create ${name}` : t`Apply`}
          </Button>
          {again}
          {leave}
        </div>
      </DecisionCard>
    );
  }
  if (is_changed && !problem)
    return (
      <DecisionCard
        {...own}
        title={t`Somebody changed by hand what runs on its own in ${name}`}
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
    );
  if (!trouble) return null;
  return (
    <DecisionCard busy={busy} settled={settled} about={trouble}>
      {(again || is_draft) && (
        <div className={styles.actions}>
          {again}
          {is_draft && leave}
        </div>
      )}
    </DecisionCard>
  );
}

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
