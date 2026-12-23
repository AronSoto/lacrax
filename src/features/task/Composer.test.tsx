import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';
import { AppContext, type AppValue } from '../../app/context';
import type { Prompt } from '../../lib/api';
import { toProblem } from '../../lib/problems';
import { emptyPrompt } from '../../test/backend';
import { Composer } from './Composer';

function open(options: { stop?: () => void } = {}) {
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
    const { stop } = options;
    return (
      <AppContext value={{ run } as AppValue}>
        <Composer
          prompt={prompt}
          onChange={setPrompt}
          send={send}
          submitLabel="Send"
          placeholder="Write"
          blocked={stop && { text: 'Wait', button: 'Stop', action: stop }}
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

test('with nothing written there is nothing to send', async () => {
  const { field, person } = open();
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Send' });
  await person.type(field, '   ');
  expect(button.disabled).toBe(true);
  await person.type(field, 'x');
  expect(button.disabled).toBe(false);
});

test('while the agent works, Enter keeps what is written and the button stops it', async () => {
  const stop = vi.fn();
  const { send, field, person } = open({ stop });
  await person.type(field, 'later{Enter}');
  expect(send).not.toHaveBeenCalled();
  expect(field.value).toBe('later');
  await person.click(screen.getByRole('button', { name: 'Stop' }));
  expect(stop).toHaveBeenCalledOnce();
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
