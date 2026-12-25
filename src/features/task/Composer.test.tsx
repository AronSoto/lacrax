import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';
import { AppContext, type AppValue } from '@lacrax/app/context';
import type { Prompt } from '@lacrax/lib/api';
import { aiInfo, emptyPrompt } from '@lacrax/test/backend';
import { toProblem } from '@lacrax/utils/problems';
import { Composer } from './Composer';

function open(only?: 'text' | 'images') {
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
      <AppContext value={{ run, ais: [aiInfo()] } as unknown as AppValue}>
        <Composer
          prompt={prompt}
          onChange={setPrompt}
          send={only ? undefined : send}
          label="Write"
          placeholder="Write"
          only={only}
        />
      </AppContext>
    );
  }
  render(<Holder />);
  const field = screen.getByRole<HTMLTextAreaElement>('textbox');
  const paste = (...files: File[]) => fireEvent.paste(field, { clipboardData: { files } });
  return { send, problems, field, paste, prompt: () => written, person: userEvent.setup() };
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
  expect(screen.queryByRole('button', { name: 'Attach an image' })).toBeNull();
});

test('a pasted image is attached, and can be taken out', async () => {
  const { paste, prompt, person } = open();
  paste(png());
  await screen.findByAltText('Attached image 1');
  expect(prompt().images).toEqual([{ mime: 'image/png', data: 'AAAA' }]);
  await person.click(screen.getByRole('button', { name: 'Remove image 1' }));
  expect(prompt().images).toEqual([]);
});

test('what Claude cannot read is refused before sending it', async () => {
  const { paste, prompt, problems } = open();
  paste(png(), new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' }));
  await waitFor(() => expect(problems).toEqual(['image_type']));
  paste(png(10 * 1024 * 1024 + 1));
  await waitFor(() => expect(problems).toEqual(['image_type', 'image_too_big']));
  expect(prompt().images).toEqual([]);
});

test('a model that does not take the chosen effort goes back to the normal one', async () => {
  const { person, prompt } = open();
  await person.selectOptions(screen.getByRole('combobox', { name: 'Effort' }), 'Maximum effort');
  expect(prompt().effort).toBe('max');
  await person.click(screen.getByRole('button', { name: 'Model: Opus 5.5' }));
  await person.click(screen.getByRole('menuitemradio', { name: /Haiku 4\.5/ }));
  expect(prompt()).toMatchObject({ model: 'haiku', effort: '' });
});
