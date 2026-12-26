import { useT } from '@verbaly/react';
import { LoaderCircle } from 'lucide-react';
import { useEffect } from 'react';
import { useApp } from '@lacrax/state/context';
import { Button } from '@lacrax/components/ui/Button';
import { Bone } from '@lacrax/components/ui/Skeleton';
import { useLoad } from '@lacrax/hooks/useLoad';
import { api } from '@lacrax/lib/api';
import { type AiInfo, aiNames, canWork, isHere } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { GITHUB_CLI, GITHUB_SIGN_IN } from '@lacrax/utils/links';
import { explain } from '@lacrax/utils/problems';
import { SettingRow } from './SettingRow';
import styles from './ConnectionSettings.module.css';

export function ConnectionSettings() {
  const app = useApp();
  const t = useT();
  const { info, error, running, refresh } = app.github;
  const repos = useLoad('repos', api.projectRepos, 'every');
  useEffect(() => void refresh(), [refresh]);
  const signIn = async () => {
    await api.signInGithub();
    await api.openLink(GITHUB_SIGN_IN);
  };
  const { state, login = '' } = info ?? {};
  const isReady = state === 'ready';
  const notes = {
    ready: t`Connected as ${login}, with GitHub CLI.`,
    signed_out: t`GitHub CLI is installed, without a session. Signing in opens the page of GitHub and gives you a code to paste there, already copied. Lacrax does not see your password.`,
    missing: t`GitHub CLI is missing: it is the official program of GitHub.`,
  };
  const note = state ? notes[state] : error ? explain(t, error) : t`Asking GitHub…`;
  return (
    <>
      <SettingRow name="GitHub" note={note}>
        {state === 'signed_out' && (
          <Button variant="primary" onClick={() => void app.run(signIn)}>
            {t`Sign in`}
          </Button>
        )}
        {state === 'missing' && (
          <Button variant="primary" onClick={() => void app.run(() => api.openLink(GITHUB_CLI))}>
            {t`How to install it`}
          </Button>
        )}
        <Button disabled={running} onClick={() => void refresh()}>
          {running && <LoaderCircle size={14} className="spin brief" aria-hidden />}
          {running ? t`Checking…` : t`Check now`}
        </Button>
      </SettingRow>
      <p className={classes(styles.tip, 'muted')}>
        {t`It is only needed to create a PR. Keeping a task in its branch and merging it work without GitHub.`}
      </p>
      {app.projects.length > 0 && <h4 className={styles.projects}>{t`Projects`}</h4>}
      {app.projects.map(({ id, name }) => {
        const repo = repos.data?.find((x) => x.project === id)?.repo;
        // One that was just added is not in what was seen before
        const where = repo ?? <Bone width={140} />;
        return (
          <SettingRow
            key={id}
            name={name}
            note={repos.error ? explain(t, repos.error) : where || t`It is not on GitHub.`}
          >
            {repo && state && (
              <span className={isReady ? 'muted' : 'amber'}>
                {isReady ? t`Ready for a PR` : t`Connect GitHub first`}
              </span>
            )}
          </SettingRow>
        );
      })}
      <h4 className={styles.projects}>{t`Your AIs`}</h4>
      {app.ais.map((ai) => (
        <AiConnection key={ai.id} ai={ai} />
      ))}
    </>
  );
}

function AiConnection({ ai }: { ai: AiInfo }) {
  const app = useApp();
  const t = useT();
  const name = aiNames[ai.id];
  const note = canWork(ai)
    ? ai.account?.email || t`Connected`
    : isHere(ai)
      ? t`It is installed, without a session.`
      : t`Not connected`;
  return (
    <SettingRow name={name} note={note}>
      <Button
        aria-label={t`See ${name} in Your AIs`}
        onClick={() => {
          app.showView('ais');
          app.openDialog('');
        }}
      >
        {canWork(ai) ? t`See it` : t`Connect`}
      </Button>
    </SettingRow>
  );
}
