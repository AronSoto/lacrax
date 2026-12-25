import { useT } from '@verbaly/react';
import { X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@lacrax/components/ui/Button';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { AgentScene, type Step } from './AgentScene';
import styles from './AgentsGuide.module.css';

// What an agent is, how it is built and who decides. It ends where the first one is written.
export function AgentsGuide({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const t = useT();
  const [at, go] = useState(0);
  const steps: { id: Step; title: string; text: string }[] = [
    {
      id: 'what',
      title: t`An agent is your AI, working your way`,
      text: t`You give it instructions that it always follows, skills for what it knows how to do and hooks for what happens every time.`,
    },
    {
      id: 'build',
      title: t`You build it by talking`,
      text: t`Say what you want it for, in your own words. Your AI writes the files, and to change it you tell it too.`,
    },
    {
      id: 'decide',
      title: t`Nothing is applied without your yes`,
      text: t`You see every change before it is saved. And while it works, it still asks for your permission.`,
    },
  ];
  const { id, title, text } = steps[at]!;
  const total = steps.length;
  const isLast = at === total - 1;
  return (
    <Dialog bare name={t`How agents work`} width={560} onClose={onClose}>
      <div className={styles.show}>
        <AgentScene key={id} step={id} />
        <IconButton className={styles.close} name={t`Close`} onClick={onClose}>
          <X size={16} />
        </IconButton>
      </div>
      <div className={styles.told} aria-live="polite">
        <h2>{title}</h2>
        <p className="muted">{text}</p>
      </div>
      <div className={styles.end}>
        <div className={styles.steps} role="group" aria-label={t`Steps`}>
          {steps.map((step, i) => {
            const number = i + 1;
            return (
              <button
                key={step.id}
                type="button"
                aria-label={t`Step ${number} of ${total}`}
                aria-current={i === at ? 'step' : undefined}
                onClick={() => go(i)}
              />
            );
          })}
        </div>
        <span className="grow" />
        {!isLast && (
          <Button variant="quiet" onClick={onDone}>
            {t`Skip`}
          </Button>
        )}
        {at > 0 && <Button onClick={() => go(at - 1)}>{t`Back`}</Button>}
        <Button variant="primary" onClick={isLast ? onDone : () => go(at + 1)}>
          {isLast ? t`Create my agent` : t`Next`}
        </Button>
      </div>
    </Dialog>
  );
}
