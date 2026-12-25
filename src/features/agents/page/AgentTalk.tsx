import { useT } from '@verbaly/react';
import { Fragment } from 'react';
import { AgentText } from '@lacrax/components/AgentText';
import { AiOrb } from '@lacrax/components/AiOrb';
import { Asked } from '@lacrax/components/Asked';
import type { AgentPage } from '@lacrax/lib/api';
import { aiNames } from '@lacrax/utils/ais';
import styles from './AgentTalk.module.css';

// What the person has asked of it since the first day, and what the AI that builds it said.
export function AgentTalk({ talk }: Pick<AgentPage, 'talk'>) {
  const t = useT();
  return (
    <div className={styles.scroll} tabIndex={0} role="group" aria-label={t`What you asked of it`}>
      <div className={styles.thread}>
        {!talk.length && <p className="muted">{t`You have not asked anything of it yet.`}</p>}
        {talk.map(({ asked, answer, by }, i) => (
          <Fragment key={i}>
            <Asked text={asked} />
            {answer && (
              <div className={styles.said}>
                <AiOrb ai={by} size={22} />
                <div>
                  <h2 className="visually-hidden">{aiNames[by]}</h2>
                  <AgentText>{answer}</AgentText>
                </div>
              </div>
            )}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
