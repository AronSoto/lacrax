import { useT } from '@verbaly/react';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { classes } from '@lacrax/utils/classes';
import { explain } from '@lacrax/utils/problems';
import styles from './FirstSteps.module.css';

// Until there is a first task: what is missing, one thing at a time.
export function FirstSteps() {
  const app = useApp();
  const t = useT();
  const { version = '', error } = app.claude ?? {};
  const signedOut = !!version && app.account?.signed_in === false;
  const hasProject = app.projects.length > 0;
  return (
    <section className={styles.steps} aria-labelledby="first-steps">
      <h1 id="first-steps">{t`Your first task, in three steps`}</h1>
      <p className="muted">
        {t`An agent works on a copy of your repository. You only see what needs your decision.`}
      </p>
      <ol>
        <Step
          done={!!version && !signedOut}
          current={!!error || signedOut}
          name={
            error
              ? t`Claude Code is missing`
              : signedOut
                ? t`Sign in to Claude`
                : t`Claude Code is ready`
          }
          note={error ? explain(t, error) : version ? t`Version ${version}` : t`Looking for it…`}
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
          current={!!version && !signedOut && !hasProject}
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
          current={!!version && !signedOut && hasProject}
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
