import { verbaly } from 'verbaly/app';
import { expect, test } from 'vitest';
import type { Decision, Status } from '@lacrax/lib/api';
import { noticeWords } from './notices';

const { t } = verbaly;
const words = (status: Status, decision: Decision, title = 'Fix the cart') =>
  noticeWords(t, { task: 'a', title, project: 'shop', ai: 'claude', status, decision });

test('a notice says in one sentence what the task needs', () => {
  const asks = (d: Decision) => words('permission', d).body;
  expect(words('permission', { kind: 'plan' }).title).toBe('Fix the cart');
  expect(asks({ kind: 'command', code: 'npm test' })).toBe('Asks for permission to run npm test');
  expect(asks({ kind: 'edit', detail: 'src/cart/store.ts' })).toMatch(/to edit store\.ts$/);
  expect(asks({ kind: 'write', detail: 'notes.md' })).toMatch(/to create notes\.md$/);
  expect(asks({ kind: 'delete', detail: 'src/old.ts' })).toMatch(/to delete old\.ts$/);
  expect(asks({ kind: 'changes', detail: 'a.ts, b.ts' })).toMatch(/several files$/);
  expect(asks({ kind: 'read', code: 'C:/other/a.txt' })).toMatch(/to read a\.txt$/);
  expect(asks({ kind: 'web_page', code: 'https://verbaly.dev/docs?a=1' })).toMatch(
    /open verbaly\.dev$/,
  );
  expect(words('question', { question: 'Blue or green?' }).body).toBe('Asks: Blue or green?');
  expect(words('stopped', { reason: 'process_closed' }).body).toMatch(/^Stopped\. .*halfway/);
  const limit = { kind: 'session', scope: '', used: 100, resets_at: 0, days: 0 };
  expect(words('limit', { limit }).body).toMatch(/^Claude reached its 5-hour limit\. /);
});

test('a command that nobody could read at a glance is not shown', () => {
  const asks = (code: string) => words('permission', { kind: 'command', code }).body;
  const long = 'Get-ChildItem -Name notes -ErrorAction SilentlyContinue; if ($?) { "it is there" }';
  expect(asks(long)).toBe('Asks for permission to run a command');
  expect(asks('cat <<E\nhello\nE')).toBe('Asks for permission to run a command');
  expect(words('permission', { kind: 'web_page', code: 'not an address' }).body).toMatch(
    /web page$/,
  );
});

test('a finished task tells what the agent said, without its marks', () => {
  const summary =
    '## Done\n\nI added the `status` column, **with** [its migration](db/14.sql).\n\nMore.';
  expect(words('review', { summary }).body).toBe(
    'Finished. I added the status column, with its migration.',
  );
  expect(words('review', { summary: '```\ncode\n```' }).body).toBe(
    'Finished and waits for your review',
  );
  expect(words('review', {}).body).toBe('Finished and waits for your review');
});

test('a long text is cut between two words', () => {
  const { title, body } = words('question', { question: 'word '.repeat(90) }, 'word '.repeat(30));
  for (const [text, longest] of [
    [title, 70],
    [body, 160],
  ] as const) {
    expect(text.length).toBeLessThanOrEqual(longest);
    expect(text).toMatch(/word…$/);
  }
  expect(words('question', { question: 'a'.repeat(900) }).body.length).toBe(160);
});
