import { useT } from '@verbaly/react';
import { useNow } from './useNow';
import { type AiInfo, tightest, usageOf } from '@lacrax/utils/ais';

// What is used of the plan of an AI, by the window that will stop it first.
export function useUsage(ai: AiInfo) {
  const now = useNow(60000);
  return usageOf(useT(), tightest(ai.limits, now), now);
}
