import { useT } from '@verbaly/react';
import { open } from '@tauri-apps/plugin-dialog';
import { X } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { TextArea } from '@lacrax/components/ui/TextArea';
import { useDraft } from '@lacrax/hooks/useDraft';
import { api } from '@lacrax/lib/api';
import { EXPLAINED } from '@lacrax/utils/agents';
import { explain, type Problem, toProblem } from '@lacrax/utils/problems';
import { AgentsGuide } from './AgentsGuide';
import { BuilderChoice, useBuilder } from './BuilderChoice';
import styles from './NewAgentDialog.module.css';

// What the person wants it for, explained before the first time. The rest is up to their AI.
export function NewAgentDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const t = useT();
  const [text, write, clear] = useDraft('new agent', '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Problem | null>(null);
  const { ask, ...builder } = useBuilder();
  const { seen } = app.settings;
  const isKnown = seen.includes(EXPLAINED);
  const [explains, setExplains] = useState(!isKnown && !app.agents.length);
  const know = () => isKnown || app.updateSettings({ seen: [...seen, EXPLAINED] });
  const examples = [
    [t`Support`, t`Answers the questions of customers with what our documentation says`],
    [t`Documentation`, t`Keeps the documentation up to date when the code changes`],
    [t`Tests`, t`Fixes nothing without a test that fails first, and says what it checked`],
  ] as const;
  const start = async (make: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const id = await make();
      await app.reload();
      clear();
      onClose();
      app.openPlace('agent', id);
    } catch (e) {
      setError(toProblem(e));
      setBusy(false);
    }
  };
  const bring = async () => {
    const path = await open({ directory: true, title: t`Choose the folder of the plugin` });
    if (path) await start(() => api.bringAgent(path));
  };
  if (explains)
    return (
      <AgentsGuide
        onClose={() => {
          know();
          onClose();
        }}
        onDone={() => {
          know();
          setExplains(false);
        }}
      />
    );
  return (
    <Dialog name={t`Create an agent`} width={600} onClose={onClose}>
      <div className={styles.form}>
        <div className={styles.header}>
          <h2 className="grow">{t`Create an agent`}</h2>
          <Button variant="quiet" onClick={() => setExplains(true)}>
            {t`See how it works`}
          </Button>
          <IconButton name={t`Close`} onClick={onClose}>
            <X size={16} />
          </IconButton>
        </div>
        <p className="muted">
          {t`Say what you want it for. Your AI prepares its instructions, its skills and its hooks, and then you adjust it by talking.`}
        </p>
        <TextArea
          className={styles.text}
          aria-label={t`What you want it for`}
          placeholder={t`Writes the texts of the shop in our own voice`}
          value={text}
          onChange={(e) => write(e.target.value)}
        />
        <div className={styles.examples}>
          {examples.map(([name, what]) => (
            <Button key={name} onClick={() => write(what)}>
              {name}
            </Button>
          ))}
          <Button variant="quiet" disabled={busy} onClick={() => void bring()}>
            {t`Bring a plugin…`}
          </Button>
        </div>
        {error && (
          <p className="red selectable" role="alert">
            {explain(t, error)}
          </p>
        )}
        <div className={styles.end}>
          <span className="muted">{t`Built by`}</span>
          <BuilderChoice {...builder} />
          <span className="grow" />
          <Button
            variant="primary"
            disabled={busy || !text.trim()}
            onClick={() => void start(() => api.buildAgent(ask(text)))}
          >
            {t`Build the agent`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
