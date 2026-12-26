import { useCallback, useEffect, useState } from 'react';
import { useBackendEvent } from '@lacrax/hooks/useBackendEvent';
import type { AppValue } from '@lacrax/state/context';
import { type Problem, toProblem } from '@lacrax/utils/problems';

const SHOWN = 6000;

// How what was asked for ended: what went well is said for a moment, and what failed stays.
export function useOutcome() {
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<Problem | null>(null);
  useEffect(() => {
    if (!notice) return;
    const i = setTimeout(() => setNotice(''), SHOWN);
    return () => clearTimeout(i);
  }, [notice]);
  // What failed behind the window, with nobody waiting for its answer.
  useBackendEvent<Problem>('trouble', setError);
  const run = useCallback<AppValue['run']>(async (action, success = '') => {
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
  return { run, notice, error, setError };
}
