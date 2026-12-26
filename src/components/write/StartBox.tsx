import { useT } from '@verbaly/react';
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useApp } from '@lacrax/state/context';
import { type NewTask, usePossible } from '@lacrax/state/useNewTask';
import { useDraft } from '@lacrax/hooks/useDraft';
import { api } from '@lacrax/lib/api';
import { canWork } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { explain, type Problem, toProblem } from '@lacrax/utils/problems';
import { Composer } from './Composer';
import { ConnectAi } from '@lacrax/components/page/ConnectAi';
import { HowMenus } from './HowMenus';
import { PlaceMenu } from './PlaceMenu';
import { SendButton } from './SendButton';
import { StartPage } from '@lacrax/components/page/StartPage';
import { WhoMenu } from './WhoMenu';
import styles from './StartBox.module.css';

type Start = ReturnType<typeof useStart>;

const isWritten = ({ prompt }: NewTask) =>
  !!prompt.text.trim() || prompt.images.length + prompt.attached.length > 0;

// What is written where something new begins. Each place keeps its own.
export function useStart(place: string, empty: NewTask, keepsChoice = false) {
  // Where the place is already known, a box with nothing written follows its agent or its project.
  const [kept, write, clear] = useDraft<NewTask>(place, empty, keepsChoice ? undefined : isWritten);
  return { draft: usePossible()(kept), write, clear };
}

// Creates what was written, and goes to it. If it cannot be, it stays written.
function useCreate({ draft: { prompt, project }, clear }: Start) {
  const app = useApp();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<Problem | null>(null);
  const canSend = !creating && app.ais.some(canWork) && !!prompt.text.trim();
  const send = async () => {
    if (!canSend) return;
    setCreating(true);
    setError(null);
    try {
      const { id } = await api.create(project, prompt);
      await app.reload();
      clear();
      app.openTask(id);
    } catch (e) {
      setError(toProblem(e));
      setCreating(false);
    }
  };
  return { canSend, send: () => void send(), error };
}

// The first thing of a page: whom to ask, and under the box what is said of it and what it did.
export function StartBox({
  start,
  isPage,
  picture,
  title,
  about,
  placeholder,
  children,
}: {
  start: Start;
  // It is all there is in the page, and its title is the one of the page.
  isPage?: boolean;
  picture?: ReactNode;
  title: string;
  about?: string;
  placeholder: string;
  children?: ReactNode;
}) {
  const app = useApp();
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const { prompt, project } = start.draft;
  const { canSend, send, error } = useCreate(start);
  const place = app.project(project)?.name;
  const agent = app.agent(prompt.agent)?.name;
  // Whoever comes here comes to write in it, unless it is to change a name in its header.
  const arrive = useEffectEvent(() => {
    if (!app.naming) box.current?.querySelector('textarea')?.focus();
  });
  useEffect(() => arrive(), []);
  const change = (next: Partial<NewTask>) => start.write({ prompt, project, ...next });
  const chosen = { prompt, onChange: (next: NewTask['prompt']) => change({ prompt: next }) };
  return (
    <StartPage
      isPage={isPage}
      picture={picture && <div className={styles.picture}>{picture}</div>}
      title={title}
      about={about}
    >
      <ConnectAi />
      <div ref={box} className="panel">
        <Composer
          {...chosen}
          tall
          send={send}
          label={t`Your message`}
          placeholder={placeholder}
          tools={
            <>
              <PlaceMenu project={project} onChange={(next) => change({ project: next })} />
              <WhoMenu {...chosen} />
              <HowMenus {...chosen} inChat={!project} />
            </>
          }
          after={
            <SendButton
              name={place ? t`Create task` : t`Send`}
              disabled={!canSend}
              onClick={send}
            />
          }
        />
      </div>
      {error && (
        <p className={classes(styles.note, 'red selectable')} role="alert">
          {explain(t, error)}
        </p>
      )}
      <p className={classes(styles.note, 'muted')}>
        {place
          ? t`It works on a separate copy of ${place}: your last commit and your .env files. It will not see what you have not committed.`
          : agent
            ? t`With no project, ${agent} sees no folder of yours.`
            : t`A conversation. It opens no folder of yours and reads no rules of a project.`}
      </p>
      {children}
    </StartPage>
  );
}
