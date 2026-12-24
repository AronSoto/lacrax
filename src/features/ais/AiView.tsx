import { useT } from '@verbaly/react';
import { LoaderCircle } from 'lucide-react';
import { useApp } from '../../app/context';
import { AiOrb } from '../../components/AiOrb';
import { LimitMeter } from '../../components/LimitMeter';
import { aiState, modelsOf } from '../../lib/ais';
import { api } from '../../lib/api';
import { useLoad, useNow } from '../../lib/hooks';
import { explain } from '../../lib/problems';
import { modelLabel } from '../../lib/tasks';

// The accounts the agents work with: what is left in each, and how their models do.
export function AiView() {
  const t = useT();
  return (
    <section className="ais" aria-labelledby="ais">
      <h1 id="ais">{t`Your AIs`}</h1>
      <p className="muted">{t`The accounts your agents work with, and what is left in each one.`}</p>
      <ClaudeCard />
      <h2>{t`Compare models`}</h2>
      <p className="muted">{t`What each one is for, and how it did in the tasks you marked as done.`}</p>
      <Models />
    </section>
  );
}

function ClaudeCard() {
  const app = useApp();
  const t = useT();
  const now = useNow(60000);
  const { account, claude, accountError } = app;
  const missing = claude?.error;
  const signedOut = !missing && account && !account.signed_in;
  const problem = missing ?? accountError;
  return (
    <article className="ai-card">
      <header>
        <AiOrb ai="claude" state={aiState(app, now)} size={38} />
        <div className="grow">
          <h3>Claude</h3>
          <p className="muted truncate selectable">
            {signedOut
              ? t`Claude Code is installed, without a session.`
              : account?.email || (account ? t`It pays by use, with a key.` : 'Claude Code')}
          </p>
        </div>
        {account?.plan && !signedOut && <span className="chip">{account.plan}</span>}
      </header>
      {!missing &&
        !signedOut &&
        app.limits.map((x) => <LimitMeter key={x.kind + x.scope} limit={x} />)}
      {problem && (
        <p className="red selectable" role="alert">
          {explain(t, problem)}
        </p>
      )}
      {signedOut && (
        <p>{t`You sign in with Claude Code, in its own window and on the page of Anthropic. Lacrax does not see your password.`}</p>
      )}
      <footer>
        {missing && (
          <button className="button primary" onClick={() => app.openDialog('settings')}>
            {t`Open settings`}
          </button>
        )}
        {signedOut && (
          <button className="button primary" onClick={() => void app.run(api.signIn)}>
            {t`Sign in`}
          </button>
        )}
        {!missing && (
          <button
            className="button"
            disabled={app.checkingAccount}
            onClick={() => void app.refreshAccount()}
          >
            {app.checkingAccount && <LoaderCircle size={14} className="spin" aria-hidden />}
            {app.checkingAccount ? t`Checking…` : t`Check now`}
          </button>
        )}
        {!missing && !signedOut && (
          <span className="muted">{t`Checking spends nothing of your plan.`}</span>
        )}
      </footer>
    </article>
  );
}

function Models() {
  const app = useApp();
  const t = useT();
  const { data: records = [] } = useLoad('records', api.modelRecords);
  // The same model answers with its date in some accounts: they count together.
  const record = (name: string) =>
    records
      .filter((r) => modelLabel(r.model) === name)
      .reduce((sum, r) => ({ tasks: sum.tasks + r.tasks, first: sum.first + r.first_try }), {
        tasks: 0,
        first: 0,
      });
  return (
    <div className="table">
      <table>
        <thead>
          <tr>
            <th scope="col">{t`Model`}</th>
            <th scope="col">{t`What it is for`}</th>
            <th scope="col">{t`Tasks done`}</th>
            <th scope="col">{t`Right the first time`}</th>
          </tr>
        </thead>
        <tbody>
          {modelsOf(t, app.account).map((m) => {
            const { tasks, first } = record(m.name);
            return (
              <tr key={m.id}>
                <th scope="row">
                  <span className="row">
                    <AiOrb ai="claude" />
                    {m.name}
                  </span>
                </th>
                <td>{m.note}</td>
                <td>{tasks || <span className="muted">{t`None yet`}</span>}</td>
                <td>{tasks > 0 && t`${first} of ${tasks}`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
