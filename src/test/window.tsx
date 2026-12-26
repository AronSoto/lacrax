import { render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { App } from '@lacrax/app/App';
import type { AppState, Settings, Task } from '@lacrax/lib/api';
import { backend, goToTasks, permission, project, settings, state, task } from './backend';

// The whole window, as a person has it in front of them: what every test of it begins with

// Lacrax begins at the start: most of what is tested here is in the first task of a project
export async function open(answers: Record<string, unknown> = {}, isInProject = true) {
  const rust = backend(answers);
  render(<App />);
  await screen.findByRole('heading', { name: /Projects|Proyectos/ });
  if (isInProject) goToTasks();
  return { rust, person: userEvent.setup() };
}

// A backend that keeps the settings, as the real one does
export async function openKeeping(
  change: Partial<AppState> = {},
  answers: Record<string, unknown> = {},
) {
  const tasks = [permission()];
  const { rust, person } = await open({ load_state: state(tasks, change), ...answers });
  rust.answer('save_settings', (args: { settings: typeof settings }) =>
    rust.answer('load_state', state(tasks, { ...change, settings: args.settings })),
  );
  const saved = () => (rust.asked('save_settings').at(-1)!.settings as Settings).folded;
  return { rust, person, saved };
}

export const projects = ['shop', 'blog'].map((id) => project({ id, name: id, path: `C:/${id}` }));
export const done = (change: Partial<Task> = {}) => task('done', { added: 3, ...change });

export const start = () => within(screen.getByRole('main', { name: 'Start' }));
export const sidebar = () => within(screen.getByRole('complementary'));
export const inMain = () => within(screen.getByRole('main'));
// Under the box of a project, all its tasks
export const list = () => within(screen.getByRole('region', { name: 'Tasks' }));
export const choose = (person: UserEvent, title: string) =>
  person.click(sidebar().getByText(title));
export const opened = () => screen.getByRole('main').querySelector('h1')!.textContent;
export const decision = () =>
  within(screen.getByRole('region', { name: /^(Pending decision|Decisión pendiente)$/ }));
export const box = () => within(screen.getByRole('main')).getByRole<HTMLTextAreaElement>('textbox');
