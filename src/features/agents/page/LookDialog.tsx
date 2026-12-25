import { useT } from '@verbaly/react';
import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { Face } from '@lacrax/components/Face';
import { Button } from '@lacrax/components/ui/Button';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { FormField } from '@lacrax/components/ui/FormField';
import { Input } from '@lacrax/components/ui/Input';
import { Stepper } from '@lacrax/components/ui/Stepper';
import { type Agent, api } from '@lacrax/lib/api';
import { partsOf } from '@lacrax/lib/faces';
import { offeredFaces, type Part, PARTS, readFace, writeFace } from '@lacrax/utils/looks';
import styles from './LookDialog.module.css';

const LONGEST = 40;

// What it is called, what it is for and its face. The rest of it is asked for by talking.
export function LookDialog({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const app = useApp();
  const t = useT();
  // Only what the person writes: its AI may propose the rest with this open.
  const [written, write] = useState<{ name?: string; job?: string }>({});
  const { name = agent.name, job = agent.job } = written;
  const [face, setFace] = useState(agent.face);
  const [page, setPage] = useState(0);
  const [known, setKnown] = useState<Awaited<ReturnType<typeof partsOf>>>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let isHere = true;
    void partsOf(face).then((parts) => isHere && setKnown(parts));
    return () => {
      isHere = false;
    };
  }, [face]);
  const names: Record<Part, string> = { hair: t`Hair`, glasses: t`Glasses`, beard: t`Beard` };
  const step = (part: Part, by: number) => {
    if (!known) return;
    // Nobody is without hair by choice: that one starts at the first.
    const [first, last] = [part === 'hair' ? 1 : 0, known.many[part]];
    const many = last - first + 1;
    const next = first + ((known.parts[part] - first + by + many) % many);
    setFace(writeFace(readFace(face).seed, { ...known.parts, [part]: next }));
  };
  const save = async () => {
    setBusy(true);
    const isDone = await app.run(() => api.setAgentLook(agent.id, name, job, face), t`Saved.`);
    if (isDone) onClose();
    else setBusy(false);
  };
  const { name: before } = agent;
  const title = before ? t`Personalize ${before}` : t`Personalize the agent`;
  return (
    <Dialog
      name={title}
      width={580}
      close={t`Close`}
      className={styles.look}
      onClose={onClose}
      actions={
        <>
          <Button
            variant="primary"
            disabled={busy || (!!agent.name && !name.trim())}
            onClick={() => void save()}
          >
            {t`Save`}
          </Button>
          <Button variant="quiet" onClick={onClose}>
            {t`Cancel`}
          </Button>
        </>
      }
    >
      <div className={styles.who}>
        <span key={face} className={styles.now}>
          <Face ai={agent.ai} seed={face} size={92} />
        </span>
        <div className={styles.fields}>
          <FormField label={t`Name`}>
            <Input
              maxLength={LONGEST}
              value={name}
              placeholder={t`Its AI proposes one`}
              onChange={(e) => write({ ...written, name: e.target.value })}
            />
          </FormField>
          <FormField label={t`What it does`}>
            <Input
              maxLength={LONGEST}
              value={job}
              onChange={(e) => write({ ...written, job: e.target.value })}
            />
          </FormField>
        </div>
      </div>
      <div className={styles.title}>
        <h3 className="grow">{t`Face`}</h3>
        <Button variant="faint" onClick={() => setPage(page + 1)}>
          <RefreshCw size={14} aria-hidden />
          {t`Other faces`}
        </Button>
      </div>
      <div key={page} className={styles.faces} role="group" aria-label={t`Faces`}>
        {offeredFaces(agent.id, agent.face, page).map((one, i) => {
          const n = i + 1;
          return (
            <button
              key={one}
              type="button"
              className={styles.one}
              aria-label={t`Face ${n}`}
              aria-pressed={one === face}
              onClick={() => setFace(one)}
            >
              <Face ai={agent.ai} seed={one} size={52} />
            </button>
          );
        })}
      </div>
      <h3>{t`Or make it yourself`}</h3>
      <div className={styles.parts}>
        {PARTS.map((part) => {
          const [own, n, many] = [names[part], known?.parts[part] ?? 0, known?.many[part] ?? 0];
          return (
            <Stepper
              key={part}
              name={own}
              value={n ? t`${n} of ${many}` : t.id('face.none')`None`}
              before={t`${own}: the one before`}
              next={t`${own}: the next one`}
              onStep={(by) => step(part, by)}
            />
          );
        })}
      </div>
    </Dialog>
  );
}
