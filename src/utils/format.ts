import { currentLocale, type T } from '@lacrax/lib/i18n';

export function formatDuration(t: T, ms: number) {
  const min = Math.floor(ms / 60000);
  if (min < 1) return t`now`;
  if (min < 60) return t`${min} min`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  if (h < 24) return rest ? t`${h} h ${rest} min` : t`${h} h`;
  const days = Math.floor(h / 24);
  return t`${days} d`;
}

export function formatMoment(ms: number) {
  const d = new Date(ms);
  const today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString(
    currentLocale(),
    today
      ? { hour: '2-digit', minute: '2-digit' }
      : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' },
  );
}

export function formatTokens(t: T, n: number) {
  const thousands = Math.round(n / 1000);
  return n >= 1000 ? t`${thousands}k tokens` : t`{${n} | one: # token | other: # tokens}`;
}
