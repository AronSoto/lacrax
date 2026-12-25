import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { AiOrb } from '@lacrax/components/AiOrb';
import { EffortChoice } from '@lacrax/components/EffortChoice';
import { Select } from '@lacrax/components/ui/Select';
import { aiNames, canWork, effortFor, effortsOf, modelsOf } from '@lacrax/utils/ais';
import { SettingRow } from './SettingRow';
import styles from './ModelSettings.module.css';

const AT_ONCE = [1, 2, 3, 4, 6, 8].map((n) => [n, n] as const);

export function ModelSettings() {
  const app = useApp();
  const t = useT();
  const { model, effort, max_running } = app.settings;
  const own = app.ais.find((ai) => ai.id === app.settings.ai) ?? app.ais[0]!;
  const offered = app.ais.filter((ai) => ai === own || canWork(ai));
  return (
    <>
      <fieldset className={styles.models}>
        <legend>{t`Model for new tasks`}</legend>
        {offered.map((ai) => (
          <div key={ai.id} role="group" aria-label={aiNames[ai.id]}>
            {offered.length > 1 && (
              <div className={styles.ai} aria-hidden>
                <AiOrb ai={ai.id} />
                {aiNames[ai.id]}
              </div>
            )}
            {modelsOf(t, ai).map((x) => (
              <label key={x.id}>
                <input
                  type="radio"
                  name="model"
                  checked={ai === own && model === x.id}
                  onChange={() => {
                    const kept = effortFor(t, ai, x.id, effort);
                    app.updateSettings({ ai: ai.id, model: x.id, effort: kept });
                  }}
                />
                <span>
                  <b>{x.name}</b>
                  <br />
                  <span className="muted">{x.note}</span>
                </span>
              </label>
            ))}
          </div>
        ))}
      </fieldset>
      {effortsOf(t, own, model).length > 0 && (
        <div className={styles.effort}>
          <EffortChoice
            ai={own}
            model={model}
            effort={effort}
            forEveryTask
            onChange={(next) => app.updateSettings({ effort: next })}
          />
        </div>
      )}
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
