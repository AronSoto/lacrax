import { verbaly } from 'verbaly/app';
import { expect, test } from 'vitest';
import type { Message, Verb } from '@lacrax/lib/api';
import { applyLanguage } from '@lacrax/lib/i18n';
import { message } from '@lacrax/test/backend';
import { blocksOf, hasColumns, lastLine, marksOf, summaryOf, turnsOf } from './turns';

const { t } = verbaly;
const you = (text: string) => message({ kind: 'user', text });
const says = (text: string) => message({ text });
const did = (verb: Verb, text: string, change: Partial<Message> = {}) =>
  message({ kind: 'action', verb, text, ...change });
const summary = (...work: Message[]) =>
  summaryOf(t, turnsOf(work, 'running')[0]!.work)
    .map(({ text }) => text)
    .join('');

test('a turn goes from what was asked to what the agent says at the end', () => {
  const said = [
    you('Fix it'),
    says('Let me look'),
    did('read', 'a.ts'),
    says('Fixed'),
    you('And?'),
    says('Yes'),
  ];
  const turns = turnsOf(said, 'review');
  expect(turns.map(({ asked }) => asked?.text)).toEqual(['Fix it', 'And?']);
  expect(turns.map(({ answer }) => answer?.text)).toEqual(['Fixed', 'Yes']);
  expect(turns.map(({ work }) => work.map(({ text }) => text))).toEqual([
    ['Let me look', 'a.ts'],
    [],
  ]);
});

test('while it works, or if it stopped, the last thing it said is not its answer', () => {
  const said = [you('Fix it'), says('One'), you('And?'), says('Half wa')];
  const answers = (status: Parameters<typeof turnsOf>[1]) =>
    turnsOf(said, status).map(({ answer }) => answer?.text);
  for (const status of ['queued', 'running', 'permission', 'stopped', 'limit'] as const)
    expect(answers(status)).toEqual(['One', undefined]);
  for (const status of ['review', 'question', 'done', 'cancelled'] as const)
    expect(answers(status)).toEqual(['One', 'Half wa']);
});

test('only what it looks at goes together: a change, a command or a failure stands alone', () => {
  const [turn] = turnsOf(
    [
      did('read', 'a.ts'),
      did('search', 'cart'),
      did('edit', 'a.ts'),
      did('edit', 'b.ts'),
      did('read', 'secret', { denied: 'person', error: true }),
      did('read', 'gone.ts', { error: true }),
      did('read', 'c.ts'),
      did('use', 'browser click'),
    ],
    'running',
  );
  const blocks = blocksOf(turn!.work).map((block) => block.map(({ text }) => text));
  expect(blocks[0]).toEqual(['a.ts', 'cart']);
  expect(blocks.slice(1).every((block) => block.length === 1)).toBe(true);
  expect(blocks).toHaveLength(7);
});

test('the summary names the files it changed and the commands it ran', async () => {
  const work = [
    did('read', 'src/a.ts'),
    did('read', 'src/b.ts'),
    did('write', 'src/new.ts'),
    did('edit', 'src/new.ts'),
    did('edit', 'src/cart.ts'),
    did('delete', 'src/old.ts'),
    did('run', 'npm test'),
    did('run', 'npm test'),
  ];
  expect(summary(...work)).toBe(
    'Wrote new.ts, edited cart.ts, deleted old.ts, ran npm test, and read 2 files',
  );
  await applyLanguage('es');
  expect(summary(...work)).toBe(
    'Escribió new.ts, editó cart.ts, borró old.ts, ejecutó npm test y leyó 2 archivos',
  );
});

test('with many, it names the first ones and counts the rest', () => {
  const files = ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts'].map((name) => did('edit', name));
  expect(summary(...files)).toBe('Edited a.ts, b.ts, c.ts, and 2 more');
  expect(summary(did('read', 'src/a.ts'))).toBe('Read a.ts');
  expect(summary(did('search', 'cart'), did('search', 'price'))).toBe('Searched 2 times');
});

test('what has not ended is not told as done, not even in the summary', () => {
  const live = did('run', 'npm test', { live: true });
  expect(summary(did('edit', 'a.ts'), live)).toBe('Edited a.ts');
  expect(summary(live)).toBe('Runs npm test');
  expect(summary(did('run', 'rm all', { denied: 'person', error: true }))).toBe('Asked rm all');
});

test('a change that failed did not happen, and a command that failed did run', () => {
  const failed = { error: true, result: 'String to replace not found' };
  expect(summary(did('edit', 'a.ts', failed), did('run', 'npm test', failed))).toBe('Ran npm test');
  expect(summary(did('edit', 'a.ts', failed), did('edit', 'a.ts'))).toBe('Edited a.ts');
});

test('a plan has no name to say', () => {
  expect(summary(did('read', 'a.ts'), did('propose', ''))).toBe('Proposed a plan and read a.ts');
});

test('a command that failed and then passed is no longer news', () => {
  const marks = (...work: Message[]) => marksOf(t, turnsOf(work, 'running')[0]!.work);
  const failed = did('run', 'npm test', { error: true });
  expect(marks(failed)).toEqual([{ text: '1 command failed', isBad: true }]);
  expect(marks(failed, did('run', 'npm test'))).toEqual([]);
  expect(marks(did('run', 'rm all', { denied: 'person', error: true }))).toEqual([
    { text: 'You denied 1', isBad: false },
  ]);
  expect(marks(did('run', 'npm test', { unfinished: true }))).toEqual([
    { text: 'It did not finish', isBad: false },
  ]);
});

test('the last line of a command is told only if the whole output is here', () => {
  const line = (result: string) => lastLine(did('run', 'npm test', { result }));
  expect(line('Files  3\n   Tests   87 passed (87)\n\n')).toBe('Tests 87 passed (87)');
  expect(line('')).toBe('');
  // Rust keeps the first 4000 characters: the last line of those is one from the middle
  expect(line(`${'x\n'.repeat(2000)}…`)).toBe('');
});

test('a table that was pasted is told from a text', () => {
  expect(hasColumns('File      | Lines\ncart.ts   |    12')).toBe(true);
  expect(hasColumns('One thing.  Another one, with two spaces after a period.')).toBe(false);
});
