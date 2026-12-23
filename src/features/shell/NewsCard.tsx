import { useT } from '@verbaly/react';
import { useApp } from '../../app/context';
import { AgentText } from '../../components/AgentText';
import { api } from '../../lib/api';

export const releasePage = (version: string) =>
  `https://github.com/AronSoto/lacrax/releases/tag/v${version}`;

// The first time a version opens it says what it brings, and never again.
export function NewsCard() {
  const app = useApp();
  const t = useT();
  if (!app.news) return null;
  const { version, notes } = app.news;
  return (
    <section className="news" aria-label={t`What is new`}>
      <div className="row">
        <h2 className="grow">{t`You now have Lacrax ${version}`}</h2>
        <button
          className="button quiet"
          onClick={() => void app.run(() => api.openLink(releasePage(version)))}
        >
          {t`See it all`}
        </button>
        <button
          className="button"
          onClick={() => void app.run(() => api.dismissNews()).then(app.reload)}
        >
          {t`Got it`}
        </button>
      </div>
      {notes && <AgentText>{notes}</AgentText>}
    </section>
  );
}
