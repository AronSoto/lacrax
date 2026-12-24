import { useT } from '@verbaly/react';
import { LoaderCircle, RotateCw } from 'lucide-react';
import { useEffect, useEffectEvent, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { api } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { releasePage } from '@lacrax/utils/links';
import { explain, type Problem, toProblem } from '@lacrax/utils/problems';
import styles from './UpdateCard.module.css';

const EVERY = 6 * 60 * 60 * 1000;
// What the frame of the logo takes to be drawn: `cover-draw` in cover.css
const DRAWS_IN = 900;

type Stage = 'none' | 'bringing' | 'ready' | 'restarting' | Problem;

// A newer Lacrax comes on its own. Not in orange: no agent is waiting for it.
export function UpdateCard() {
  const app = useApp();
  const t = useT();
  const enabled = app.settings.check_updates;
  const [version, setVersion] = useState('');
  const [stage, setStage] = useState<Stage>('none');

  const bring = async () => {
    setStage((now) => (now === 'ready' ? now : 'bringing'));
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
    if (found !== version) setStage('bringing');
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

  const restart = async () => {
    setStage('restarting');
    await new Promise((done) => setTimeout(done, DRAWS_IN));
    try {
      await api.installUpdate(app.selected?.id ?? '');
    } catch (e) {
      setStage(toProblem(e));
    }
  };

  if (!enabled || !version || stage === 'none') return null;
  if (stage === 'bringing')
    return (
      <p className={classes(styles.coming, 'muted')} role="status">
        <LoaderCircle size={14} className="spin" aria-hidden />
        <span className="label">{t`Getting ${version} ready`}</span>
      </p>
    );
  if (stage === 'restarting') return <UpdatingCover version={version} />;
  const problem = typeof stage === 'object' ? stage : null;
  return (
    <section className={styles.update} aria-label={t`New version`}>
      <h2>{problem ? `Lacrax ${version}` : t`Lacrax ${version} is ready`}</h2>
      {problem ? (
        <p className="red selectable" role="alert">
          {explain(t, problem)}
        </p>
      ) : (
        <p className="muted" role="status">
          {t`It takes a few seconds and your agents keep working. If not now, it goes in when you close Lacrax.`}
        </p>
      )}
      <div className={styles.actions}>
        <Button
          title={problem ? explain(t, problem) : t`Lacrax ${version} is ready`}
          onClick={() => void (problem ? bring() : restart())}
        >
          <RotateCw size={14} aria-hidden />
          <span className="label">{problem ? t`Try again` : t`Restart`}</span>
        </Button>
        <Button
          variant="quiet"
          className={styles.changes}
          onClick={() => void app.run(() => api.openLink(releasePage(version)))}
        >
          {t`What changes`}
        </Button>
      </div>
    </section>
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
