import { useState } from 'react';

let lastDecision = 0;

const holdClicks = () => {
  lastDecision = Date.now();
};

// The next decision lands in the same spot: a double click must not approve it.
const tooSoon = () => {
  if (Date.now() - lastDecision < 700) return true;
  holdClicks();
  return false;
};

type Run = (action: () => Promise<unknown>, notice?: string) => Promise<boolean>;

// Settles what waits for the person, once. With another `turn`, it can be settled again.
export function useSettled(turn: string, run: Run) {
  const [busy, setBusy] = useState('');
  const [settled, setSettled] = useState('');
  const settle = async (action: () => Promise<unknown>, notice: string, onDone: () => void) => {
    if (busy === turn || tooSoon()) return;
    setBusy(turn);
    if (await run(action, notice)) {
      // The next one comes now, however long this took: from here it cannot be a click for it.
      holdClicks();
      setSettled(turn);
      onDone();
    } else setBusy('');
  };
  return { busy: busy === turn, settled: settled === turn, settle };
}
