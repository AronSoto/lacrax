import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOneAtATime } from '@lacrax/hooks/useOneAtATime';
import { api, type Ai, type AiAccount, type AppState, type ProgramInfo } from '@lacrax/lib/api';
import { type AiInfo, OLD } from '@lacrax/utils/ais';
import { type Problem, toProblem } from '@lacrax/utils/problems';

// Those of this PC, always in the same order. Another one is a line here.
export function useAis(accounts?: AppState['accounts']): AiInfo[] {
  const claude = useAi('claude', accounts);
  const codex = useAi('codex', accounts);
  return useMemo(() => [claude, codex], [claude, codex]);
}

function useAi(id: Ai, accounts?: AiAccount[]): AiInfo {
  const [program, setProgram] = useState<ProgramInfo | null>(null);
  const [check, setCheck] = useState<{ running: boolean; error: Problem | null }>({
    running: false,
    error: null,
  });
  const { account = null, limits = [] } = accounts?.find((x) => x.ai === id) ?? {};
  const find = useCallback(() => void api.program(id).then(setProgram, () => undefined), [id]);
  useEffect(find, [find]);
  const refresh = useOneAtATime(async () => {
    setCheck((now) => ({ ...now, running: true }));
    const error = await api.refreshAccount(id).then(() => null, toProblem);
    setCheck({ running: false, error });
  });
  // On opening, with another program, and on coming back from signing in.
  useEffect(() => {
    if (program?.version) void refresh();
  }, [program, refresh]);
  const [bringing, setBringing] = useState({ running: false, isDone: false });
  const update = useOneAtATime(async () => {
    setBringing({ running: true, isDone: false });
    const error = await api.updateProgram(id).then(() => null, toProblem);
    // Without a newer one it stays as old as it was: it is not offered twice.
    setBringing({ running: false, isDone: !error });
    setCheck((now) => ({ ...now, error }));
    if (!error) find();
  });
  const isOld = !bringing.isDone && (program?.days ?? 0) >= OLD;
  const signedOut = account?.signed_in === false;
  useEffect(() => {
    if (!signedOut) return;
    const again = () => void refresh();
    addEventListener('focus', again);
    return () => removeEventListener('focus', again);
  }, [signedOut, refresh]);
  // The backend sends everything anew each time: only what changed makes another one.
  const kept = JSON.stringify([account, limits]);
  return useMemo(() => {
    const [account, limits] = JSON.parse(kept) as [AiInfo['account'], AiInfo['limits']];
    const { running: checking, error } = check;
    const updating = bringing.running;
    const now = { checking, updating, isOld, error };
    return { id, program, account, limits, ...now, refresh, find, update };
  }, [id, program, kept, check, bringing, isOld, refresh, find, update]);
}
