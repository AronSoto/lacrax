import { beforeEach, vi } from 'vitest';

let now = Date.now();

// Clicks wait 700 ms after a decision: this one moves on its own, and never back between tests
export const moveClock = () =>
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
  });

// From here on it only goes as far as it is told
export function stopClock() {
  const clock = vi.spyOn(Date, 'now').mockReturnValue((now += 1000));
  return { pass: (ms: number) => void clock.mockReturnValue((now += ms)) };
}
