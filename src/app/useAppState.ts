import { useT } from '@verbaly/react';
import { open } from '@tauri-apps/plugin-dialog';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useBackendEvent } from '@lacrax/hooks/useBackendEvent';
import { useMedia } from '@lacrax/hooks/useMedia';
import { useOneAtATime } from '@lacrax/hooks/useOneAtATime';
import {
  api,
  type AppState,
  type ClaudeInfo,
  type ExternalSession,
  type Notice,
  type Settings,
  type Task,
} from '@lacrax/lib/api';
import { applyLanguage } from '@lacrax/lib/i18n';
import { noticeWords } from '@lacrax/utils/notices';
import { type Problem, toProblem } from '@lacrax/utils/problems';
import { queue, type ViewName } from '@lacrax/utils/queue';
import { hasChanges, hasWork } from '@lacrax/utils/tasks';
import type { AppValue, DialogName, TabName } from './context';
import { useGithub } from './useGithub';
import { useTray } from './useTray';

// Enough to see the piece go into its place before the next decision takes it.
const SETTLES_IN = 260;
// Narrower than this, an open sidebar leaves no room to read the code.
const NARROW = '(max-width: 1279px)';

// A review starts in what changed: it is what there is to look at.
const firstTab = (task?: Task): TabName =>
  task?.status === 'review' && hasChanges(task) ? 'changes' : 'conversation';

