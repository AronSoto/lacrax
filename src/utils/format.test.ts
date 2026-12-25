import { verbaly } from 'verbaly/app';
import { expect, test, vi } from 'vitest';
import { applyLanguage } from '@lacrax/lib/i18n';
import { formatDuration, formatMoment, formatTokens } from './format';

const MINUTE = 60000;
const HOUR = 60 * MINUTE;

test('a duration keeps its two biggest units', () => {
  const read = (ms: number) => formatDuration(verbaly.t, ms);
  expect(read(59999)).toBe('now');
  expect(read(MINUTE)).toBe('1 min');
  expect(read(59 * MINUTE)).toBe('59 min');
  expect(read(HOUR)).toBe('1 h');
  expect(read(HOUR + MINUTE)).toBe('1 h 1 min');
  expect(read(23 * HOUR + 59 * MINUTE)).toBe('23 h 59 min');
  expect(read(49 * HOUR)).toBe('2 d');
});

test('tokens are counted one by one below a thousand', () => {
  const read = (n: number) => formatTokens(verbaly.t, n);
  expect(read(1)).toBe('1 token');
  expect(read(999)).toBe('999 tokens');
  expect(read(1000)).toBe('1k tokens');
  expect(read(12600)).toBe('13k tokens');
});

test('a moment says the day only when it is not today', () => {
  vi.setSystemTime(new Date(2027, 2, 5, 18, 0));
  expect(formatMoment(new Date(2027, 2, 5, 9, 30).getTime())).toBe('09:30 AM');
  expect(formatMoment(new Date(2027, 2, 4, 9, 30).getTime())).toContain('Mar 4');
  // In short, one of the two is enough.
  expect(formatMoment(new Date(2027, 2, 5, 9, 30).getTime(), true)).toBe('09:30 AM');
  expect(formatMoment(new Date(2027, 2, 9, 9, 30).getTime(), true)).toBe('Mar 9');
  vi.useRealTimers();
});

test('all of them follow the language', async () => {
  await applyLanguage('es');
  expect(formatDuration(verbaly.t, 0)).toBe('ahora');
  expect(formatMoment(new Date(2020, 0, 4, 9, 30).getTime())).toContain('ene');
});
