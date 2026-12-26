import { useT } from '@verbaly/react';
import { open } from '@tauri-apps/plugin-dialog';
import { useCallback, useEffect, useState } from 'react';
import { useBackendEvent } from '@lacrax/hooks/useBackendEvent';
import { useOneAtATime } from '@lacrax/hooks/useOneAtATime';
import { api, type AppState, type Project, type Settings } from '@lacrax/lib/api';
import { applyLanguage } from '@lacrax/lib/i18n';
import type { AppValue } from '@lacrax/state/context';
import { type Problem, toProblem } from '@lacrax/utils/problems';

// What the backend knows, read again each time it says that something changed.
export function useData(run: AppValue['run'], onProblem: (problem: Problem) => void) {
  const t = useT();
  const [data, setData] = useState<AppState>();
  const reload = useOneAtATime(async () => {
    try {
      const state = await api.loadState();
      await applyLanguage(state.settings.language);
      setData(state);
    } catch (e) {
      onProblem(toProblem(e));
    }
  });
  useEffect(() => void reload(), [reload]);
  useBackendEvent('tasks', reload);
  useBackendEvent('account', reload);

  const updateSettings = useCallback(
    (change: Partial<Settings>) => {
      if (!data) return;
      const settings = { ...data.settings, ...change };
      setData({ ...data, settings });
      if (change.language) void applyLanguage(change.language);
      // An answer that was on its way still carries the old ones.
      void run(() => api.saveSettings(settings)).then(reload);
    },
    [data, run, reload],
  );
  const addProject = useCallback(async () => {
    const path = await open({ directory: true, title: t`Choose the folder of the repository` });
    if (!path) return undefined;
    let added: Project | undefined;
    await run(async () => (added = await api.addProject(path)), t`Project added.`);
    if (added) await reload();
    return added;
  }, [t, run, reload]);
  return { data, reload, updateSettings, addProject };
}
