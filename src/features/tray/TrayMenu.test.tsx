import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import type { TrayWords } from '@lacrax/lib/api';
import { backend } from '@lacrax/test/backend';
import { TrayMenu } from './TrayMenu';

vi.mock('../../lib/orbs', () => ({ showOrb: vi.fn(() => () => {}) }));

const words = (change: Partial<TrayWords> = {}): TrayWords => ({
  tip: 'Lacrax: nothing pending',
  theme: 'dark',
  language: 'en',
  waiting: '',
  open: 'Open Lacrax',
  new_task: 'New task',
  plans: [
    { ai: 'claude', name: 'Claude', used: 0.82, words: '82% used, back 14:20', tone: 'amber' },
    { ai: 'codex', name: 'Codex', used: null, words: 'Free account', tone: 'muted' },
  ],
  update: '',
  quit: 'Quit Lacrax',
  ...change,
});

async function open(change?: Partial<TrayWords>) {
  const rust = backend({ tray_words: words(change) });
  render(<TrayMenu />);
  const menu = await screen.findByRole('menu', { name: 'Lacrax' });
  const lines = () => within(menu).getAllByRole('menuitem');
  return { rust, menu, lines, person: userEvent.setup() };
}

test('its lines are the approved ones, in order, and each one asks for its own', async () => {
  const { rust, person, lines } = await open({ waiting: '7 waiting', update: 'Restart' });
  expect(lines().map((line) => line.textContent)).toEqual([
    'Open Lacrax7 waiting',
    'New task',
    'Claude82% used, back 14:20',
    'CodexFree account',
    'Restart',
    'Quit Lacrax',
  ]);
  for (const line of lines()) await person.click(line);
  expect(rust.asked('press_tray').map(({ line }) => line)).toEqual([
    'open',
    'new_task',
    'ais',
    'ais',
    'update',
    'quit',
  ]);
});

test('the page says the language of its words, for whoever hears them', async () => {
  await open({ language: 'es' });
  expect(document.documentElement.lang).toBe('es');
});

test('without a new version nor anybody waiting, those are not there', async () => {
  const { lines, menu } = await open();
  expect(lines()).toHaveLength(5);
  expect(lines()[0]!.textContent).toBe('Open Lacrax');
  // Only the plan that is known has a bar.
  const bars = menu.querySelectorAll('[role=meter]');
  expect([...bars].map((bar) => bar.getAttribute('aria-valuenow'))).toEqual(['82']);
});

test('it is handled with the keyboard, from the first line or from the last', async () => {
  const { rust, person, lines, menu } = await open();
  const focused = () => lines().indexOf(document.activeElement as HTMLElement);
  await act(async () => void dispatchEvent(new Event('focus')));
  expect(document.activeElement).toBe(menu);
  await person.keyboard('{ArrowUp}');
  expect(focused()).toBe(4);
  await person.keyboard('{ArrowDown}');
  expect(focused()).toBe(0);
  await person.keyboard('{ArrowDown}{Enter}');
  expect(rust.asked('press_tray')).toEqual([{ line: 'new_task' }]);
  // Each time it opens it starts again.
  await act(async () => void dispatchEvent(new Event('focus')));
  expect(document.activeElement).toBe(menu);
  await person.keyboard('{Escape}');
  expect(rust.asked('close_tray_menu')).toHaveLength(1);
});

test('a press around it closes it, with any button, and one on it does not', async () => {
  const { rust, person, menu } = await open();
  await person.click(menu);
  expect(rust.asked('close_tray_menu')).toEqual([]);
  await person.click(menu.parentElement!);
  expect(rust.asked('close_tray_menu')).toHaveLength(1);
  await person.pointer({ target: menu.parentElement!, keys: '[MouseRight]' });
  expect(rust.asked('close_tray_menu')).toHaveLength(2);
});

test('it says how tall it is each time its words change, with the theme of Lacrax', async () => {
  const { rust, lines } = await open();
  expect(document.documentElement.dataset.theme).toBe('dark');
  const before = rust.asked('fit_tray_menu').length;
  expect(before).toBeGreaterThan(0);
  await rust.tell('tray-words', words({ update: 'Restart', theme: 'light' }));
  await waitFor(() => expect(lines()).toHaveLength(6));
  expect(rust.asked('fit_tray_menu')).toHaveLength(before + 1);
  expect(document.documentElement.dataset.theme).toBe('light');
});
