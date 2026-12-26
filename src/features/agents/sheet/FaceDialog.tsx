import { useT } from '@verbaly/react';
import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Face } from '@lacrax/components/who/Face';
import { Button } from '@lacrax/components/ui/Button';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { Stepper } from '@lacrax/components/ui/Stepper';
import type { Ai } from '@lacrax/lib/api';
import { partsOf } from '@lacrax/lib/faces';
import { offeredFaces, type Part, PARTS, readFace, writeFace } from '@lacrax/utils/looks';
import styles from './FaceDialog.module.css';

// Another face for it: one of those that are offered, or made piece by piece.
export function FaceDialog({
  id,
  ai,
  face: before,
  onSave,
  onClose,
}: {
  // What the faces that are offered come from.
  id: string;
  ai: Ai;
  face: string;
  onSave: (face: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [face, setFace] = useState(before);
  const [page, setPage] = useState(0);
  const [known, setKnown] = useState<Awaited<ReturnType<typeof partsOf>>>();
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
  return (
    <Dialog
      name={t`Change its face`}
      width={580}
      close={t`Close`}
      className={styles.look}
      onClose={onClose}
      actions={
        <>
          <Button
            variant="primary"
            onClick={() => {
              if (face !== before) onSave(face);
              onClose();
            }}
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
          <Face ai={ai} seed={face} size={92} />
        </span>
      </div>
      <div className={styles.title}>
        <h3 className="grow">{t`Face`}</h3>
        <Button variant="faint" onClick={() => setPage(page + 1)}>
          <RefreshCw size={14} aria-hidden />
          {t`Other faces`}
        </Button>
      </div>
      <div key={page} className={styles.faces} role="group" aria-label={t`Faces`}>
        {offeredFaces(id, before, page).map((one, i) => {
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
              <Face ai={ai} seed={one} size={52} />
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
