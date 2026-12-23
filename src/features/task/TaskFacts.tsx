import { useApp } from '../../app/context';
import { StatusLabel } from '../../components/StatusLabel';
import type { Task } from '../../lib/api';
import { formatMoment, formatTokens } from '../../lib/format';
import { modelName } from '../../lib/tasks';

export function TaskFacts({ task: t }: { task: Task }) {
  const app = useApp();
  return (
    <dl className="facts">
      <dt>Estado</dt>
      <dd>
        <StatusLabel status={t.status} />
      </dd>
      <dt>Proyecto</dt>
      <dd>{app.project(t.project)?.name}</dd>
      <dt>Rama</dt>
      <dd className="selectable">{t.branch}</dd>
      <dt>Modelo</dt>
      <dd>{modelName(t)}</dd>
      <dt>Equipo</dt>
      <dd>Este PC</dd>
      <dt>Creada</dt>
      <dd>{formatMoment(t.created_at)}</dd>
      <dt>Consumo</dt>
      <dd title="Suma lo leído por primera vez y lo escrito. Se actualiza al terminar cada turno.">
        {t.tokens ? formatTokens(t.tokens) : 'Todavía sin datos'}
      </dd>
    </dl>
  );
}
