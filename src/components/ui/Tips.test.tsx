import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { IconButton } from './IconButton';
import { Tips } from './Tips';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const said = () => document.querySelector('[role=tooltip]')!.textContent;

test('a control says what it is when the mouse stays on it, and is quiet once pressed', () => {
  render(
    <>
      <IconButton name="Close">x</IconButton>
      <IconButton name="Fold" tip="Fold (Ctrl B)">
        x
      </IconButton>
      <Tips />
    </>,
  );
  const [close, fold] = screen.getAllByRole('button');
  fireEvent.pointerOver(close!);
  wait(200);
  expect(said()).toBe('');
  wait(400);
  expect(said()).toBe('Close');
  // To the next one: the first is gone at once.
  fireEvent.pointerOver(fold!);
  expect(said()).toBe('');
  wait(600);
  expect(said()).toBe('Fold (Ctrl B)');
  fireEvent.pointerDown(fold!);
  expect(said()).toBe('');
  // What it adds to the name is also for who does not see it.
  expect(close!.getAttribute('aria-description')).toBeNull();
  expect(fold!.getAttribute('aria-description')).toBe('Fold (Ctrl B)');
});
