import { act, renderHook } from '@testing-library/react';
import { expect, test } from 'vitest';
import { useLoad } from './useLoad';

// Loads that answer when the test says so
function pending() {
  const waiting: { key: string; answer: (text: string) => void; fail: (e: unknown) => void }[] = [];
  const load = (key: string) =>
    new Promise<string>((answer, fail) => waiting.push({ key, answer, fail }));
  return { waiting, load };
}

function open(first: string) {
  const { waiting, load } = pending();
  const hook = renderHook(({ key }) => useLoad(key, () => load(key)), {
    initialProps: { key: first },
  });
  return { waiting, ...hook };
}

test('it gives what was loaded, or why it could not', async () => {
  const { waiting, result } = open('a');
  expect(result.current).toMatchObject({ data: undefined, error: undefined });
  await act(async () => waiting[0]!.answer('files of a'));
  expect(result.current.data).toBe('files of a');
  void act(() => void result.current.refresh());
  await act(async () => waiting[1]!.fail({ reason: 'git_missing', detail: 'x' }));
  expect(result.current).toMatchObject({ data: undefined, error: { reason: 'git_missing' } });
});

test('the late answer of another task is never shown', async () => {
  const { waiting, result, rerender } = open('a');
  rerender({ key: 'b' });
  await act(async () => waiting[0]!.answer('files of a'));
  expect(result.current.data).toBeUndefined();
  expect(waiting[1]!.key).toBe('b');
  await act(async () => waiting[1]!.answer('files of b'));
  expect(result.current.data).toBe('files of b');
});

test('many refreshes at once become a single one more', async () => {
  const { waiting, result } = open('a');
  for (let i = 0; i < 5; i++) void act(() => void result.current.refresh());
  expect(waiting).toHaveLength(1);
  await act(async () => waiting[0]!.answer('old'));
  expect(waiting).toHaveLength(2);
  await act(async () => waiting[1]!.answer('new'));
  expect(waiting).toHaveLength(2);
  expect(result.current.data).toBe('new');
});

test('a refresh is never lost, not even one asked just as the last one ends', async () => {
  for (let steps = 0; steps < 12; steps++) {
    const { waiting, result, unmount } = open('a');
    await act(async () => {
      waiting[0]!.answer('old');
      for (let i = 0; i < steps; i++) await Promise.resolve();
      void result.current.refresh();
    });
    expect(waiting, `after ${steps} steps`).toHaveLength(2);
    await act(async () => waiting[1]!.answer('new'));
    expect(result.current.data).toBe('new');
    unmount();
  }
});
