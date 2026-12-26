import { useT } from '@verbaly/react';
import { LoaderCircle } from 'lucide-react';
import { useApp } from '@lacrax/state/context';
import { AiOrb } from '@lacrax/components/who/AiOrb';
import { Button } from '@lacrax/components/ui/Button';
import { CheckIcon } from '@lacrax/components/ui/CheckIcon';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Bone, Skeleton } from '@lacrax/components/ui/Skeleton';
import { useNow } from '@lacrax/hooks/useNow';
import { api } from '@lacrax/lib/api';
import { type AiInfo, aiNames, programNames } from '@lacrax/utils/ais';
import { INSTALL_AI } from '@lacrax/utils/links';
import { explain } from '@lacrax/utils/problems';
import { aiState, planName } from '@lacrax/utils/usage';
import { LimitMeter } from './LimitMeter';
import styles from './AiCard.module.css';

// One account: whose it is, how much of it is used and what it takes to connect it.
export function AiCard({ ai }: { ai: AiInfo }) {
  const app = useApp();
  const t = useT();
  const now = useNow(60000);
  const { id, account, program } = ai;
  const [name, company, programName] = [
    aiNames[id],
    { claude: 'Anthropic', codex: 'OpenAI' }[id],
    programNames[id],
  ];
  const missing = program?.error;
  const signedOut = !missing && account && !account.signed_in;
  // One that was never here is not a failure: it can be added.
  const isNew = missing?.reason === 'codex_missing';
  const problem = missing ?? ai.error;
  const note = isNew
    ? t`Not connected`
    : signedOut
      ? t`Without a session`
      : account?.email || (account ? t`It pays by use, with a key.` : programName);
  return (
    <article className={styles.card} aria-label={name}>
      <header>
        <AiOrb ai={id} state={aiState(ai, app.tasks, now)} size={38} />
        <div className="grow">
          <h3>{name}</h3>
          <p className="muted truncate selectable">{note}</p>
        </div>
        {account?.plan && !signedOut && !missing && (
          <span className={styles.plan}>{planName(t, account.plan)}</span>
        )}
      </header>
      <div className={styles.body}>
        {!account && !problem && (
          <Skeleton name={t`Checking…`} className={styles.coming}>
            <Bone width="38%" />
            <Bone width="100%" height={5} />
          </Skeleton>
        )}
        {!missing &&
          !signedOut &&
          ai.limits.map((x) => <LimitMeter key={x.kind + x.scope} limit={x} />)}
        {isNew ? (
          <p>{t`Install ${programName} to give it tasks too. If it is already on this PC, say where in Settings.`}</p>
        ) : (
          problem && (
            <p className="red selectable" role="alert">
              {explain(t, problem)}
            </p>
          )
        )}
        {signedOut && (
          <p>{t`You sign in with ${programName}, in its own window and on the page of ${company}. Lacrax does not see your password.`}</p>
        )}
        {(missing || signedOut) && (
          <div className={styles.actions}>
            {isNew && (
              <Button onClick={() => void app.run(() => api.openLink(INSTALL_AI[id]))}>
                {t`How to install ${programName}`}
              </Button>
            )}
            {signedOut ? (
              <Button variant="primary" onClick={() => void app.run(() => api.signIn(id))}>
                {t`Sign in`}
              </Button>
            ) : (
              <>
                <Button
                  variant={isNew ? undefined : 'primary'}
                  onClick={() => app.openDialog('settings')}
                >
                  {t`Open settings`}
                </Button>
                <Button onClick={ai.find}>{t`Look for it again`}</Button>
              </>
            )}
          </div>
        )}
      </div>
      {!missing && <Foot ai={ai} />}
    </article>
  );
}

// Which program does the work. An old one does not know the newest models.
function Foot({ ai }: { ai: AiInfo }) {
  const t = useT();
  const [name, version, days] = [
    programNames[ai.id],
    ai.program?.version ?? '',
    ai.program?.days ?? 0,
  ];
  return (
    <footer>
      <span className="grow truncate selectable">
        {ai.isOld ? t`${name} ${version}, ${days} days old` : `${name} ${version}`}
      </span>
      {ai.isOld && (
        <Button disabled={ai.updating} onClick={() => void ai.update()}>
          {ai.updating && <LoaderCircle size={14} className="spin brief" aria-hidden />}
          {ai.updating ? t`Updating…` : t`Update`}
        </Button>
      )}
      <IconButton
        name={ai.checking ? t`Checking…` : t`Check now`}
        tip={t`Check now. It spends nothing of your plan.`}
        disabled={ai.checking}
        onClick={() => void ai.refresh()}
      >
        <CheckIcon isOn={ai.checking} isBad={!!ai.error} />
      </IconButton>
    </footer>
  );
}
