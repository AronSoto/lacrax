import { open } from '@tauri-apps/plugin-dialog';
import { X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useApp } from '../../app/context';
import { Dialog } from '../../components/Dialog';
import { UsageMeter } from '../../components/UsageMeter';
import { api, type Settings } from '../../lib/api';
import { EFFORTS, MODELS, PERMISSION_MODES } from '../../lib/tasks';

const SECTIONS = ['General', 'Apariencia', 'Modelo', 'Permisos', 'Avisos', 'Uso del plan'] as const;

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const [section, setSection] = useState<(typeof SECTIONS)[number]>('General');
  const app = useApp();
  const a = app.settings;
  return (
    <Dialog name="Configuración" width={860} onClose={onClose}>
      <div className="settings">
        <nav aria-label="Secciones">
          <h2>Configuración</h2>
          {SECTIONS.map((s) => (
            <button
              key={s}
              className="option"
              aria-current={s === section}
              onClick={() => setSection(s)}
            >
              {s}
            </button>
          ))}
        </nav>
        <div className="section">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h3>{section}</h3>
            <button className="icon-button" aria-label="Cerrar configuración" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
          {section === 'General' && <General />}
          {section === 'Apariencia' && (
            <>
              <fieldset>
                <legend className="visually-hidden">Tema</legend>
                <div className="themes">
                  {(
                    [
                      ['system', 'Igual que Windows', 'dark', 'light'],
                      ['light', 'Claro', 'light', 'light'],
                      ['dark', 'Oscuro', 'dark', 'dark'],
                    ] as const
                  ).map(([id, name, x, y]) => (
                    <label key={id}>
                      <span className="theme-preview" aria-hidden>
                        <span className={x}>
                          <i />
                          <i />
                        </span>
                        <span className={y}>
                          <i />
                          <i />
                        </span>
                      </span>
                      <span className="row">
                        <input
                          type="radio"
                          name="theme"
                          checked={a.theme === id}
                          onChange={() => app.updateSettings({ theme: id })}
                        />
                        {name}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <SettingRow name="Densidad de las listas" note="Compacta muestra más tareas a la vez">
                <SettingSelect
                  setting="density"
                  options={[
                    ['comfortable', 'Cómoda'],
                    ['compact', 'Compacta'],
                  ]}
                />
              </SettingRow>
            </>
          )}
          {section === 'Modelo' && (
            <>
              <fieldset style={{ padding: '6px 0 10px', borderBottom: '1px solid var(--border)' }}>
                <legend style={{ padding: '12px 0 2px' }}>Modelo para tareas nuevas</legend>
                {MODELS.map((x) => (
                  <label key={x.id} className="row" style={{ gap: 12, padding: '7px 0' }}>
                    <input
                      type="radio"
                      name="model"
                      checked={a.model === x.id}
                      onChange={() => app.updateSettings({ model: x.id })}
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
                name="Esfuerzo"
                note="Más esfuerzo mejora el resultado y consume más plan"
              >
                <SettingSelect setting="effort" options={EFFORTS} />
              </SettingRow>
              <SettingRow
                name="Agentes a la vez"
                note="Las tareas que pasen de este número esperan su turno"
              >
                <select
                  className="field"
                  value={a.max_running}
                  onChange={(e) => app.updateSettings({ max_running: Number(e.target.value) })}
                >
                  {[1, 2, 3, 4, 6, 8].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </SettingRow>
            </>
          )}
          {section === 'Permisos' && (
            <>
              <SettingRow name="Tareas nuevas" note="Se puede cambiar en cada tarea">
                <SettingSelect setting="permissions" options={PERMISSION_MODES} />
              </SettingRow>
              <SettingRow name="Si no respondes" note="Al cumplirse el plazo, el permiso se niega">
                <select
                  className="field"
                  value={a.permission_hours}
                  onChange={(e) => app.updateSettings({ permission_hours: Number(e.target.value) })}
                >
                  {[1, 8, 24, 72].map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? '1 hora' : `${n} horas`}
                    </option>
                  ))}
                </select>
              </SettingRow>
              <h4 style={{ marginTop: 16, fontWeight: 500 }}>Comandos permitidos siempre</h4>
              <p className="muted">
                {app.allowed.length
                  ? 'Solo se permite el comando exacto, en ese proyecto.'
                  : 'Ninguno. Se agregan con el botón “Permitir siempre” de cada solicitud.'}
              </p>
              {app.allowed.map((p) => (
                <div
                  key={p.project + p.command}
                  className="setting-row"
                  style={{ minHeight: 44, padding: '6px 0' }}
                >
                  <span className="grow code selectable" style={{ overflowWrap: 'anywhere' }}>
                    {p.command}
                  </span>
                  <span className="muted">{app.project(p.project)?.name}</span>
                  <button
                    className="button"
                    aria-label={`Quitar ${p.command}`}
                    onClick={() => void app.run(() => api.revokeCommand(p).then(app.reload))}
                  >
                    Quitar
                  </button>
                </div>
              ))}
            </>
          )}
          {section === 'Avisos' && (
            <>
              <p className="muted" style={{ padding: '10px 0 4px' }}>
                Avisos de Windows cuando Lacrax no está en primer plano.
              </p>
              {(
                [
                  ['notify_decision', 'Un agente pide permiso o hace una pregunta'],
                  ['notify_done', 'Una tarea termina'],
                  ['notify_error', 'Una tarea se detiene'],
                ] as const
              ).map(([k, text]) => (
                <label key={k} className="setting-row" style={{ minHeight: 44 }}>
                  <span className="grow">{text}</span>
                  <input
                    type="checkbox"
                    checked={a[k]}
                    onChange={(e) => app.updateSettings({ [k]: e.target.checked })}
                  />
                </label>
              ))}
            </>
          )}
          {section === 'Uso del plan' &&
            (app.usage ? (
              <div style={{ display: 'grid', gap: 22, paddingTop: 16 }}>
                <UsageMeter
                  detail
                  name="Ventana de 5 horas"
                  fraction={app.usage.five_hour}
                  resetsAt={app.usage.five_hour_resets_at}
                />
                <UsageMeter
                  detail
                  name="Semana"
                  fraction={app.usage.weekly}
                  resetsAt={app.usage.weekly_resets_at}
                />
                <p className="muted">
                  Es el último dato que dio Claude, al responder en una tarea de Lacrax. Lo que uses
                  en otras ventanas se verá con la próxima respuesta.
                </p>
              </div>
            ) : (
              <p className="muted" style={{ paddingTop: 12 }}>
                Aparecerá cuando Claude responda en tu primera tarea.
              </p>
            ))}
        </div>
      </div>
    </Dialog>
  );
}

function General() {
  const app = useApp();
  const chooseFile = async () => {
    const path = await open({
      title: 'Elige claude.exe',
      filters: [{ name: 'Claude Code', extensions: ['exe', 'cmd'] }],
    });
    if (path) await applyClaude(path);
  };
  const applyClaude = async (claude: string) => {
    if (await app.run(() => api.saveSettings({ ...app.settings, claude }))) {
      await app.reload();
      app.reloadClaude();
    }
  };
  return (
    <>
      <SettingRow
        name="Claude Code"
        note={
          app.claude
            ? app.claude.error || `Versión ${app.claude.version}, en ${app.claude.path}`
            : 'Buscando…'
        }
      >
        {app.settings.claude && (
          <button className="button" onClick={() => void applyClaude('')}>
            Buscar solo
          </button>
        )}
        <button className="button" onClick={() => void chooseFile()}>
          Cambiar ubicación
        </button>
      </SettingRow>
      <SettingRow name="Editor externo" note="Se usa al abrir la copia de una tarea">
        <SettingSelect
          setting="editor"
          options={[
            ['code', 'VS Code'],
            ['cursor', 'Cursor'],
          ]}
        />
      </SettingRow>
      <SettingRow
        name="Al cerrar la ventana"
        note="Los agentes siguen trabajando. Lacrax se pone al día cuando la vuelves a abrir, pero mientras está cerrada no avisa."
      />
      <SettingRow
        name="Avisar cuando haya una versión nueva"
        note={`Tienes la ${app.version}. Se lo pregunta a GitHub al abrir, sin enviarle tus datos.`}
      >
        <input
          type="checkbox"
          aria-label="Avisar cuando haya una versión nueva"
          checked={app.settings.check_updates}
          onChange={(e) => app.updateSettings({ check_updates: e.target.checked })}
        />
      </SettingRow>
    </>
  );
}

function SettingRow({
  name,
  note,
  children,
}: {
  name: string;
  note: string;
  children?: ReactNode;
}) {
  return (
    <div className="setting-row">
      <span className="grow">
        <b>{name}</b>
        <span className="muted selectable" style={{ overflowWrap: 'anywhere' }}>
          {note}
        </span>
      </span>
      {children}
    </div>
  );
}

function SettingSelect({
  setting,
  options,
}: {
  setting: 'density' | 'effort' | 'permissions' | 'editor';
  options: readonly (readonly [string, string])[];
}) {
  const app = useApp();
  const name = {
    density: 'Densidad de las listas',
    effort: 'Esfuerzo',
    permissions: 'Permisos de tareas nuevas',
    editor: 'Editor externo',
  }[setting];
  return (
    <select
      className="field"
      aria-label={name}
      value={app.settings[setting]}
      onChange={(e) => app.updateSettings({ [setting]: e.target.value } as Partial<Settings>)}
    >
      {options.map(([v, n]) => (
        <option key={v} value={v}>
          {n}
        </option>
      ))}
    </select>
  );
}
