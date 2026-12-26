import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';

const ask = (isReady?: boolean) => {
  const [onLose, onClose] = [vi.fn(), vi.fn()];
  render(
    <ConfirmDialog
      name="Delete it?"
      lose="Delete"
      isReady={isReady}
      onLose={onLose}
      onClose={onClose}
    >
      <p>There is no way back.</p>
    </ConfirmDialog>,
  );
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  return { onLose, onClose, press };
};

test('pressing it twice loses it once, and keeping it loses nothing', () => {
  const { onLose, onClose, press } = ask();
  press('Keep it');
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onLose).not.toHaveBeenCalled();
  press('Delete');
  press('Delete');
  expect(onLose).toHaveBeenCalledTimes(1);
});

test('nobody can say yes before knowing what would be lost', () => {
  const { onLose, press } = ask(false);
  press('Delete');
  expect(onLose).not.toHaveBeenCalled();
});
