import { useT } from '@verbaly/react';
import { type ReactNode, useState } from 'react';
import { Button } from '@lacrax/components/ui/Button';
import { Dialog } from '@lacrax/components/ui/Dialog';

// Asks before something is lost. The button at hand keeps it.
export function ConfirmDialog({
  name,
  lose,
  isReady = true,
  onLose,
  onClose,
  children,
}: {
  name: string;
  // What the other button says.
  lose: string;
  // Until what would be lost is known, nobody can say yes to it.
  isReady?: boolean;
  // Once: whoever asks closes it when it is done.
  onLose: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      name={name}
      width={460}
      onClose={onClose}
      actions={
        <>
          <Button variant="primary" onClick={onClose}>
            {t`Keep it`}
          </Button>
          <Button
            variant="danger"
            disabled={busy || !isReady}
            onClick={() => {
              setBusy(true);
              onLose();
            }}
          >
            {lose}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}
