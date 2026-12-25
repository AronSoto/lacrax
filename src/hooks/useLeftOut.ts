import { useT } from '@verbaly/react';
import { type Ai, api } from '@lacrax/lib/api';
import { leftOut } from '@lacrax/utils/agents';
import { useLoad } from './useLoad';

// What each AI would leave out of an agent, in words. Of a task without one, nothing.
export function useLeftOut(agent: string) {
  const t = useT();
  const { data = [] } = useLoad(agent, async () =>
    agent ? (await api.agentPage(agent)).pieces : [],
  );
  return (ai: Ai) => leftOut(t, ai, data);
}
