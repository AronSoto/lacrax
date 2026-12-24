import { useState } from 'react';
import { useApp } from '@lacrax/app/context';
import type { Task } from '@lacrax/lib/api';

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

// Settles what a task waits for, once, and opens the next one that waits.
export function useSettle(task: Task) {
  const app = useApp();
  // Of this turn: when the task comes back with another one, it can be settled again.
  const turn = `${task.since} ${task.decision?.id}`;
  const [busy, setBusy] = useState('');
  const [settled, setSettled] = useState('');
  const settle = async (action: () => Promise<unknown>, notice: string, onDone: () => void) => {
    if (busy === turn || tooSoon()) return;
    setBusy(turn);
    if (await app.run(action, notice)) {
      // The next one comes now, however long this took: from here it cannot be a click for it.
      holdClicks();
      onDone();
      setSettled(turn);
      app.goOn(task.id);
    } else setBusy('');
  };
  return { busy: busy === turn, settled: settled === turn, settle };
}
