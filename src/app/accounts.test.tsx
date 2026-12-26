import { act, screen, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';
import { claude, limits, state, task } from '@lacrax/test/backend';
import { moveClock } from '@lacrax/test/clock';
import { open, sidebar } from '@lacrax/test/window';

moveClock();

test('the foot of the sidebar says what is used of Claude, and opens its page', async () => {
  const { person, rust } = await open({
    load_state: state([task('review')], { accounts: [claude({}, limits)] }),
  });
  expect(rust.asked('refresh_account')).toHaveLength(1);
  // The window that ends first, and not the week.
  const row = screen.getByRole('button', { name: /Claude.*62% used/ });
  await person.click(row);
  expect(screen.getByRole('heading', { level: 1, name: 'Your AIs' })).toBeTruthy();
  expect(screen.getByText('ana@example.com')).toBeTruthy();
  expect(screen.getByRole('meter', { name: 'Week' }).getAttribute('aria-valuenow')).toBe('20');
  await person.click(screen.getByRole('button', { name: 'Check now' }));
  expect(rust.asked('refresh_account')).toHaveLength(2);
  // Whatever opens a task leaves this page.
  await rust.tell('open-task', 'review');
  expect(screen.getByRole('heading', { level: 1, name: 'A task in review' })).toBeTruthy();
});

test('without a session, Claude Code opens its own sign-in, and coming back checks it', async () => {
  const signedOut = claude({ signed_in: false, email: '', plan: '' });
  const { person, rust } = await open({
    load_state: state([task('review')], { accounts: [signedOut] }),
  });
  await person.click(screen.getByRole('button', { name: /Claude.*Sign in/ }));
  await person.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(rust.asked('sign_in')).toHaveLength(1);
  const before = rust.asked('refresh_account').length;
  dispatchEvent(new Event('focus'));
  await waitFor(() => expect(rust.asked('refresh_account')).toHaveLength(before + 1));
});

test('until it is known how each model did, nobody says that it did nothing', async () => {
  let answer: (value: unknown) => void = () => {};
  const model_records = () => new Promise((done) => (answer = done));
  const { person } = await open({ model_records }, false);
  await person.click(sidebar().getByRole('button', { name: /^Claude/ }));
  expect(screen.getByRole('table').textContent).not.toContain('None yet');
  await act(async () => answer([]));
  expect(screen.getByRole('table').textContent).toContain('None yet');
});

test('each model says how it did with what the person approved', async () => {
  const model_records = [
    { model: 'claude-opus-5-5', tasks: 2, first_try: 1 },
    { model: 'claude-opus-5-5-20261001', tasks: 3, first_try: 3 },
  ];
  const { person } = await open({ load_state: state([], { accounts: [claude()] }), model_records });
  await person.click(screen.getByRole('button', { name: /^Claude/ }));
  expect((await screen.findByRole('row', { name: /Opus 5\.5/ })).textContent).toMatch(/54 of 5$/);
  expect(screen.getByRole('row', { name: /Haiku 4\.5/ }).textContent).toContain('None yet');
});
