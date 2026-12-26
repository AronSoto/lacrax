import { useEffect } from 'react';

// A browser menu has no place in an app; it stays only for copy and paste.
export function useNoBrowserMenu() {
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const isText = (e.target as Element).closest('input, textarea, .selectable');
      if (!isText && !getSelection()?.toString()) e.preventDefault();
    };
    addEventListener('contextmenu', onContextMenu);
    return () => removeEventListener('contextmenu', onContextMenu);
  }, []);
}
