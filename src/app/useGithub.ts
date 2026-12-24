import { useEffect, useMemo, useState } from 'react';
import { useOneAtATime } from '@lacrax/hooks/useOneAtATime';
import { api } from '@lacrax/lib/api';
import { toProblem } from '@lacrax/utils/problems';
import type { GithubCheck } from './context';

const UNKNOWN: Omit<GithubCheck, 'refresh'> = { info: null, error: null, running: false };

// Whoever never creates a PR never asks: it opens a program that goes to GitHub.
export function useGithub(): GithubCheck {
  const [check, setCheck] = useState(UNKNOWN);
  const refresh = useOneAtATime(async () => {
    setCheck((now) => ({ ...now, running: true }));
    const answer = await api.github().then(
      (info) => ({ info, error: null }),
      (e) => ({ info: null, error: toProblem(e) }),
    );
    setCheck({ ...answer, running: false });
  });
  // The person installs it or signs in in another window, and comes back.
  const isPending = !!check.error || (!!check.info && check.info.state !== 'ready');
  useEffect(() => {
    if (!isPending) return;
    const look = () => void refresh();
    addEventListener('focus', look);
    return () => removeEventListener('focus', look);
  }, [isPending, refresh]);
  return useMemo(() => ({ ...check, refresh }), [check, refresh]);
}
