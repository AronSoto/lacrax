import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '../../app/context';
import { api } from '../../lib/api';
import { useBackendEvent } from '../../lib/hooks';

const EVERY = 6 * 60 * 60 * 1000;

// Appears when GitHub has a newer Lacrax. Not in orange: no agent is waiting for it.
export function UpdateCard() {
  const app = useApp();
  const enabled = app.settings.check_updates;
  const [version, setVersion] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  useBackendEvent<number>('update-progress', setProgress);
  useEffect(() => {
    if (!enabled) return;
    // Being offline is not something to complain about: it asks again later.
    const check = () => void api.checkUpdate().then(setVersion, () => undefined);
    check();
    const i = setInterval(check, EVERY);
    return () => clearInterval(i);
  }, [enabled]);

  if (!enabled || !version) return null;
  const busy = progress !== null;
  const install = async () => {
    setError('');
    setProgress(0);
    try {
      await api.installUpdate();
    } catch (e) {
      setError(String(e));
      setProgress(null);
    }
  };
  return (
    <section className="update" aria-label="Versión nueva">
      <h2>
        <Download size={16} aria-hidden />
        Lacrax {version}
      </h2>
      {error ? (
        <p className="red selectable" role="alert">
          {error}
        </p>
      ) : (
        <p className="muted" role="status">
          {!busy
            ? 'Se cierra y se abre sola. Tus agentes siguen trabajando.'
            : progress < 100
              ? `Descargando, ${progress} %`
              : 'Instalando. Se abrirá sola.'}
        </p>
      )}
      {busy ? (
        <div className="meter" aria-hidden>
          <div style={{ width: `${progress}%` }} />
        </div>
      ) : (
        <div className="row">
          <button className="button" onClick={() => void install()}>
            {error ? 'Reintentar' : 'Actualizar'}
          </button>
          <button
            className="button quiet"
            onClick={() =>
              void app.run(() =>
                api.openLink(`https://github.com/AronSoto/lacrax/releases/tag/v${version}`),
              )
            }
          >
            Qué cambia
          </button>
        </div>
      )}
    </section>
  );
}
