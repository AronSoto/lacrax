import { useT } from '@verbaly/react';
import { open } from '@tauri-apps/plugin-dialog';
import { CircleQuestionMark, PanelRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '@lacrax/state/context';
import { Composer } from '@lacrax/components/write/Composer';
import { ConnectAi } from '@lacrax/components/page/ConnectAi';
import { Face } from '@lacrax/components/who/Face';
import { Aside } from '@lacrax/components/page/Aside';
import { SheetHeader } from '@lacrax/components/page/SheetHeader';
import { StartPage } from '@lacrax/components/page/StartPage';
import { Button } from '@lacrax/components/ui/Button';
import { BuiltBy, nothingAsked, useBuilder } from '@lacrax/features/agents/Builder';
import { Works } from '@lacrax/features/agents/sheet/AgentOptions';
import { AgentSheet } from '@lacrax/features/agents/sheet/AgentSheet';
import { useDraft } from '@lacrax/hooks/useDraft';
import { useMedia } from '@lacrax/hooks/useMedia';
import { api, type NewAgent as Own, type Prompt } from '@lacrax/lib/api';
import { EXPLAINED, ROOMY } from '@lacrax/utils/agents';
import { canWork } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { firstChoice } from '@lacrax/utils/models';
import { explain, type Problem, toProblem } from '@lacrax/utils/problems';
import { HowItWorks } from './HowItWorks';
import styles from './NewAgent.module.css';

// What the person wants it for, and how it works if they already know. The rest is up to its AI.
export function NewAgent() {
  const app = useApp();
  const t = useT();
  const choice = firstChoice(t, app.ais, app.settings);
  const [empty] = useState(() => ({
    prompt: nothingAsked(choice),
    own: { name: '', job: '', face: String(crypto.randomUUID()) },
    // Until it is chosen, as new tasks begin: its account may still be on its way.
    works: undefined as Pick<Own, 'ai' | 'model' | 'effort' | 'permissions'> | undefined,
  }));
  const [{ prompt: kept, own, works }, write, clear] = useDraft('new agent', empty);
  const draft = { prompt: kept, own, works };
  const builder = useBuilder();
  const prompt = builder.asked(kept);
  const how: Prompt = { ...nothingAsked(choice), ...works };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Problem | null>(null);
  const [isOpen, setOpen] = useState(useMedia(ROOMY));
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const { seen } = app.settings;
  const isKnown = seen.includes(EXPLAINED);
  const [explains, setExplains] = useState(!isKnown && !app.agents.length);
  const toBox = () => box.current?.querySelector('textarea')?.focus();
  // Whoever comes here comes to write.
  useEffect(toBox, []);
  const examples = [
    [t`Support`, t`Answers the questions of customers with what our documentation says`],
    [t`Documentation`, t`Keeps the documentation up to date when the code changes`],
    [t`Tests`, t`Fixes nothing without a test that fails first, and says what it checked`],
  ] as const;
  const canBuild = !busy && !!kept.text.trim() && app.ais.some(canWork);
  const start = async (make: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const id = await make();
      await app.reload();
      clear();
      app.openPlace('agent', id);
    } catch (e) {
      setError(toProblem(e));
      setBusy(false);
    }
  };
  const build = () => {
    if (!canBuild) return;
    const { ai, model, effort, permissions } = how;
    void start(() => api.buildAgent(prompt, { ...own, ai, model, effort, permissions }));
  };
  const bring = async () => {
    const path = await open({ directory: true, title: t`Choose the folder of the plugin` });
    if (path) await start(() => api.bringAgent(path));
  };
  const title = t`Create an agent`;
  return (
    <main className={classes(styles.agent, 'arrives')} aria-label={title}>
      <SheetHeader
        picture={<Face ai={how.ai} seed={own.face} />}
        name={title}
        about={t`You say what you want it for, and your AI builds it`}
      >
        <Button variant="quiet" onClick={() => setExplains(true)}>
          <CircleQuestionMark size={16} aria-hidden />
          {t`How agents work`}
        </Button>
        <Button variant="quiet" disabled={busy} onClick={() => void bring()}>
          {t`Bring a plugin…`}
        </Button>
        <Button ref={button} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
          <PanelRight size={16} aria-hidden />
          {t`How it is`}
        </Button>
      </SheetHeader>
      <div className={styles.sheet}>
        <StartPage
          title={t`Which agent do you need?`}
          picture={
            explains && (
              <HowItWorks
                onClose={() => {
                  if (!isKnown) app.updateSettings({ seen: [...seen, EXPLAINED] });
                  setExplains(false);
                  toBox();
                }}
              />
            )
          }
        >
          <ConnectAi />
          <div ref={box} className="panel">
            <Composer
              tall
              only="files"
              folder={t`Only its README, its instructions and the names of its files`}
              prompt={prompt}
              onChange={(next) => write({ ...draft, prompt: next })}
              send={build}
              label={t`What you want it for`}
              placeholder={t`To answer the questions of customers with what our documentation says`}
              place={<BuiltBy prompt={prompt} choose={builder.choose} />}
              after={
                <Button variant="primary" disabled={!canBuild} onClick={build}>
                  {t`Build the agent`}
                </Button>
              }
            />
          </div>
          {error && (
            <p className={classes(styles.note, 'red selectable')} role="alert">
              {explain(t, error)}
            </p>
          )}
          <p className={classes(styles.note, 'muted')}>
            {t`Attach what helps it: a guide, a screenshot, an example. Nothing is created until you say yes.`}
          </p>
          <div className={styles.examples}>
            {examples.map(([name, what]) => (
              <Button
                key={name}
                onClick={() => {
                  write({ ...draft, prompt: { ...kept, text: what } });
                  toBox();
                }}
              >
                {name}
              </Button>
            ))}
          </div>
        </StartPage>
        {isOpen && (
          <Aside
            title={t`How it is`}
            onClose={() => {
              setOpen(false);
              button.current?.focus();
            }}
          >
            <AgentSheet
              id={own.face}
              ai={how.ai}
              look={own}
              works={
                <Works
                  prompt={how}
                  onChange={({ ai, model, effort, permissions }) =>
                    write({ ...draft, works: { ai, model, effort, permissions } })
                  }
                />
              }
              onLook={(change) => write({ ...draft, own: { ...own, ...change } })}
            />
          </Aside>
        )}
      </div>
    </main>
  );
}
