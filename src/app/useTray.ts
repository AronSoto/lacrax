import { useT } from '@verbaly/react';
import { useEffect } from 'react';
import { isNearEnd } from '@lacrax/components/ui/Meter';
import { useBackendEvent } from '@lacrax/hooks/useBackendEvent';
import { useNow } from '@lacrax/hooks/useNow';
import { useOneAtATime } from '@lacrax/hooks/useOneAtATime';
import { api, type Cue, type TrayWords } from '@lacrax/lib/api';
import type { T } from '@lacrax/lib/i18n';
import { type AiInfo, aiNames, ownAis, standingOf, tightest } from '@lacrax/utils/ais';
import { formatMoment } from '@lacrax/utils/format';
import { queue } from '@lacrax/utils/queue';
import { needsYou } from '@lacrax/utils/tasks';
import type { AppValue } from './context';

// The plan of an AI in its line. Near the end, also when it is back.
function planOf(t: T, ai: AiInfo, now: number) {
  const { used = null, words, tone } = standingOf(t, ai, now);
  const plan = { ai: ai.id, name: aiNames[ai.id], used, words, tone };
  const back = tightest(ai.limits, now)?.resets_at;
  if (used === null || !isNearEnd(used) || !back || !ai.account?.signed_in) return plan;
  const moment = formatMoment(back, true);
  const said = used < 1 ? t`{${used}:percent} used, back ${moment}` : t`Back ${moment}`;
  return { ...plan, words: said, tone: 'amber' };
}

// Lacrax next to the clock: what its icon and its menu say, and what is asked for from there.
export function useTray(app: AppValue | null) {
  const t = useT();
  const now = useNow(60000);
  const groups = queue(app?.tasks ?? [], 'inbox');
  const waiting = groups.find((group) => group.id === 'waiting')?.tasks ?? [];
  const pending = waiting.length;
  const working = app?.tasks.filter((x) => x.status === 'running').length ?? 0;
  const { newVersion = '' } = app ?? {};
  const status = [
    pending && t`{${pending} | one: # task waits for you | other: # tasks wait for you}`,
    working && t`{${working} | one: # agent working | other: # agents working}`,
  ];
  const words: TrayWords | null = app && {
    tip: `Lacrax: ${status.filter(Boolean).join(', ') || t`nothing pending`}`,
    theme: app.theme,
    waiting: pending ? t`${pending} waiting` : '',
    open: t`Open Lacrax`,
    new_task: t`New task`,
    plans: ownAis(app.ais).map((ai) => planOf(t, ai, now)),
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
    ais: () => app?.showView('ais'),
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
