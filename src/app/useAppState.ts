import { open } from '@tauri-apps/plugin-dialog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type AppState, type ClaudeInfo, type ExternalSession } from '../lib/api';
import { useBackendEvent, useMedia } from '../lib/hooks';
import type { AppValue, DialogName, TabName, ViewName } from './context';

// Everything the window knows: the backend's data, what is on screen and the last notice.
export function useAppState() {
  const [data, setData] = useState<AppState>();
  const [claude, setClaude] = useState<ClaudeInfo | null>(null);
  const [externalSessions, setExternalSessions] = useState<ExternalSession[]>([]);
  const [view, setView] = useState<ViewName>('inbox');
  const [projectFilter, filterByProject] = useState('');
  const [selected, select] = useState('');
  const [openTab, setOpenTab] = useState<{ id: string; tab: TabName } | null>(null);
  const [dialog, setDialog] = useState<DialogName>('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const systemIsLight = useMedia('(prefers-color-scheme: light)');

  const busy = useRef<Promise<void> | null>(null);
  const reload = useCallback(() => {
    // Several notices in a row share one pending query.
    const pendingReload = (busy.current ?? Promise.resolve())
      .then(() => api.loadState())
      .then(setData, (e) => setError(String(e)));
    busy.current ??= pendingReload.finally(() => {
      busy.current = null;
    });
    return pendingReload;
  }, []);
  const reloadClaude = useCallback(() => void api.claude().then(setClaude), []);
  useEffect(() => {
    void reload();
    reloadClaude();
  }, [reload, reloadClaude]);
  useBackendEvent('tasks', reload);
  useBackendEvent('usage', reload);
  // A click on a Windows notice.
  useBackendEvent<string>('open-task', (id) => {
    select(id);
    setOpenTab({ id, tab: 'conversation' });
  });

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
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey) return;
      const d = { k: 'palette', n: 'new-task', ',': 'settings' }[e.key.toLowerCase()] as
        DialogName | undefined;
      if (d) {
        e.preventDefault();
        setDialog(d);
      }
    };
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

  const run = useCallback(async (action: () => Promise<unknown>, success = '') => {
    try {
      await action();
      setError('');
      if (success) setNotice(success);
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    }
  }, []);

  const value = useMemo<AppValue | null>(() => {
    if (!data) return null;
    return {
      ...data,
      claude,
      externalSessions,
      theme,
      view,
      projectFilter,
      reload,
      reloadClaude,
      run,
      filterByProject,
      select,
      openDialog: setDialog,
      selected: data.tasks.find((t) => t.id === selected),
      showView: (next) => {
        setView(next);
        setOpenTab(null);
      },
      openTask: (id, tab = 'conversation') => {
        select(id);
        setOpenTab({ id, tab });
      },
      project: (id) => data.projects.find((p) => p.id === id),
      updateSettings: (change) => {
        const settings = { ...data.settings, ...change };
        setData({ ...data, settings });
        void run(() => api.saveSettings(settings));
      },
      addProject: async () => {
        const path = await open({ directory: true, title: 'Elige la carpeta del repo' });
        if (path && (await run(() => api.addProject(path), 'Proyecto agregado.'))) await reload();
      },
    };
  }, [
    data,
    claude,
    externalSessions,
    theme,
    view,
    projectFilter,
    selected,
    reload,
    reloadClaude,
    run,
  ]);

  return { value, openTab, setOpenTab, dialog, setDialog, notice, error, setError };
}
