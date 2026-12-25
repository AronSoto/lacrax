import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { Face } from '@lacrax/components/Face';
import { Option } from '@lacrax/components/ui/Option';
import { useLeft } from '@lacrax/hooks/useLeft';
import { useNow } from '@lacrax/hooks/useNow';
import type { Prompt } from '@lacrax/lib/api';
import { type AiInfo, aiNames, canWork, choiceFor, tightest } from '@lacrax/utils/ais';
import styles from './AiChoice.module.css';

// Who does a new task. With only one there is nothing to choose.
export function AiChoice({ prompt, onChange }: { prompt: Prompt; onChange: (p: Prompt) => void }) {
  const app = useApp();
  const t = useT();
  const ready = app.ais.filter(canWork);
  if (ready.length < 2) return null;
  return (
    <div className={styles.choice} role="group" aria-label={t`Who does it`}>
      <span aria-hidden>{t`Who does it`}</span>
      <div className={styles.all}>
        {ready.map((ai) => (
          <One
            key={ai.id}
            ai={ai}
            chosen={ai.id === prompt.ai}
            onChoose={() =>
              ai.id !== prompt.ai && onChange({ ...prompt, ...choiceFor(t, ai, app.settings) })
            }
          />
        ))}
      </div>
    </div>
  );
}

function One({ ai, chosen, onChoose }: { ai: AiInfo; chosen: boolean; onChoose: () => void }) {
  const { words, tone } = useLeft(tightest(ai.limits, useNow(60000)));
  return (
    <Option className={styles.one} aria-pressed={chosen} onClick={onChoose}>
      <Face ai={ai.id} />
      <span>
        <b>{aiNames[ai.id]}</b>
        <small className={tone}>{words}</small>
      </span>
    </Option>
  );
}
