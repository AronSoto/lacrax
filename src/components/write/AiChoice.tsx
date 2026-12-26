import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { AiOrb } from '@lacrax/components/who/AiOrb';
import { useLeftOut } from '@lacrax/hooks/useLeftOut';
import type { Prompt } from '@lacrax/lib/api';
import { aiNames, aiOf, offeredAis } from '@lacrax/utils/ais';
import { choiceFor } from '@lacrax/utils/models';
import styles from './AiChoice.module.css';

// Which AI an agent works with, and what each one leaves out of it: that is known before choosing.
export function AiChoice({
  prompt,
  onChange,
}: {
  prompt: Prompt;
  onChange: (prompt: Prompt) => void;
}) {
  const { ais, settings } = useApp();
  const t = useT();
  const own = aiOf(ais, prompt.ai);
  const offered = offeredAis(ais, own);
  const leavesOut = useLeftOut(prompt.agent);
  return (
    <>
      {offered.length > 1 && (
        <div className={styles.ais} role="group" aria-label={t`Which AI`}>
          {offered.map((ai) => (
            <button
              key={ai.id}
              aria-pressed={ai === own}
              onClick={() => ai !== own && onChange({ ...prompt, ...choiceFor(t, ai, settings) })}
            >
              <AiOrb ai={ai.id} size={14} />
              {aiNames[ai.id]}
            </button>
          ))}
        </div>
      )}
      {offered.map((ai) => {
        const [name, without] = [aiNames[ai.id], leavesOut(ai.id)?.short];
        return without && <p key={ai.id} className={styles.note}>{`${name}: ${without}`}</p>;
      })}
    </>
  );
}
