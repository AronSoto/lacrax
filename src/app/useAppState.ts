import { useT } from '@verbaly/react';
import { useMemo, useState } from 'react';
import { useBackendEvent } from '@lacrax/hooks/useBackendEvent';
import { api, type Notice } from '@lacrax/lib/api';
import type { AppValue, DialogName } from '@lacrax/state/context';
import { noticeWords } from '@lacrax/utils/notices';
import { useAis } from './useAis';
import { useData } from './useData';
import { useGithub } from './useGithub';
import { useMenu } from './useMenu';
import { useNavigation } from './useNavigation';
import { useNoBrowserMenu } from './useNoBrowserMenu';
import { useOutcome } from './useOutcome';
import { useShortcuts } from './useShortcuts';
import { useSidebar } from './useSidebar';
import { useTheme } from './useTheme';
import { useTray } from './useTray';

// Everything the window knows, put together: each part is in its own hook, next to this one.
export function useAppState() {
  const t = useT();
  const { run, notice, error, setError } = useOutcome();
  const { data, reload, updateSettings, addProject } = useData(run, setError);
  const { navigation, pageKey } = useNavigation(data);
  const menu = useMenu();
  const sidebar = useSidebar(updateSettings, data?.settings.folded);
  const theme = useTheme(data?.settings.theme);
  const ais = useAis(data?.accounts);
  const github = useGithub();
  const [dialog, setDialog] = useState<DialogName>('');
  const [newVersion, offerVersion] = useState('');
  // The backend says what happened, and here it gets its words.
  useBackendEvent<Notice>('notice', (n) =>
    api.notify({ task: n.task, project: n.project, ...noticeWords(t, n) }),
  );

  const value = useMemo<AppValue | null>(() => {
    if (!data) return null;
    return {
      ...data,
      ...navigation,
      ...menu,
      ...sidebar,
      ais,
      github,
      theme,
      newVersion,
      offerVersion,
      openDialog: setDialog,
      project: (id) => data.projects.find((p) => p.id === id),
      agent: (id) => data.agents.find((a) => a.id === id),
      updateSettings,
      addProject,
      run,
      reload,
    };
  }, [
    data,
    navigation,
    menu,
    sidebar,
    ais,
    github,
    theme,
    newVersion,
    updateSettings,
    addProject,
    run,
    reload,
  ]);
  useTray(value);
  useNoBrowserMenu();
  useShortcuts({
    openDialog: setDialog,
    goHome: navigation.goHome,
    // Until the settings arrive there is nothing to fold.
    toggleSidebar: () => value?.toggleSidebar(),
  });
  return { value, pageKey, dialog, setDialog, notice, error, setError };
}
