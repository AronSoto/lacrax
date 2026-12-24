import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { Select } from '@lacrax/components/ui/Select';
import { effortFor, effortsOf, modelsOf } from '@lacrax/utils/ais';
import { SettingRow } from './SettingRow';
import styles from './ModelSettings.module.css';

const AT_ONCE = [1, 2, 3, 4, 6, 8].map((n) => [n, n] as const);

export function ModelSettings() {
  const app = useApp();
  const t = useT();
  const { model, effort, max_running } = app.settings;
  return (
    <>
      <fieldset className={styles.models}>
        <legend>{t`Model for new tasks`}</legend>
        {modelsOf(t, app.account).map((x) => (
          <label key={x.id}>
            <input
              type="radio"
              name="model"
              checked={model === x.id}
              onChange={() =>
                app.updateSettings({ model: x.id, effort: effortFor(t, app.account, x.id, effort) })
              }
            />
            <span>
              <b>{x.name}</b>
              <br />
              <span className="muted">{x.note}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <SettingRow
        name={t`Effort`}
        note={t`More effort improves the result and uses more of your plan`}
      >
        <Select
          aria-label={t`Effort`}
          options={effortsOf(t, app.account, model)}
          value={effort}
          onChange={(e) => app.updateSettings({ effort: e.target.value })}
        />
      </SettingRow>
      <SettingRow
        name={t`Agents at once`}
        note={t`The tasks beyond this number wait for their turn. One that waits for you does not count.`}
      >
        <Select
          options={AT_ONCE}
          value={max_running}
          onChange={(e) => app.updateSettings({ max_running: Number(e.target.value) })}
        />
      </SettingRow>
    </>
  );
}