// Everything the window knows: the backend's data, what is on screen and the last notice.
export function useAppState() {
  const t = useT();
  const [data, setData] = useState<AppState>();
  const [claude, setClaude] = useState<ClaudeInfo | null>(null);
  const [accountCheck, setAccountCheck] = useState<{ running: boolean; error: Problem | null }>({
    running: false,
    error: null,
  });
  const [externalSessions, setExternalSessions] = useState<ExternalSession[]>([]);
  const [view, setView] = useState<ViewName>('inbox');
  const [projectFilter, filterByProject] = useState('');
  const [opened, setOpened] = useState<{ id: string; tab: TabName }>({
    id: '',
    tab: 'conversation',
  });
  const latest = useRef<Task[]>([]);
  const [dialog, setDialog] = useState<DialogName>('');
  const [offered, offerMerge] = useState('');
  const closeFinished = useCallback(() => offerMerge(''), []);
  const [newVersion, offerVersion] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<Problem | null>(null);
  const systemIsLight = useMedia('(prefers-color-scheme: light)');

  const reload = useOneAtATime(async () => {
    try {
      const state = await api.loadState();
      await applyLanguage(state.settings.language);
      latest.current = state.tasks;
      setData(state);
      // After an update, the task that was open.
      const before = state.reopen;
      const tab = firstTab(state.tasks.find((x) => x.id === before));
      if (before) setOpened((now) => (now.id ? now : { id: before, tab }));
    } catch (e) {
      setError(toProblem(e));
    }
  });
  const reloadClaude = useCallback(() => void api.claude().then(setClaude, () => undefined), []);
  useEffect(() => {
    void reload();
    reloadClaude();
  }, [reload, reloadClaude]);
  const refreshAccount = useOneAtATime(async () => {
    setAccountCheck((now) => ({ ...now, running: true }));
    const error = await api.refreshAccount().then(() => null, toProblem);
    setAccountCheck({ running: false, error });
  });
  // On opening, with another Claude Code, and on coming back from signing in.
  const signedOut = data?.account?.signed_in === false;
  useEffect(() => {
    if (claude?.version) void refreshAccount();
  }, [claude, refreshAccount]);
  useEffect(() => {
    if (!signedOut) return;
    const check = () => void refreshAccount();
    addEventListener('focus', check);
    return () => removeEventListener('focus', check);
  }, [signedOut, refreshAccount]);
  const github = useGithub();
  useBackendEvent('tasks', reload);
  useBackendEvent('account', reload);
  useBackendEvent<Problem>('trouble', setError);
  // The backend says what happened, and here it gets its words.
  useBackendEvent<Notice>('notice', (n) =>
    api.notify({ task: n.task, project: n.project, ...noticeWords(t, n) }),
  );
  const openTask = useCallback((id: string, tab?: TabName) => {
    const task = latest.current.find((x) => x.id === id);
    setView((now) => {
      if (!task) return 'inbox';
      if (now !== 'ais' && queue([task], now).length) return now;
      return queue([task], 'inbox').length ? 'inbox' : 'history';
    });
    filterByProject((project) => (!task || task.project === project ? project : ''));
    setOpened({ id, tab: tab ?? firstTab(task) });
    // There, the task says it itself.
    offerMerge((now) => (now === id ? '' : now));
  }, []);

  // A click on a Windows notice.
  useBackendEvent<string>('open-task', (id) => openTask(id));

  // Listing external sessions starts a process: only while the window is visible.
  useEffect(() => {
    if (!claude?.version) return;
    const refresh = () => {
      if (!document.hidden)
        api.externalSessions().then(setExternalSessions, () => setExternalSessions([]));
    };
    refresh();
    const i = setInterval(refresh, 45000);
    return () => clearInterval(i);
  }, [claude?.version]);

  useEffect(() => {
    if (!notice) return;
    const i = setTimeout(() => setNotice(''), 6000);
    return () => clearTimeout(i);
  }, [notice]);

  const preference = data?.settings.theme ?? 'dark';
  const theme =
    preference === 'light' || (preference === 'system' && systemIsLight) ? 'light' : 'dark';
  // Until the settings arrive, the page keeps the theme the backend opened it with.
  const isLoaded = !!data;
  useEffect(() => {
    if (isLoaded) document.documentElement.dataset.theme = theme;
  }, [isLoaded, theme]);

  // Opening it in a narrow window is for that moment: what the person chose stays the same.
  const isNarrow = useMedia(NARROW);
  const [shownAnyway, setShownAnyway] = useState(false);
  if (shownAnyway && !isNarrow) setShownAnyway(false);

  const run = useCallback(async (action: () => Promise<unknown>, success = '') => {
    try {
      await action();
      setError(null);
      if (success) setNotice(success);
      return true;
    } catch (e) {
      setError(toProblem(e));
      return false;
    }
  }, []);

  const groups = useMemo(() => {
    const tasks = data?.tasks ?? [];
    return queue(projectFilter ? tasks.filter((x) => x.project === projectFilter) : tasks, view);
  }, [data, projectFilter, view]);
  const listed = groups.flatMap((group) => group.tasks);
  const selected = listed.find((x) => x.id === opened.id) ?? listed[0];
  // It stays the same one while the list changes around it.
  if (selected && selected.id !== opened.id)
    setOpened({ id: selected.id, tab: firstTab(selected) });

  const waiting = useRef<Task[]>([]);
  useEffect(() => {
    waiting.current = groups.find((group) => group.id === 'waiting')?.tasks ?? [];
  }, [groups]);
  const goOn = useCallback((from: string) => {
    setTimeout(() => {
      const next = waiting.current.find((x) => x.id !== from);
      if (next) setOpened((now) => (now.id === from ? { id: next.id, tab: firstTab(next) } : now));
    }, SETTLES_IN);
  }, []);

  const value = useMemo<AppValue | null>(() => {
    if (!data) return null;
    const updateSettings = (change: Partial<Settings>) => {
      const settings = { ...data.settings, ...change };
      setData({ ...data, settings });
      if (change.language) void applyLanguage(change.language);
      // An answer that was on its way still carries the old ones.
      void run(() => api.saveSettings(settings)).then(reload);
    };
    const { folded } = data.settings;
    const toggle = (name: string) =>
      updateSettings({
        folded: folded.includes(name) ? folded.filter((x) => x !== name) : [...folded, name],
      });
    return {
      ...data,
      claude,
      checkingAccount: accountCheck.running,
      accountError: accountCheck.error,
      refreshAccount,
      github,
      externalSessions,
      theme,
      folded: isNarrow ? !shownAnyway : folded.includes('sidebar'),
      toggleSidebar: () => (isNarrow ? setShownAnyway(!shownAnyway) : toggle('sidebar')),
      toggleSection: toggle,
      view,
      projectFilter,
      groups,
      selected,
      tab: opened.tab,
      reload,
      reloadClaude,
      run,
      filterByProject,
      openTask,
      goOn,
      offerMerge,
      newVersion,
      offerVersion,
      showView: setView,
      openDialog: setDialog,
      project: (id) => data.projects.find((p) => p.id === id),
      updateSettings,
      addProject: async () => {
        const path = await open({ directory: true, title: t`Choose the folder of the repository` });
        if (path && (await run(() => api.addProject(path), t`Project added.`))) await reload();
      },
    };
  }, [
    t,
    data,
    claude,
    accountCheck,
    refreshAccount,
    github,
    externalSessions,
    theme,
    isNarrow,
    shownAnyway,
    view,
    projectFilter,
    groups,
    selected,
    opened.tab,
    reload,
    reloadClaude,
    run,
    openTask,
    goOn,
    newVersion,
  ]);
  useTray(value);

  const onShortcut = useEffectEvent((e: KeyboardEvent) => {
    if (!e.ctrlKey || e.altKey || e.shiftKey) return;
    const key = e.key.toLowerCase();
    const d = { k: 'palette', n: 'new-task', ',': 'settings' }[key] as DialogName | undefined;
    if (!d && key !== 'b') return;
    e.preventDefault();
    if (d) setDialog(d);
    else if (!e.repeat) value?.toggleSidebar();
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onShortcut(e);
    // A browser menu has no place in an app; it stays only for copy and paste.
    const onContextMenu = (e: MouseEvent) => {
      if (
        !(e.target as Element).closest('input, textarea, .selectable') &&
        !getSelection()?.toString()
      )
        e.preventDefault();
    };
    addEventListener('keydown', onKey);
    addEventListener('contextmenu', onContextMenu);
    return () => {
      removeEventListener('keydown', onKey);
      removeEventListener('contextmenu', onContextMenu);
    };
  }, []);

  const finished = data?.tasks.find((x) => x.id === offered && hasWork(x) && x.id !== selected?.id);
  return { value, dialog, setDialog, finished, closeFinished, notice, error, setError };
}
