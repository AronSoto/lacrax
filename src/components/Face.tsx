import { useEffect, useState } from 'react';
import type { Ai } from '@lacrax/lib/api';
import { drawFace, knownFace } from '@lacrax/lib/faces';
import { classes } from '@lacrax/utils/classes';
import { AiOrb } from './AiOrb';
import styles from './Face.module.css';

// Who it is, by its shape: a square face, an agent, and a round sphere, an AI on its own.
export function Face({
  ai,
  seed,
  size = 32,
  works,
  thinks,
  waits,
}: {
  ai: Ai;
  // What the face of an agent is drawn from.
  seed?: string;
  size?: number;
  works?: boolean;
  // It is at it right now, where the person is waiting for it.
  thinks?: boolean;
  // With a piece, it waits for the person.
  waits?: boolean;
}) {
  return (
    <span
      className={classes(styles.face, thinks && seed && styles.thinks)}
      style={{ width: size, height: size }}
      aria-hidden
    >
      {seed ? (
        <Portrait key={seed} seed={seed} />
      ) : (
        <AiOrb ai={ai} state={works || thinks ? 'working' : 'rest'} size={size} />
      )}
      {waits && <i className={classes('piece', styles.corner)} />}
    </span>
  );
}

function Portrait({ seed }: { seed: string }) {
  const [known] = useState(() => knownFace(seed));
  const [face, setFace] = useState(known);
  useEffect(() => {
    let isHere = true;
    void drawFace(seed).then((drawn) => isHere && setFace(drawn));
    return () => {
      isHere = false;
    };
  }, [seed]);
  // Its place is there from the start: nothing moves when it comes.
  return face ? (
    <img className={classes(styles.portrait, !known && 'appears')} src={face} alt="" />
  ) : (
    <i className={styles.portrait} />
  );
}
