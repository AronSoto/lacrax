import { useT } from '@verbaly/react';
import { useNow } from './useNow';
import type { Limit } from '@lacrax/lib/api';
import { leftOf } from '@lacrax/utils/ais';
import { formatMoment } from '@lacrax/utils/format';

// What is left of a window of the plan, in a few words, or when it is back.
export function useLeft(limit: Limit | undefined) {
  const t = useT();
  const now = useNow(60000);
  const left = limit && leftOf(limit, now);
  const moment = formatMoment(limit?.resets_at ?? 0);
  if (left === undefined) return { left, words: '', tone: 'muted' };
  if (left > 0) return { left, words: t`{${left}:percent} left`, tone: 'muted' };
  return { left, words: limit?.resets_at ? t`Back ${moment}` : t`Limit reached`, tone: 'amber' };
}
