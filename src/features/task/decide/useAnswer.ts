import { useT } from '@verbaly/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useApp } from '@lacrax/state/context';
import { useDraft } from '@lacrax/hooks/useDraft';
import { useSettled } from '@lacrax/hooks/useSettled';
import { api, type Prompt, type Task } from '@lacrax/lib/api';
import { emptyPrompt, hasChanges, joinPrompts } from '@lacrax/utils/tasks';

// Long enough to see that the box now says something else to whoever was writing in it.
const HOLD = 700;

export type Answer = ReturnType<typeof useAnswer>;

// All the person can say to a task: what is written in its box, and what is decided in its chat.
export function useAnswer(task: Task) {
  const app = useApp();
  const t = useT();
  const { id, status, branch } = task;
  const request = task.decision?.id ?? '';
  const turn = `${task.since} ${request}`;
  // One box whatever happens: nobody loses what they were writing.
  const [prompt, write, clear] = useDraft<Prompt>(id, {
    ...emptyPrompt(task),
    agent: task.agent,
  });
  const { busy, settled, settle } = useSettled(turn, app.run);
  const [isSending, setSending] = useState(false);
  // Only after deciding is the next one offered: whoever only reads is not told to leave.
  const [hasDecided, setDecided] = useState(false);
  const written = prompt.text.trim();
  const isWorking = status === 'running' || status === 'queued';
  const goOn = t`Go on from where you left off.`;

  // Sending takes a moment, and meanwhile the person goes on writing: that is not in it.
  const latest = useRef(prompt);
  useLayoutEffect(() => {
    latest.current = prompt;
  });
  // It asked for something while the person was writing: what they send is not for that yet.
  const last = useRef({ turn, at: 0 });
  useEffect(() => {
    if (last.current.turn === turn) return;
    // With an empty box, all that is sent was written knowing what it means now.
    last.current = { turn, at: latest.current.text.trim() ? Date.now() : 0 };
  }, [turn]);

  const textLeft = () => {
    const { text } = latest.current;
    return text.startsWith(prompt.text) ? text.slice(prompt.text.length).trimStart() : text;
  };
  const sent = () => {
    const { images, attached } = latest.current;
    const left = {
      ...latest.current,
      text: textLeft(),
      images: images.filter((x) => !prompt.images.includes(x)),
      attached: attached.filter((x) => !prompt.attached.includes(x)),
    };
    if (left.text || left.images.length || left.attached.length) write(left);
    else clear(left);
  };
  const decide = (action: () => Promise<unknown>, notice = '', onDone = () => {}) =>
    void settle(action, notice, () => {
      onDone();
      setDecided(true);
    });
  const allow = (always = false) =>
    decide(async () => {
      await api.answer(id, request, true, '', always);
      if (always) await app.reload();
    });
  const deny = () => decide(() => api.answer(id, request, false));
  const resume = () => decide(() => api.resume(id, prompt, goOn), t`Task resumed.`, sent);
  const wait = (notice: string) => decide(() => api.waitForLimit(id, prompt, goOn), notice, sent);

  const send = () => {
    if (!written || isSending) return;
    if (Date.now() - last.current.at < HOLD && !isWorking) return;
    if (isWorking) {
      setSending(true);
      void app
        .run(() => api.send(id, prompt, true))
        .then((ok) => {
          setSending(false);
          if (ok) sent();
        });
    } else if (status === 'permission')
      // A denial only takes words: what was attached waits for the next message.
      decide(
        () => api.answer(id, request, false, written),
        '',
        () => write({ ...latest.current, text: textLeft() }),
      );
    else if (status === 'stopped' || status === 'limit') resume();
    else decide(() => api.send(id, prompt), '', sent);
  };

  return {
    prompt,
    write,
    written,
    busy: busy || isSending,
    settled,
    hasDecided,
    isWorking,
    send,
    allow,
    deny,
    resume,
    wait,
    reply: (text: string) =>
      decide(() => api.send(id, { ...emptyPrompt(task), agent: task.agent, text })),
    // What was written stays: it is what picks the task up again.
    close: (isDone: boolean) =>
      decide(
        () => api.close(id, isDone),
        isDone || !hasChanges(task)
          ? ''
          : t`Task cancelled. Its changes are in the branch ${branch}.`,
      ),
    stop: () => void app.run(() => api.stop(id), t`Task stopped.`),
    takeBack: (said: string) =>
      void app.run(async () => {
        const back = await api.takeBack(id, said);
        const now = latest.current;
        if (back) write(joinPrompts({ ...now, ...back }, now));
      }),
  };
}
