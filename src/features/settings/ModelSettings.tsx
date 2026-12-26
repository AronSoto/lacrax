import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { AiOrb } from '@lacrax/components/who/AiOrb';
import { EffortChoice } from '@lacrax/components/write/EffortChoice';
import { aiNames, canWork } from '@lacrax/utils/ais';
import { effortFor, effortsOf, modelsOf } from '@lacrax/utils/models';
import styles from './ModelSettings.module.css';

export function ModelSettings() {
  const app = useApp();
  const t = useT();
  const { model, effort } = app.settings;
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
    </>
  );
}
