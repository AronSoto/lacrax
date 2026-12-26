import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { classes } from '@lacrax/utils/classes';
import styles from './NoticeSettings.module.css';

export function NoticeSettings() {
  const app = useApp();
  const t = useT();
  const notices = [
    ['notify_decision', t`An agent asks for permission or has a question`],
    ['notify_done', t`A task finishes`],
    ['notify_error', t`A task stops`],
  ] as const;
  return (
    <>
      <p className={classes(styles.about, 'muted')}>
        {t`Windows notifications when Lacrax is not in the foreground.`}
      </p>
      {notices.map(([setting, text]) => (
        <label key={setting} className={styles.notice}>
          <span className="grow">{text}</span>
          <input
            type="checkbox"
            role="switch"
            checked={app.settings[setting]}
            onChange={(e) => app.updateSettings({ [setting]: e.target.checked })}
          />
        </label>
      ))}
    </>
  );
}
