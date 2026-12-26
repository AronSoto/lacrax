import { useT } from '@verbaly/react';
import { RotateCw, TriangleAlert } from 'lucide-react';
import { useRef } from 'react';
import { useApp } from '@lacrax/state/context';
import { Button } from '@lacrax/components/ui/Button';
import { Popover } from '@lacrax/components/ui/Popover';
import { api } from '@lacrax/lib/api';
import { releasePage } from '@lacrax/utils/links';
import { explain } from '@lacrax/utils/problems';
import { useUpdate } from './useUpdate';
import styles from './UpdateButton.module.css';

// A newer Lacrax comes on its own, and is told once it is here. Not in orange: nobody waits for it.
export function UpdateButton() {
  const app = useApp();
  const t = useT();
  const panel = useRef<HTMLDivElement>(null);
  // The person asked for it, and the cover took its place: opening it again is the answer.
  const { version, stage, retry, restart } = useUpdate(() => panel.current?.showPopover?.());
  if (stage === 'none') return null;
  if (stage === 'restarting') return <UpdatingCover version={version} />;
  const problem = typeof stage === 'object' ? stage : null;
  return (
    <Popover
      ref={panel}
      name={t`New version`}
      side="end"
      className={styles.panel}
      button={(opens) => (
        <Button className={styles.button} {...opens}>
          {problem ? <TriangleAlert size={14} aria-hidden /> : <RotateCw size={14} aria-hidden />}
          {t`Update`}
        </Button>
      )}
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
          onClick={stage === 'ready' ? restart : retry}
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
    </Popover>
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
