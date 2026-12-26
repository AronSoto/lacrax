import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { AgentText } from '@lacrax/components/talk/AgentText';
import { Button } from '@lacrax/components/ui/Button';
import { api } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { releasePage } from '@lacrax/utils/links';
import styles from './NewsCard.module.css';

// The first time a version opens it says what it brings, and never again.
export function NewsCard() {
  const app = useApp();
  const t = useT();
  if (!app.news) return null;
  const { version, notes } = app.news;
  return (
    <section className={classes(styles.news, 'appears')} aria-label={t`What is new`}>
      <div className="row">
        <h2 className="grow">{t`You now have Lacrax ${version}`}</h2>
        <Button
          variant="quiet"
          onClick={() => void app.run(() => api.openLink(releasePage(version)))}
        >
          {t`See it all`}
        </Button>
        <Button onClick={() => void app.run(() => api.dismissNews()).then(app.reload)}>
          {t`Got it`}
        </Button>
      </div>
      {notes && <AgentText className={styles.notes}>{notes}</AgentText>}
    </section>
  );
}
