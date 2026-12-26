import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { Button } from '@lacrax/components/ui/Button';
import { aiNames, canWork, isHere } from '@lacrax/utils/ais';
import styles from './ConnectAi.module.css';

// Until an AI can answer: the one thing that is missing. Any of them is enough.
export function ConnectAi() {
  const app = useApp();
  const t = useT();
  if (app.ais.some(canWork)) return null;
  const signedOut = app.ais.find((ai) => ai.program?.version);
  const isMissing = app.ais.every((ai) => ai.program && !isHere(ai));
  const name = signedOut && aiNames[signedOut.id];
  // Finding them takes a moment.
  if (!name && !isMissing) return <p className={styles.connect}>{t`Looking for your AIs…`}</p>;
  return (
    <section className={styles.connect} aria-labelledby="connect-ai">
      <div className="grow">
        <h2 id="connect-ai">{name ? t`Sign in to ${name}` : t`An AI is missing`}</h2>
        <p className="muted">
          {name
            ? t`Its program is on this PC, without a session.`
            : t`Install Claude Code or Codex: with one of them you can start. If it is already on this PC, say where in Settings.`}
        </p>
      </div>
      {name ? (
        <Button variant="primary" onClick={() => app.showView('ais')}>
          {t`Sign in`}
        </Button>
      ) : (
        <Button variant="primary" onClick={() => app.openDialog('settings')}>
          {t`Open settings`}
        </Button>
      )}
    </section>
  );
}
