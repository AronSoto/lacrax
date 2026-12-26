import type { Settings } from '@lacrax/lib/api';

// Those that Lacrax knows how to open, by the name that the settings keep.
export const EDITORS = [
  ['code', 'VS Code'],
  ['cursor', 'Cursor'],
] as const;

export const editorName = ({ editor }: Pick<Settings, 'editor'>) =>
  EDITORS.find(([id]) => id === editor)?.[1] ?? EDITORS[0][1];
