import { useT } from '@verbaly/react';
import type { Agent } from '@lacrax/lib/api';
import { Face } from '@lacrax/components/who/Face';
import styles from './Usual.module.css';

// Before anything is chosen: this changes one task, and never the agent.
export function OnlyHere({ agent, inChat }: { agent: Agent; inChat?: boolean }) {
  const t = useT();
  const { name } = agent;
  return (
    <p className={styles.scope}>
      <b>{inChat ? t`Only for this chat.` : t`Only for this task.`}</b>{' '}
      {t`${name} does not change.`}
    </p>
  );
}

// Which one is of the agent: choosing it is how to go back to it.
export function Usual({ agent }: { agent: Agent }) {
  const t = useT();
  const { name } = agent;
  return (
    <span className={styles.usual}>
      <Face ai={agent.ai} seed={agent.face} size={16} />
      {t`${name}'s`}
    </span>
  );
}
