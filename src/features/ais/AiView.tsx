import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { AiOrb } from '@lacrax/components/who/AiOrb';
import { Bone } from '@lacrax/components/ui/Skeleton';
import { useLoad } from '@lacrax/hooks/useLoad';
import { api } from '@lacrax/lib/api';
import { canWork } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { modelsOf } from '@lacrax/utils/models';
import { modelLabel } from '@lacrax/utils/tasks';
import { AiCard } from './AiCard';
import styles from './AiView.module.css';

// The accounts the agents work with: what is used of each, and how their models do.
export function AiView() {
  const app = useApp();
  const t = useT();
  return (
    <section className={classes(styles.ais, 'arrives')} aria-labelledby="ais">
      <h1 id="ais">{t`Your AIs`}</h1>
      <p className="muted">{t`The accounts your agents work with, and how much of each one you have used.`}</p>
      <div className={styles.cards}>
        {app.ais.map((ai) => (
          <AiCard key={ai.id} ai={ai} />
        ))}
      </div>
      <h2>{t`Compare models`}</h2>
      <p className="muted">{t`What each one is for, and how it did in the tasks you marked as done.`}</p>
      <Models />
    </section>
  );
}

function Models() {
  const app = useApp();
  const t = useT();
  const { data, error } = useLoad('records', api.modelRecords, 'every');
  const records = data ?? [];
  // The same model answers with its date in some accounts: they count together.
  const record = (name: string) =>
    records
      .filter((r) => modelLabel(r.model) === name)
      .reduce((sum, r) => ({ tasks: sum.tasks + r.tasks, first: sum.first + r.first_try }), {
        tasks: 0,
        first: 0,
      });
  const ready = app.ais.filter(canWork);
  const rows = (ready.length ? ready : app.ais.slice(0, 1)).flatMap((ai) =>
    modelsOf(t, ai).map((m) => ({ ...m, ai: ai.id, ...record(m.name) })),
  );
  return (
    <div className={styles.table}>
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
          {rows.map(({ ai, id, name, note, tasks, first }) => (
            <tr key={ai + id}>
              <th scope="row">
                <span className="row">
                  <AiOrb ai={ai} />
                  {name}
                </span>
              </th>
              <td>{note}</td>
              <td>
                {!data
                  ? !error && <Bone width={64} />
                  : tasks || <span className="muted">{t`None yet`}</span>}
              </td>
              <td>{tasks > 0 && t`${first} of ${tasks}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
