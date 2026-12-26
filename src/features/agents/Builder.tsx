import { useT } from '@verbaly/react';
import { useState } from 'react';
import { useApp } from '@lacrax/state/context';
import { ModelMenu } from '@lacrax/components/write/ModelMenu';
import type { Ai, Prompt } from '@lacrax/lib/api';
import { canWork } from '@lacrax/utils/ais';
import { type Choice, choiceFor, firstChoice } from '@lacrax/utils/models';
import { emptyPrompt } from '@lacrax/utils/tasks';
import styles from './Builder.module.css';

// Who builds the agent. It is not who does its tasks: until it is chosen, whoever did it last.
export function useBuilder(last?: Ai) {
  const app = useApp();
  const t = useT();
  const [chosen, choose] = useState<Choice>();
  const before = app.ais.find((ai) => ai.id === last && canWork(ai));
  const choice =
    chosen ?? (before ? choiceFor(t, before, app.settings) : firstChoice(t, app.ais, app.settings));
  // What it can do does not count: it has nothing to act with.
  const asked = (prompt: Prompt): Prompt => ({ ...prompt, ...choice, permissions: 'default' });
  return { asked, choose };
}

export const nothingAsked = (choice: Choice) => emptyPrompt({ ...choice, permissions: 'default' });

export function BuiltBy({ prompt, choose }: { prompt: Prompt; choose: (choice: Choice) => void }) {
  const t = useT();
  return (
    <span className={styles.by}>
      <span className="muted">{t`Built by`}</span>
      <ModelMenu
        forAgent
        prompt={prompt}
        onChange={({ ai, model, effort }) => choose({ ai, model, effort })}
      />
    </span>
  );
}
