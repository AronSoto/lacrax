import { api } from '@lacrax/lib/api';
import { isSame, type ItemAt, useApp } from './context';

// Whether its name is being written right there, and what happens when that ends.
export function useNaming(item: ItemAt, name: string) {
  const app = useApp();
  const { kind, id } = item;
  const keep = (next: string) => {
    if (kind === 'project') return api.renameProject(id, next);
    if (kind === 'task') return api.rename(id, next);
    const { job = '', face = '' } = app.agent(id) ?? {};
    return api.setAgentLook(id, next, job, face);
  };
  return {
    isNaming: isSame(app.naming, item),
    onEnd: (written: string) => {
      app.setNaming(null);
      const next = written.trim();
      if (next && next !== name) void app.run(() => keep(next));
    },
  };
}
