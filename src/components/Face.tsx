import type { Ai } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { AiOrb } from './AiOrb';
import styles from './Face.module.css';

// Who does a task: its AI. With a piece in its corner it is the logo, and waits for the person.
export function Face({
  ai,
  size = 32,
  works,
  waits,
}: {
  ai: Ai;
  size?: number;
  works?: boolean;
  waits?: boolean;
}) {
  return (
    <span className={styles.face} style={{ width: size, height: size }} aria-hidden>
      <AiOrb ai={ai} state={works ? 'working' : 'rest'} size={Math.round(size * 0.64)} />
      {waits && <i className={classes('piece', styles.corner)} />}
    </span>
  );
}
