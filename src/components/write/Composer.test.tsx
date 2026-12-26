import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';
import { AppContext, type AppValue } from '@lacrax/state/context';
import type { Prompt } from '@lacrax/lib/api';
import { aiInfo, backend, emptyPrompt } from '@lacrax/test/backend';
import { toProblem } from '@lacrax/utils/problems';
import { Composer } from './Composer';
import { HowMenus } from './HowMenus';

const looked = {
  images: [{ mime: 'image/png', data: 'AAAA' }],
  attached: [
    { name: 'invoice.pdf', path: 'C:/own/invoice.pdf', is_folder: false },
    { name: 'brand', path: 'C:/own/brand', is_folder: true },
  ],
};

function open(only?: 'text') {
  const rust = backend({ look_at: looked });
  const send = vi.fn();
  const problems: string[] = [];
  let written: Prompt = emptyPrompt;
  // Only what it asks of the app: to run something and show why it failed
  const run: AppValue['run'] = async (action) => {
    try {
      await action();
      return true;
    } catch (e) {
      problems.push(toProblem(e).reason);
      return false;
    }
  };
  function Holder() {
    const [prompt, setPrompt] = useState(emptyPrompt);
    written = prompt;
    return (
      <AppContext value={{ run, ais: [aiInfo()], agent: () => undefined } as unknown as AppValue}>
        <Composer
          prompt={prompt}
          onChange={setPrompt}
          send={only ? undefined : send}
          label="Write"
          placeholder="Write"
          onlyText={!!only}
          tools={!only && <HowMenus prompt={prompt} onChange={setPrompt} />}
        />
      </AppContext>
    );
  }
  render(<Holder />);
  const field = screen.getByRole<HTMLTextAreaElement>('textbox');
  const paste = (...files: File[]) => fireEvent.paste(field, { clipboardData: { files } });
  return { rust, send, problems, field, paste, prompt: () => written, person: userEvent.setup() };
}
const png = (size = 3) => new File([new Uint8Array(size)], 'a.png', { type: 'image/png' });

test('Enter sends, and with Shift it is a new line', async () => {
  const { send, field, person } = open();
  await person.type(field, 'one{Shift>}{Enter}{/Shift}two');
  expect(send).not.toHaveBeenCalled();
  expect(field.value).toBe('one\ntwo');
  await person.type(field, '{Enter}');
  expect(send).toHaveBeenCalledOnce();
});

test('choosing a word in a Japanese or Chinese keyboard does not send', () => {
  const { send, field } = open();
  fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
  expect(send).not.toHaveBeenCalled();
});

test('where a key must send nothing, Enter is a new line', async () => {
  const { send, field, person } = open('text');
  await person.type(field, 'one{Enter}two');
  expect(send).not.toHaveBeenCalled();
  expect(field.value).toBe('one\ntwo');
});

test('where only text goes, an image is not taken', async () => {
  const { paste, prompt } = open('text');
  paste(png());
  await new Promise((done) => setTimeout(done, 50));
  expect(prompt().images).toEqual([]);
  expect(screen.queryByRole('button', { name: 'Attach' })).toBeNull();
});

test('a pasted image is attached, and can be taken out', async () => {
  const { paste, prompt, person } = open();
  paste(png());
  await screen.findByAltText('Attached image 1');
  expect(prompt().images).toEqual([{ mime: 'image/png', data: 'AAAA' }]);
  await person.click(screen.getByRole('button', { name: 'Remove image 1' }));
  expect(prompt().images).toEqual([]);
});

test('files and folders are chosen in Windows, told apart, and can be taken out', async () => {
  const { rust, prompt, person, field } = open();
  const paths = ['C:/own/a.png', 'C:/own/invoice.pdf', 'C:/own/brand'];
  rust.answer('plugin:dialog|open', paths);
  // What is written while they are read is not lost
  rust.answer('look_at', async () => {
    fireEvent.change(field, { target: { value: 'Meanwhile' } });
    return looked;
  });
  await person.click(screen.getByRole('menuitem', { name: /^Images and files/ }));
  const list = within(await screen.findByRole('list', { name: 'Attached' }));
  expect(rust.asked('look_at')).toEqual([{ paths }]);
  expect(list.getAllByRole('listitem').map((x) => x.textContent)).toEqual([
    'invoice.pdf',
    'brandread only',
  ]);
  expect(prompt()).toMatchObject({ text: 'Meanwhile', ...looked });
  await person.click(list.getByRole('button', { name: 'Remove invoice.pdf' }));
  expect(prompt().attached.map((x) => x.name)).toEqual(['brand']);
  rust.answer('plugin:dialog|open', null);
  await person.click(screen.getByRole('menuitem', { name: /^A folder/ }));
  expect(rust.asked('plugin:dialog|open').at(-1)).toMatchObject({ options: { directory: true } });
  expect(rust.asked('look_at')).toHaveLength(1);
});

test('what is dropped on the window is attached, only where it can be', async () => {
  const { rust, prompt, field } = open();
  await rust.tell('tauri://drag-enter', { paths: ['C:/own/brand'] });
  expect(field.placeholder).toBe('Drop it to attach it');
  await rust.tell('tauri://drag-drop', { paths: ['C:/own/brand'] });
  await waitFor(() => expect(prompt().attached).toHaveLength(2));
  expect(field.placeholder).toBe('Write');
});

test('where only text goes, what is dropped is not taken', async () => {
  const { rust, field } = open('text');
  await rust.tell('tauri://drag-enter', { paths: ['C:/own/brand'] });
  await rust.tell('tauri://drag-drop', { paths: ['C:/own/brand'] });
  expect(field.placeholder).toBe('Write');
  expect(rust.asked('look_at')).toEqual([]);
});

test('what Claude cannot read is refused before sending it', async () => {
  const { paste, prompt, problems } = open();
  paste(png(), new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' }));
  await waitFor(() => expect(problems).toEqual(['image_type']));
  paste(png(10 * 1024 * 1024 + 1));
  await waitFor(() => expect(problems).toEqual(['image_type', 'image_too_big']));
  expect(prompt().images).toEqual([]);
});

test('the effort slides, and a model that does not take the chosen one starts with its own', async () => {
  const { person, prompt } = open();
  const effort = screen.getByRole<HTMLInputElement>('slider', { name: 'Effort' });
  expect(effort.getAttribute('aria-valuetext')).toBe('High');
  fireEvent.change(effort, { target: { value: '2' } });
  expect(prompt().effort).toBe('max');
  expect(effort.getAttribute('aria-valuetext')).toBe('Max');
  // Back where its app starts, it is its app who decides.
  fireEvent.change(effort, { target: { value: '1' } });
  expect(prompt().effort).toBe('');
  fireEvent.change(effort, { target: { value: '2' } });
  await person.click(screen.getByRole('button', { name: 'Model: Opus 5.5, Max' }));
  await person.click(screen.getByRole('menuitemradio', { name: /Haiku 4\.5/ }));
  expect(prompt()).toMatchObject({ model: 'haiku', effort: '' });
  // This one has none to choose.
  expect(screen.queryByRole('slider')).toBeNull();
});
