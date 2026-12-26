import { useT } from '@verbaly/react';
import { useState } from 'react';
import { Button } from '@lacrax/components/ui/Button';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { Lines, Skeleton } from '@lacrax/components/ui/Skeleton';
import { useLoad } from '@lacrax/hooks/useLoad';
import { api } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { explain, type Problem, toProblem } from '@lacrax/utils/problems';
import styles from './DiagnosisDialog.module.css';

// It ends in a public Issue: the person reads it whole before it is copied.
export function DiagnosisDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { data: text, error } = useLoad('diagnosis', api.diagnosis);
  const [copied, setCopied] = useState(false);
  const [refused, setRefused] = useState<Problem | null>(null);
  const problem = error ?? refused;
  // Its button is not disabled until the text arrives: the dialog gives it the focus on opening.
  const copy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setRefused(null);
      setCopied(true);
    } catch (e) {
      setRefused(toProblem(e));
    }
  };
  return (
    <Dialog
      name={t`Copy a diagnosis`}
      width={600}
      onClose={onClose}
      actions={
        <>
          <Button variant="primary" aria-disabled={!text} onClick={() => void copy()}>
            <span aria-live="polite">{copied ? t`Copied` : t`Copy`}</span>
          </Button>
          <Button variant="quiet" onClick={onClose}>
            {t`Close`}
          </Button>
        </>
      }
    >
      <p className="muted">
        {t`This is all that is copied. It has no code, messages, folders or names of projects.`}
      </p>
      {text ? (
        <pre className={classes(styles.text, 'selectable')}>{text}</pre>
      ) : (
        !error && (
          <Skeleton name={t`Gathering it…`} className={styles.text}>
            <Lines of={8} />
          </Skeleton>
        )
      )}
      {problem && (
        <p className="red selectable" role="alert">
          {explain(t, problem)}
        </p>
      )}
    </Dialog>
  );
}
