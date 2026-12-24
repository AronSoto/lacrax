import { useT } from '@verbaly/react';
import { useEffect } from 'react';
import { useBackendEvent } from '@lacrax/hooks/useBackendEvent';
import { useOneAtATime } from '@lacrax/hooks/useOneAtATime';
import { api, type Cue, type TrayWords } from '@lacrax/lib/api';
import { shorten } from '@lacrax/utils/format';
import { queue } from '@lacrax/utils/queue';
import { needsYou, statusLabels } from '@lacrax/utils/tasks';
import type { AppValue } from './context';

// Enough for a glance: the rest is in the inbox.
const NAMED = 3;

// Lacrax next to the clock: what its icon and its menu say, and what is asked for from there.
export function useTray(app: AppValue | null) {
  const t = useT();
  const groups = queue(app?.tasks ?? [], 'inbox');
  const waiting = groups.find((group) => group.id === 'waiting')?.tasks ?? [];
  const pending = waiting.length;
  const working = app?.tasks.filter((x) => x.status === 'running').length ?? 0;
  const { newVersion = '' } = app ?? {};
  const status = pending
    ? t`{${pending} | one: # task waits for you | other: # tasks wait for you}`
    : working
      ? t`{${working} | one: # agent working | other: # agents working}`
      : t`nothing pending`;
  const words: TrayWords | null = app && {
    tip: `Lacrax: ${status}`,
    waiting: waiting.slice(0, NAMED).map((x) => ({
      id: x.id,
      text: `${statusLabels(t)[x.status]}: ${shorten(x.title, 60)}`,
    })),
    open: t`Open Lacrax`,
    new_task: t`New task`,
    update: newVersion && t`Restart with version ${newVersion}`,
    quit: t`Quit Lacrax`,
  };
  // Until the tasks arrive nothing is said, and without words there is no icon.
  const written = JSON.stringify(words);
  // In order: two on their way at once could leave the icon with the words of before.
  const say = useOneAtATime(async () => {
    if (words) await api.updateTray(words);
  });
  useEffect(() => void say(), [written, say]);

  const answers: Record<Cue, () => unknown> = {
    open: () => {
      const isOnOne = app?.view === 'inbox' && app.selected && needsYou(app.selected);
      if (waiting[0] && !isOnOne) app?.openTask(waiting[0].id);
    },
    new_task: () => app?.openDialog('new-task'),
    update: () => app?.run(() => api.installUpdate(app.selected?.id ?? '')),
    leaving: () => app?.openDialog('leaving'),
    stays: () => {
      const title = t`Lacrax is still open, next to the clock`;
      const body = t`It lets you know when an agent needs you. To close it completely, right-click its icon and choose Quit Lacrax.`;
      return app?.run(() => api.notify({ task: '', project: '', title, body }));
    },
  };
  useBackendEvent<Cue>('cue', (cue) => answers[cue]());
}
