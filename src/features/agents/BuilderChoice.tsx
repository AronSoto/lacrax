import { useT } from '@verbaly/react';
import { useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { AiOrb } from '@lacrax/components/AiOrb';
import { Select } from '@lacrax/components/ui/Select';
import type { Ai, Prompt } from '@lacrax/lib/api';
import { aiNames, canWork, choiceFor, firstChoice } from '@lacrax/utils/ais';
import { emptyPrompt } from '@lacrax/utils/tasks';
import styles from './BuilderChoice.module.css';

// Which AI builds the agent, and how to ask it. Without a choice, the one of the last time.
export function useBuilder(last?: Ai | null) {
  const app = useApp();
  const t = useT();
  const [chosen, choose] = useState<Ai>();
  const ready = app.ais.filter(canWork);
  const own = ready.find((x) => x.id === (chosen ?? last)) ?? ready[0];
  const choice =
    own && (chosen ?? last)
      ? choiceFor(t, own, app.settings)
      : firstChoice(t, app.ais, app.settings);
  const ask = (text: string): Prompt => ({
    ...emptyPrompt({ ...choice, permissions: 'default' }),
    text,
  });
  return { ai: choice.ai, all: ready.map((x) => x.id), choose, ask };
}

export function BuilderChoice({ ai, all, choose }: Omit<ReturnType<typeof useBuilder>, 'ask'>) {
  const t = useT();
  return (
    <span className={styles.choice}>
      <AiOrb ai={ai} />
      {all.length > 1 ? (
        <Select
          variant="quiet"
          aria-label={t`Which AI builds it`}
          options={all.map((id) => [id, aiNames[id]])}
          value={ai}
          onChange={(e) => choose(e.target.value as Ai)}
        />
      ) : (
        aiNames[ai]
      )}
    </span>
  );
}
