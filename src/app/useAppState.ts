import { useT } from '@verbaly/react';
import { open } from '@tauri-apps/plugin-dialog';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useBackendEvent } from '@lacrax/hooks/useBackendEvent';
import { useMedia } from '@lacrax/hooks/useMedia';
import { useOneAtATime } from '@lacrax/hooks/useOneAtATime';
import { api, type AppState, type Notice, type Project, type Settings } from '@lacrax/lib/api';
import { applyLanguage } from '@lacrax/lib/i18n';
import { noticeWords } from '@lacrax/utils/notices';
import { type Problem, toProblem } from '@lacrax/utils/problems';
import type { ViewName } from '@lacrax/utils/lists';
import type { AppValue, DialogName, ItemAt, OpenMenu, TabName } from '@lacrax/state/context';
import { useAis } from './useAis';
import { useGithub } from './useGithub';
import { useTray } from './useTray';

// Narrower than this, an open sidebar leaves no room to read the code.
const NARROW = '(max-width: 1279px)';

// Everything the window knows: the backend's data, what is on screen and the last notice.
export function useAppState() {
  const t = useT();
  const [data, setData] = useState<AppState>();
  const [view, setView] = useState<ViewName>('home');
  // Going to a page again leaves its box ready, also when it was already open.
  const [pageKey, setPageKey] = useState(0);
  const [place, setPlace] = useState('');
  const [showsHow, setShowsHow] = useState(false);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [naming, setNaming] = useState<ItemAt | null>(null);
  const [opened, setOpened] = useState<{ id: string; tab: TabName }>({
    id: '',
    tab: 'conversation',
  });
  const hasReopened = useRef(false);
  const [dialog, setDialog] = useState<DialogName>('');
  const [newVersion, offerVersion] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<Problem | null>(null);
  const systemIsLight = useMedia('(prefers-color-scheme: light)');

  const reload = useOneAtATime(async () => {
    try {
      const state = await api.loadState();
      await applyLanguage(state.settings.language);
      setData(state);
      // After an update, the task that was open.
      const before = hasReopened.current ? null : state.reopen;
      hasReopened.current = true;
      const open = state.tasks.find((x) => x.id === before);
      if (open) {
        setView('task');
        setOpened((now) => (now.id ? now : { id: open.id, tab: 'conversation' }));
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
  const showView = useCallback((next: ViewName, id = '', how = false) => {
    setView(next);
    setPlace(id);
    setShowsHow(how);
    // Whoever goes somewhere is done with the name they were writing.
    setNaming(null);
    setPageKey((n) => n + 1);
  }, []);
  const goHome = useCallback(() => showView('home'), [showView]);
  const openTask = useCallback(
    (id: string) => {
      showView('task');
      // What it needs from the person is in what was said.
      setOpened({ id, tab: 'conversation' });
    },
    [showView],
  );
  const showTab = useCallback((tab: TabName) => setOpened(({ id }) => ({ id, tab })), []);

  // A click on a Windows notice.
  useBackendEvent<string>('open-task', (id) => openTask(id));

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

  const found = data?.tasks.find((x) => x.id === opened.id);
  const selected = view === 'task' ? found : undefined;
  // The person has just deleted it.
  if (view === 'task' && data && !selected) goHome();
  // Its page left with it: an agent that was deleted or discarded, or a project that was taken out.
  const isHere = {
    agent: () => data?.agents.some((a) => a.id === place && !a.is_gone),
    project: () => data?.projects.some((p) => p.id === place),
  };
  if (data && (view === 'agent' || view === 'project') && !isHere[view]()) goHome();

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
      theme,
      folded: isNarrow ? !shownAnyway : folded.includes('sidebar'),
      toggleSidebar: () => (isNarrow ? setShownAnyway(!shownAnyway) : toggle('sidebar')),
      toggleSection: toggle,
      view,
      place,
      selected,
      tab: opened.tab,
      reload,
      run,
      openPlace: showView,
      showsHow,
      menu,
      openMenu: (next) => setMenu((now) => ({ ...next, key: (now?.key ?? 0) + 1 })),
      closeMenu: (old) => setMenu((now) => (now === old ? null : now)),
      naming,
      setNaming,
      openTask,
      showTab,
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
    theme,
    isNarrow,
    shownAnyway,
    view,
    place,
    showsHow,
    menu,
    naming,
    selected,
    opened.tab,
    reload,
    run,
    showView,
    goHome,
    openTask,
    showTab,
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
      // What is being written, like a name, is kept as on pressing outside of it
      (document.activeElement as HTMLElement | null)?.blur();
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

  return { value, pageKey, dialog, setDialog, notice, error, setError };
}
