import { useT } from '@verbaly/react';
import { open } from '@tauri-apps/plugin-dialog';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useBackendEvent } from '@lacrax/hooks/useBackendEvent';
import { useMedia } from '@lacrax/hooks/useMedia';
import { useOneAtATime } from '@lacrax/hooks/useOneAtATime';
import {
  api,
  type AppState,
  type ExternalSession,
  type Notice,
  type Project,
  type Settings,
  type Task,
} from '@lacrax/lib/api';
import { applyLanguage } from '@lacrax/lib/i18n';
import { noticeWords } from '@lacrax/utils/notices';
import { type Problem, toProblem } from '@lacrax/utils/problems';
import { queue, tasksOf, type ViewName } from '@lacrax/utils/queue';
import { hasChanges, hasWork, isChat } from '@lacrax/utils/tasks';
import type { AppValue, DialogName, TabName } from './context';
import { useAis } from './useAis';
import { useGithub } from './useGithub';
import { useTray } from './useTray';

// Enough to see the piece go into its place before the next decision takes it.
const SETTLES_IN = 260;
// Narrower than this, an open sidebar leaves no room to read the code.
const NARROW = '(max-width: 1279px)';

// A review starts in what changed: it is what there is to look at.
const firstTab = (task?: Task): TabName =>
  task?.status === 'review' && hasChanges(task) ? 'changes' : 'conversation';

// Where a task is found when it is not in the list that is open. A chat has the whole sheet.
const viewFor = (task?: Task): ViewName => {
  if (task && isChat(task)) return 'chat';
  return !task || queue([task], 'inbox').length ? 'inbox' : 'history';
};

// Everything the window knows: the backend's data, what is on screen and the last notice.
export function useAppState() {
  const t = useT();
  const [data, setData] = useState<AppState>();
  const [externalSessions, setExternalSessions] = useState<ExternalSession[]>([]);
  const [view, setView] = useState<ViewName>('home');
  // Going there again leaves its box ready, also when it was already open.
  const [homeKey, setHomeKey] = useState(0);
  const [place, setPlace] = useState('');
  const [opened, setOpened] = useState<{ id: string; tab: TabName }>({
    id: '',
    tab: 'conversation',
  });
  const latest = useRef<Task[]>([]);
  const hasReopened = useRef(false);
  const where = useRef({ view, place });
  useEffect(() => {
    where.current = { view, place };
  }, [view, place]);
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
      const before = hasReopened.current ? null : state.reopen;
      hasReopened.current = true;
      const open = state.tasks.find((x) => x.id === before);
      if (open) {
        setView(viewFor(open));
        setOpened((now) => (now.id ? now : { id: open.id, tab: firstTab(open) }));
      }
    } catch (e) {
      setError(toProblem(e));
    }
  });
  useEffect(() => void reload(), [reload]);
  const ais = useAis(data?.accounts);
  const github = useGithub();
  useBackendEvent('tasks', reload);
  useBackendEvent('account', reload);
  useBackendEvent<Problem>('trouble', setError);
  // The backend says what happened, and here it gets its words.
  useBackendEvent<Notice>('notice', (n) =>
    api.notify({ task: n.task, project: n.project, ...noticeWords(t, n) }),
  );
  const showView = useCallback((next: ViewName) => {
    setView(next);
    setPlace('');
  }, []);
  const goHome = useCallback(() => {
    showView('home');
    setHomeKey((n) => n + 1);
  }, [showView]);
  const openPlace = useCallback((next: 'agent' | 'project', id: string) => {
    setView(next);
    setPlace(id);
    // First, its page: none of its tasks.
    setOpened({ id: '', tab: 'conversation' });
  }, []);
  const openTask = useCallback(
    (id: string, tab?: TabName) => {
      const task = latest.current.find((x) => x.id === id);
      const now = where.current;
      const isListed = task && now.view !== 'ais' && queue(tasksOf([task], now), now.view).length;
      // A chat leaves the inbox as soon as it answers: it would go from under who reads it.
      const isPassing = task && isChat(task) && now.view === 'inbox';
      if (!isListed || isPassing) showView(viewFor(task));
      setOpened({ id, tab: tab ?? firstTab(task) });
      // There, the task says it itself.
      offerMerge((now) => (now === id ? '' : now));
    },
    [showView],
  );

  // A click on a Windows notice.
  useBackendEvent<string>('open-task', (id) => openTask(id));

  // Listing external sessions starts a process: only while the window is visible.
  const hasClaude = !!ais.find((ai) => ai.id === 'claude')?.program?.version;
  useEffect(() => {
    if (!hasClaude) return;
    const refresh = () => {
      if (!document.hidden)
        api.externalSessions().then(setExternalSessions, () => setExternalSessions([]));
    };
    refresh();
    const i = setInterval(refresh, 45000);
    return () => clearInterval(i);
  }, [hasClaude]);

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

  const groups = useMemo(
    () => queue(tasksOf(data?.tasks ?? [], { view, place }), view, data?.settings.cleared),
    [data, place, view],
  );
  const listed = groups.flatMap((group) => group.tasks);
  const isPlace = view === 'agent' || view === 'project';
  const chat = data?.tasks.find((x) => x.id === opened.id && isChat(x));
  const stays = view === 'chat' || view === 'inbox' ? chat : undefined;
  const selected =
    listed.find((x) => x.id === opened.id) ?? stays ?? (isPlace ? undefined : listed[0]);
  // The person has just deleted it.
  if (view === 'chat' && data && !selected) goHome();
  // Its page left with it: a proposal that was discarded, or an agent that was deleted.
  const isGone =
    view === 'agent' && !!data && !data.agents.some((a) => a.id === place && !a.is_gone);
  if (isGone) showView('inbox');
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
      ais,
      github,
      externalSessions,
      theme,
      folded: isNarrow ? !shownAnyway : folded.includes('sidebar'),
      toggleSidebar: () => (isNarrow ? setShownAnyway(!shownAnyway) : toggle('sidebar')),
      toggleSection: toggle,
      view,
      place,
      groups,
      selected,
      tab: opened.tab,
      reload,
      run,
      openPlace,
      openTask,
      goOn,
      offerMerge,
      newVersion,
      offerVersion,
      showView,
      goHome,
      openDialog: setDialog,
      project: (id) => data.projects.find((p) => p.id === id),
      agent: (id) => data.agents.find((a) => a.id === id),
      updateSettings,
      addProject: async () => {
        const path = await open({ directory: true, title: t`Choose the folder of the repository` });
        if (!path) return undefined;
        let added: Project | undefined;
        await run(async () => (added = await api.addProject(path)), t`Project added.`);
        if (added) await reload();
        return added;
      },
    };
  }, [
    t,
    data,
    ais,
    github,
    externalSessions,
    theme,
    isNarrow,
    shownAnyway,
    view,
    place,
    groups,
    selected,
    opened.tab,
    reload,
    run,
    showView,
    goHome,
    openPlace,
    openTask,
    goOn,
    newVersion,
  ]);
  useTray(value);

  const onShortcut = useEffectEvent((e: KeyboardEvent) => {
    if (!e.ctrlKey || e.altKey || e.shiftKey) return;
    const key = e.key.toLowerCase();
    const d = { k: 'palette', ',': 'settings' }[key] as DialogName | undefined;
    if (!d && key !== 'b' && key !== 'n') return;
    e.preventDefault();
    if (d) setDialog(d);
    else if (key === 'n') {
      setDialog('');
      goHome();
    } else if (!e.repeat) value?.toggleSidebar();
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
  return { value, homeKey, dialog, setDialog, finished, closeFinished, notice, error, setError };
}
