import { useT } from '@verbaly/react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { type NewTask, usePossible } from '@lacrax/app/useNewTask';
import { useDraft } from '@lacrax/hooks/useDraft';
import { api } from '@lacrax/lib/api';
import { canWork } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { explain, type Problem, toProblem } from '@lacrax/utils/problems';
import { Composer } from './Composer';
import { ConnectAi } from './ConnectAi';
import { PlaceMenu } from './PlaceMenu';
import { SendButton } from './SendButton';
import styles from './StartBox.module.css';

const isWritten = ({ prompt }: NewTask) =>
  !!prompt.text.trim() || prompt.images.length + prompt.attached.length > 0;

// What is written where something new begins. Each place keeps its own.
export function useStart(place: string, empty: NewTask, keepsChoice = false) {
  // Where the place is already known, a box with nothing written follows its agent or its project.
  const [kept, write, clear] = useDraft<NewTask>(place, empty, keepsChoice ? undefined : isWritten);
  return { draft: usePossible()(kept), write, clear };
}

// The first thing of a page: whom to ask, and under the box what is said of it and what it did.
export function StartBox({
  start: { draft, write, clear },
  isPage,
  picture,
  title,
  about,
  placeholder,
  children,
}: {
  start: ReturnType<typeof useStart>;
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
  const { prompt, project } = draft;
  const place = app.project(project)?.name;
  const agent = app.agent(prompt.agent)?.name;
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<Problem | null>(null);
  const canSend = !creating && app.ais.some(canWork) && !!prompt.text.trim();
  // Whoever comes here comes to write.
  useEffect(() => box.current?.querySelector('textarea')?.focus(), []);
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
  const Title = isPage ? 'h1' : 'h2';
  return (
    <div className={styles.start}>
      <div className={classes(styles.middle, 'arrives')}>
        {picture && <div className={styles.picture}>{picture}</div>}
        <Title className={styles.title}>{title}</Title>
        {about && <p className={classes(styles.about, 'muted')}>{about}</p>}
        <ConnectAi />
        <div ref={box} className="panel">
          <Composer
            tall
            crew
            inChat={!project}
            prompt={prompt}
            onChange={(next) => write({ prompt: next, project })}
            send={() => void send()}
            label={t`Your message`}
            placeholder={placeholder}
            place={
              <PlaceMenu project={project} onChange={(next) => write({ prompt, project: next })} />
            }
            after={
              <SendButton
                name={place ? t`Create task` : t`Send`}
                disabled={!canSend}
                onClick={() => void send()}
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
      </div>
    </div>
  );
}
