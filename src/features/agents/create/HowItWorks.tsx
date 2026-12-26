import { useT } from '@verbaly/react';
import { FileText, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { AiOrb } from '@lacrax/components/who/AiOrb';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { AGENT, face } from './example';
import styles from './HowItWorks.module.css';

// What an agent is and how one comes to be, in three drawings that move once.
export function HowItWorks({ onClose }: { onClose: () => void }) {
  const t = useT();
  const steps: [string, string, ReactNode][] = [
    [
      t`You say what you want it for`,
      t`In your own words. If you have a guide or an example, attach it.`,
      <div key="say" className={styles.box}>
        <p>{t`To write the texts of the shop,`}</p>
        <p>{t`with no exclamation marks`}</p>
        <b className={styles.press}>{t`Build`}</b>
      </div>,
    ],
    [
      t`Your AI builds it`,
      t`It gives it a face and a name, and writes how it works and what it knows how to do.`,
      <div key="build" className={styles.born}>
        <span>
          <AiOrb ai="claude" size={40} />
          <img src={face} alt="" />
        </span>
        <ul>
          <li>
            <FileText size={12} />
            {t`How it works`}
          </li>
          <li>
            <Sparkles size={12} />
            {t`What it knows how to do`}
          </li>
          <li>
            <ShieldCheck size={12} />
            {t`What it asks you`}
          </li>
        </ul>
      </div>,
    ],
    [
      t`You say yes`,
      t`Nothing is created or changed without you. And while it works, it still asks for your permission.`,
      <div key="yes" className={styles.card}>
        <i className="piece" />
        <p>
          <img src={face} alt="" />
          {t`Do we create ${AGENT}?`}
        </p>
        <b className={styles.press}>{t`Create`}</b>
        <small>{t`Discard`}</small>
      </div>,
    ],
  ];
  const name = t`How an agent works`;
  return (
    <section className={styles.guide} aria-label={name}>
      <header>
        <h2 className="grow">{t`An agent is your AI, working your way`}</h2>
        <IconButton name={t`Close the explanation`} onClick={onClose}>
          <X size={16} />
        </IconButton>
      </header>
      <ol>
        {steps.map(([title, text, scene]) => (
          <li key={title}>
            <div className={styles.scene} aria-hidden>
              {scene}
            </div>
            <b>{title}</b>
            <p className="muted">{text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
