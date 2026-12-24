import { useT } from '@verbaly/react';
import { RotateCw, TriangleAlert } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { api } from '@lacrax/lib/api';
import { releasePage } from '@lacrax/utils/links';
import { explain, type Problem, toProblem } from '@lacrax/utils/problems';
import styles from './UpdateButton.module.css';

const EVERY = 6 * 60 * 60 * 1000;
// What the frame of the logo takes to be drawn: `cover-draw` in cover.css
const DRAWS_IN = 900;

type Stage = 'none' | 'bringing' | 'ready' | 'retrying' | 'restarting' | Problem;

// A newer Lacrax comes on its own, and is told once it is here. Not in orange: nobody waits for it.
export function UpdateButton() {
  const app = useApp();
  const t = useT();
  const { offerVersion } = app;
  const enabled = app.settings.check_updates;
  const [version, setVersion] = useState('');
  const [stage, setStage] = useState<Stage>('none');
  const panel = useRef<HTMLElement>(null);

  const bring = async () => {
    try {
      await api.downloadUpdate();
      setStage('ready');
    } catch (e) {
      setStage(toProblem(e));
    }
  };
  const onFound = useEffectEvent((found: string | null) => {
    if (!found) return;
    // An even newer one: what was ready no longer is.
    if (found !== version || stage !== 'ready') setStage('bringing');
    setVersion(found);
    void bring();
  });
  useEffect(() => {
    if (!enabled) return;
    // Being offline is not something to complain about: it asks again later.
    const look = () => void api.checkUpdate().then(onFound, () => undefined);
    look();
    const i = setInterval(look, EVERY);
    return () => clearInterval(i);
  }, [enabled]);

  // The menu next to the clock offers it too.
  const ready = enabled && stage === 'ready' ? version : '';
  useEffect(() => offerVersion(ready), [offerVersion, ready]);

  const retry = () => {
    setStage('retrying');
    void bring();
  };
  const restart = async () => {
    setStage('restarting');
    await new Promise((done) => setTimeout(done, DRAWS_IN));
    try {
      await api.installUpdate(app.selected?.id ?? '');
    } catch (e) {
      flushSync(() => setStage(toProblem(e)));
      // The person asked for it, and the cover took its place: this is the answer.
      panel.current?.showPopover?.();
    }
  };

  if (!enabled || !version || stage === 'none' || stage === 'bringing') return null;
  if (stage === 'restarting') return <UpdatingCover version={version} />;
  const problem = typeof stage === 'object' ? stage : null;
  return (
    <>
      <Button className={styles.button} popoverTarget="update" aria-haspopup="dialog">
        {problem ? <TriangleAlert size={14} aria-hidden /> : <RotateCw size={14} aria-hidden />}
        {t`Update`}
      </Button>
      <section
        ref={panel}
        id="update"
        popover="auto"
        role="dialog"
        className={styles.panel}
        aria-label={t`New version`}
      >
        <h2>{stage === 'ready' ? t`Lacrax ${version} is ready` : `Lacrax ${version}`}</h2>
        {problem ? (
          <p className="red selectable" role="alert">
            {explain(t, problem)}
          </p>
        ) : (
          <p className="muted" role="status">
            {stage === 'ready'
              ? t`It takes a few seconds and your agents keep working. If not now, it goes in when you close the window.`
              : t`Getting ${version} ready`}
          </p>
        )}
        <div className={styles.actions}>
          <Button
            variant="primary"
            disabled={stage === 'retrying'}
            onClick={() => (stage === 'ready' ? void restart() : retry())}
          >
            {stage === 'ready' ? t`Restart now` : t`Try again`}
          </Button>
          <Button
            variant="quiet"
            onClick={() => void app.run(() => api.openLink(releasePage(version)))}
          >
            {t`What changes`}
          </Button>
        </div>
      </section>
    </>
  );
}

// Ends exactly as the cover of the version that opens next begins: index.html
function UpdatingCover({ version }: { version: string }) {
  const app = useApp();
  const t = useT();
  const working = app.tasks.filter((x) => x.status === 'running').length;
  return (
    <div className="cover updating" role="status">
      <div className="mark">
        <svg viewBox="8 8 104 104" fill="none" aria-hidden>
          <path className="track" d="M70 22H22V98H98V50" strokeWidth={22} />
          <path d="M70 22H22V98H98V50" stroke="currentColor" strokeWidth={22} />
        </svg>
        <i />
      </div>
      <p>
        <b>{t`Updating to ${version}`}</b>
        {working > 0 && (
          <span className="muted">
            {t`{${working} | one: Your agent keeps working | other: Your # agents keep working}`}
          </span>
        )}
      </p>
    </div>
  );
}
