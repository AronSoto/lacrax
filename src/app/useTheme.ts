import { useEffect } from 'react';
import { useMedia } from '@lacrax/hooks/useMedia';
import type { AppValue } from '@lacrax/state/context';

// The one the person chose, or that of the system, on the whole page.
export function useTheme(preference?: string): AppValue['theme'] {
  const systemIsLight = useMedia('(prefers-color-scheme: light)');
  const isLight = preference === 'light' || (preference === 'system' && systemIsLight);
  const theme = isLight ? 'light' : 'dark';
  // Until the settings arrive, the page keeps the theme the backend opened it with.
  const isKnown = preference !== undefined;
  useEffect(() => {
    if (isKnown) document.documentElement.dataset.theme = theme;
  }, [isKnown, theme]);
  return theme;
}
