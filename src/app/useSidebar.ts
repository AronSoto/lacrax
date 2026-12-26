import { useMemo, useState } from 'react';
import { useMedia } from '@lacrax/hooks/useMedia';
import type { AppValue } from '@lacrax/state/context';

// Narrower than this, an open sidebar leaves no room to read the code.
const NARROW = '(max-width: 1279px)';
const NONE: string[] = [];

// What of the sidebar is folded: all of it or a part, by the person or for lack of room.
export function useSidebar(updateSettings: AppValue['updateSettings'], folded = NONE) {
  const isNarrow = useMedia(NARROW);
  // Opening it in a narrow window is for that moment: what the person chose stays the same.
  const [shownAnyway, setShownAnyway] = useState(false);
  if (shownAnyway && !isNarrow) setShownAnyway(false);
  return useMemo(() => {
    const toggle = (name: string) =>
      updateSettings({
        folded: folded.includes(name) ? folded.filter((x) => x !== name) : [...folded, name],
      });
    return {
      folded: isNarrow ? !shownAnyway : folded.includes('sidebar'),
      toggleSidebar: () => (isNarrow ? setShownAnyway(!shownAnyway) : toggle('sidebar')),
      toggleSection: toggle,
    };
  }, [folded, isNarrow, shownAnyway, updateSettings]);
}
