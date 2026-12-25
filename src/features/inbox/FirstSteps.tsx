import { useT } from '@verbaly/react';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { aiNames, canWork, isHere, programNames } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import styles from './FirstSteps.module.css';

// Until there is a first task: what is missing, one thing at a time.
export function FirstSteps() {
  const app = useApp();
  const t = useT();
  // Any of them is enough to start.
  const found = app.ais.filter((ai) => ai.program?.version);
  const ready = found.find(canWork);
  const signedOut = ready ? undefined : found[0];
  const isMissing = app.ais.every((ai) => ai.program && !isHere(ai));
  const { version = '' } = ready?.program ?? {};
  const [readyName, outName] = [
    ready && programNames[ready.id],
    signedOut && aiNames[signedOut.id],
  ];
  const hasProject = app.projects.length > 0;
  return (
    <section className={styles.steps} aria-labelledby="first-steps">
      <h1 id="first-steps">{t`Your first task, in three steps`}</h1>
      <p className="muted">
        {t`An agent works on a copy of your repository. You only see what needs your decision.`}
      </p>
      <ol>
        <Step
          done={!!ready}
          current={isMissing || !!signedOut}
          name={
            isMissing
              ? t`An AI is missing`
              : outName
                ? t`Sign in to ${outName}`
                : readyName
                  ? t`${readyName} is ready`
                  : t`Looking for your AIs`
          }
          note={
            isMissing
              ? t`Install Claude Code or Codex: with one of them you can start. If it is already on this PC, say where in Settings.`
              : ready
                ? t`Version ${version}`
                : t`Claude Code or Codex, on this PC.`
          }
        >
          {signedOut ? (
            <Button variant="primary" onClick={() => app.showView('ais')}>
              {t`Sign in`}
            </Button>
          ) : (
            <Button variant="primary" onClick={() => app.openDialog('settings')}>
              {t`Open settings`}
            </Button>
          )}
        </Step>
        <Step
          done={hasProject}
          current={!!ready && !hasProject}
          name={t`Add your first project`}
          note={
            app.projects[0]?.name ??
            t`Choose the folder of a git repository. Agents work on separate copies and never touch your files.`
          }
        >
          <Button variant="primary" onClick={() => void app.addProject()}>
            {t`Choose folder`}
          </Button>
        </Step>
        <Step
          current={!!ready && hasProject}
          name={t`Ask for something small`}
          note={t`A text to correct or a test that is missing: easy to review, and you see how it all works.`}
        >
          <Button variant="primary" onClick={() => app.openDialog('new-task')}>
            {t`New task`}
          </Button>
        </Step>
      </ol>
    </section>
  );
}

function Step({
  name,
  note,
  done,
  current,
  children,
}: {
  name: string;
  note: string;
  done?: boolean;
  current: boolean;
  children: ReactNode;
}) {
  return (
    <li className={styles.step} aria-current={current ? 'step' : undefined}>
      {done ? (
        <Check size={16} className="green" aria-hidden />
      ) : (
        <i className={classes(current ? 'piece' : styles.ring, styles.mark)} aria-hidden />
      )}
      <div>
        <h2>{name}</h2>
        <p className="muted">{note}</p>
        {current && children}
      </div>
    </li>
  );
}
