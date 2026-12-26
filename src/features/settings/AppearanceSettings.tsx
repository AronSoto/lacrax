import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { Select } from '@lacrax/components/ui/Select';
import { SettingRow } from './SettingRow';
import styles from './AppearanceSettings.module.css';

export function AppearanceSettings() {
  const app = useApp();
  const t = useT();
  const themes = [
    ['system', t`Same as Windows`, styles.dark, styles.light],
    ['light', t`Light`, styles.light, styles.light],
    ['dark', t`Dark`, styles.dark, styles.dark],
  ] as const;
  return (
    <>
      <fieldset>
        <legend className="visually-hidden">{t`Theme`}</legend>
        <div className={styles.themes}>
          {themes.map(([id, name, ...halves]) => (
            <label key={id}>
              <span className={styles.preview} aria-hidden>
                {halves.map((look, i) => (
                  <span key={i} className={look}>
                    <i />
                    <i />
                  </span>
                ))}
              </span>
              <span className={styles.name}>
                <input
                  type="radio"
                  name="theme"
                  checked={app.settings.theme === id}
                  onChange={() => app.updateSettings({ theme: id })}
                />
                {name}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <SettingRow name={t`List density`} note={t`Compact shows more tasks at once`}>
        <Select
          aria-label={t`List density`}
          options={[
            ['comfortable', t`Comfortable`],
            ['compact', t`Compact`],
          ]}
          value={app.settings.density}
          onChange={(e) => app.updateSettings({ density: e.target.value })}
        />
      </SettingRow>
    </>
  );
}
