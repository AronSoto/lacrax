import type { ReactNode } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './Skeleton.module.css';

// The shape of what is on its way, so that nothing false is said meanwhile, and nothing jumps.
export function Skeleton({
  name,
  className,
  children,
}: {
  // What a screen reader says of it.
  name: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div role="status" aria-busy className={classes(styles.skeleton, className)}>
      <span className="visually-hidden">{name}</span>
      {children}
    </div>
  );
}

// One piece of it. As tall as a line of text, unless it says another thing.
export const Bone = ({
  width,
  height,
  round,
}: {
  width: number | string;
  height?: number;
  round?: boolean;
}) => (
  <i
    aria-hidden
    className={classes(styles.bone, round && styles.round)}
    style={{ width, height }}
  />
);

const WIDTHS = ['92%', '78%', '86%', '54%', '70%', '88%'];
export const Lines = ({ of }: { of: number }) => (
  <div className={styles.lines} aria-hidden>
    {Array.from({ length: of }, (_, i) => (
      <Bone key={i} width={WIDTHS[i % WIDTHS.length]!} />
    ))}
  </div>
);
