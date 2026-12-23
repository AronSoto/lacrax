import { useT } from '@verbaly/react';
import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '../../app/context';
import { api } from '../../lib/api';
import { useBackendEvent } from '../../lib/hooks';
import { explain, type Problem, toProblem } from '../../lib/problems';

const EVERY = 6 * 60 * 60 * 1000;

// Appears when GitHub has a newer Lacrax. Not in orange: no agent is waiting for it.
export function UpdateCard() {
  const app = useApp();
  const t = useT();
  const enabled = app.settings.check_updates;
  const [version, setVersion] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<Problem | null>(null);
  useBackendEvent<number>('update-progress', setProgress);
  useEffect(() => {
    if (!enabled) return;
    // Being offline is not something to complain about: it asks again later.
    const check = () => void api.checkUpdate().then(setVersion, () => undefined);
    check();
    const i = setInterval(check, EVERY);
    return () => clearInterval(i);
  }, [enabled]);

  if (!enabled || !version) return null;
  const busy = progress !== null;
  const done = (progress ?? 0) / 100;
  const install = async () => {
    setError(null);
    setProgress(0);
    try {
      await api.installUpdate();
    } catch (e) {
      setError(toProblem(e));
      setProgress(null);
    }
  };
  return (
    <section className="update" aria-label={t`New version`}>
      <h2>
        <Download size={16} aria-hidden />
        Lacrax {version}
      </h2>
      {error ? (
        <p className="red selectable" role="alert">
          {explain(t, error)}
        </p>
      ) : (
        <p className="muted" role="status">
          {!busy
            ? t`It closes and opens again on its own. Your agents keep working.`
            : progress < 100
              ? t`Downloading, {${done}:percent}`
              : t`Installing. It will open again on its own.`}
        </p>
      )}
      {busy ? (
        <div className="meter" aria-hidden>
          <div style={{ width: `${progress}%` }} />
        </div>
      ) : (
        <div className="row">
          <button className="button" onClick={() => void install()}>
            {error ? t`Try again` : t`Update`}
          </button>
          <button
            className="button quiet"
            onClick={() =>
              void app.run(() =>
                api.openLink(`https://github.com/AronSoto/lacrax/releases/tag/v${version}`),
              )
            }
          >
            {t`What changes`}
          </button>
        </div>
      )}
    </section>
  );
}
