import { useT } from '@verbaly/react';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { useApp } from '../../app/context';
import { EmptyState } from '../../components/EmptyState';
import { explain } from '../../lib/problems';

// What takes the place of the tasks when there are none in the list.
export function NothingHere() {
  const app = useApp();
  const t = useT();
  if (!app.tasks.length) return <FirstSteps />;
  if (app.view === 'history')
    return (
      <EmptyState title={t`The history is empty`}>
        <p>{t`The tasks you mark as done or cancel stay here.`}</p>
      </EmptyState>
    );
  return (
    <EmptyState title={t`Nothing pending`}>
      <p>
        {t`Create a task and get on with your own work. If the agent needs something, it will show up here and Windows will notify you.`}
      </p>
      <button className="button primary" onClick={() => app.openDialog('new-task')}>
        {t`New task`}
      </button>
    </EmptyState>
  );
}

// Until there is a first task: what is missing, one thing at a time.
function FirstSteps() {
  const app = useApp();
  const t = useT();
  const { version = '', error } = app.claude ?? {};
  const signedOut = !!version && app.account?.signed_in === false;
  const hasProject = app.projects.length > 0;
  return (
    <section className="first-steps" aria-labelledby="first-steps">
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
            <button className="button primary" onClick={() => app.showView('ais')}>
              {t`Sign in`}
            </button>
          ) : (
            <button className="button primary" onClick={() => app.openDialog('settings')}>
              {t`Open settings`}
            </button>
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
          <button className="button primary" onClick={() => void app.addProject()}>
            {t`Choose folder`}
          </button>
        </Step>
        <Step
          current={!!version && !signedOut && hasProject}
          name={t`Ask for something small`}
          note={t`A text to correct or a test that is missing: easy to review, and you see how it all works.`}
        >
          <button className="button primary" onClick={() => app.openDialog('new-task')}>
            {t`New task`}
          </button>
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
    <li aria-current={current ? 'step' : undefined}>
      {done ? (
        <Check size={16} className="green" aria-hidden />
      ) : (
        <i className={current ? 'piece' : 'ring'} aria-hidden />
      )}
      <div>
        <h2>{name}</h2>
        <p className="muted">{note}</p>
        {current && children}
      </div>
    </li>
  );
}
