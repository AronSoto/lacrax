import { useT } from '@verbaly/react';
import { RotateCw, Sparkle, TextAlignStart } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { AiOrb } from '@lacrax/components/AiOrb';
import { useMedia } from '@lacrax/hooks/useMedia';
import { kindNames } from '@lacrax/utils/agents';
import { aiNames } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { AGENT, face } from './example';
import { playScene } from './playScene';
import styles from './AgentScene.module.css';

export type Step = 'what' | 'build' | 'decide';

// The app in small, one drawing for each step: the same face and pieces, and what happens to them.
export function AgentScene({ step }: { step: Step }) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const isStill = useMedia('(prefers-reduced-motion: reduce)');
  // Before it is painted: otherwise its end would be seen first.
  useLayoutEffect(() => {
    if (!isStill) playScene(root.current!, step);
  }, [step, isStill]);

  const kinds = kindNames(t);
  const pieces = [
    [TextAlignStart, kinds.instructions, t`what it always follows`],
    [Sparkle, kinds.skill, t`what it knows how to do`],
    [RotateCw, kinds.hook, t`what happens every time`],
  ] as const;
  const said = [
    t`Friendly, no exclamation marks`,
    t`Writes product pages and emails`,
    t`At the end, checks the spelling`,
  ];
  const added = t`Signs every email`;
  const name = aiNames.claude;
  const told = {
    what: t`${AGENT}, an agent, with its instructions, its skills and its hooks`,
    build: t`You write three things, and each one becomes a piece. With the three, your AI is ${AGENT}`,
    decide: t`${name} proposes a change and waits. When you press Apply, it goes into the instructions of ${AGENT}`,
  };
  return (
    <div
      // Another one if the motion is turned off halfway: nothing of the one before is left.
      key={isStill ? 'still' : 'moves'}
      ref={root}
      className={styles.scene}
      data-step={step}
      data-still={isStill || undefined}
      role="img"
      aria-label={told[step]}
    >
      <div className={styles.who} data-part="who">
        <span className={styles.picture} data-part="picture">
          <span className={styles.orb} data-part="orb">
            <AiOrb ai="claude" size={54} />
          </span>
          <img src={face} alt="" data-part="face" />
        </span>
        <span className={classes(styles.name, styles.ai)} data-part="ai">
          <b>{name}</b>
          <small>{t`Your AI`}</small>
        </span>
        <span className={styles.name} data-part="agent">
          <b>{AGENT}</b>
          <small>{t`Texts`}</small>
        </span>
      </div>
      {pieces.map(([Icon, kind, what], i) => (
        <div key={kind} className={styles.piece} data-part={`piece${i}`}>
          <Icon size={18} aria-hidden data-part={`icon${i}`} />
          <b data-part={`kind${i}`}>{kind}</b>
          <p data-part={`text${i}`}>{step === 'what' ? what : said[i]}</p>
          {step === 'decide' && i === 0 && (
            <>
              <p className={styles.new} data-part="new">
                {added}
              </p>
              <span className={styles.applied} data-part="applied">
                {t`Applied`}
              </span>
            </>
          )}
        </div>
      ))}
      {step === 'build' && (
        <div className={styles.box} data-part="box">
          <small data-part="label">{t`What you want it for`}</small>
          {said.map((line, i) => (
            <p key={i} className={styles.line} data-part={`line${i}`}>
              {line}
            </p>
          ))}
          <span className={styles.button} data-part="press">
            {t`Build`}
          </span>
        </div>
      )}
      {step === 'decide' && (
        <>
          <div className={styles.change} data-part="change">
            <i className={classes('piece', styles.corner)} data-part="corner" />
            <b>{t`${name} proposes a change`}</b>
            <p className={styles.added} data-part="added">
              + <span data-part="line">{added}</span>
            </p>
            <span className={styles.button} data-part="press">
              {t`Apply`}
            </span>
            <span className={styles.other}>{t`Discard`}</span>
          </div>
          <p className={styles.moving} data-part="moving">
            {added}
          </p>
          <svg className={styles.pointer} viewBox="0 0 14 21" data-part="pointer">
            <path d="M1 1v16l4.3-3.8 2.9 6.3 2.8-1.3-2.9-6.1 5.7-.4z" />
          </svg>
        </>
      )}
    </div>
  );
}
