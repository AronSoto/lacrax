import { useT } from '@verbaly/react';
import { RotateCw, Sparkle, TextAlignStart, X } from 'lucide-react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { INVITATION } from '@lacrax/utils/agents';
import { classes } from '@lacrax/utils/classes';
import { face } from './example';
import styles from './AgentInvite.module.css';

// In the place of the agents while there is none. Put away, it does not come back.
export function AgentInvite({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const t = useT();
  return (
    <div className={classes(styles.invite, 'unfolded-only arrives')}>
      <IconButton
        className={styles.close}
        name={t`Remove this invitation`}
        onClick={() => {
          app.updateSettings({ seen: [...app.settings.seen, INVITATION] });
          onClose();
        }}
      >
        <X size={14} />
      </IconButton>
      <div className={styles.example} aria-hidden>
        <img src={face} alt="" />
        {[TextAlignStart, Sparkle, RotateCw].map((Icon, i) => (
          <i key={i}>
            <Icon size={14} />
          </i>
        ))}
      </div>
      <b>{t`Create your first agent`}</b>
      <p className="muted">{t`Your AI, working your way.`}</p>
      <Button onClick={() => app.openDialog('new-agent')}>{t`See how`}</Button>
    </div>
  );
}
