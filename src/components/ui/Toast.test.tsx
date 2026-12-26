import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { Toast } from './Toast';

afterEach(() => vi.unstubAllGlobals());

test('what was said leaves the way it came, and nobody hears it twice', async () => {
  let arrived = () => {};
  const finished = new Promise<void>((done) => (arrived = done));
  // What a browser has, and the tests do not
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const el = HTMLElement.prototype as { showPopover?: unknown; animate?: unknown };
  const before = { showPopover: el.showPopover, animate: el.animate };
  Object.assign(el, { showPopover: () => {}, animate: () => ({ finished }) });
  try {
    const { rerender } = render(<Toast>Saved.</Toast>);
    expect(screen.getByRole('status').textContent).toBe('Saved.');
    await act(async () => rerender(<Toast>{''}</Toast>));
    const leaving = screen.getByText('Saved.');
    expect([leaving.inert, leaving.getAttribute('aria-hidden')]).toEqual([true, 'true']);
    await act(async () => arrived());
    expect(screen.queryByText('Saved.')).toBeNull();
  } finally {
    Object.assign(el, before);
  }
});
