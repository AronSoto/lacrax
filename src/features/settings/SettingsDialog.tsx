import { useT } from '@verbaly/react';
import { open } from '@tauri-apps/plugin-dialog';
import { X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useApp } from '../../app/context';
import { Dialog } from '../../components/Dialog';
import { UsageMeter } from '../../components/UsageMeter';
import { api, type Settings } from '../../lib/api';
import { LANGUAGES } from '../../lib/i18n';
import { explain } from '../../lib/problems';
import { efforts, models, permissionModes } from '../../lib/tasks';

const SECTIONS = ['general', 'appearance', 'model', 'permissions', 'notices', 'usage'] as const;

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const [section, setSection] = useState<(typeof SECTIONS)[number]>('general');
  const app = useApp();
  const t = useT();
  const names = {
    general: t`General`,
    appearance: t`Appearance`,
    model: t`Model`,
    permissions: t`Permissions`,
    notices: t`Notifications`,
    usage: t`Plan usage`,
  };
  const a = app.settings;
  return (
    <Dialog name={t`Settings`} width={860} onClose={onClose}>
      <div className="settings">
        <nav aria-label={t`Sections`}>
          <h2>{t`Settings`}</h2>
          {SECTIONS.map((s) => (
            <button
              key={s}
              className="option"
              aria-current={s === section}
              onClick={() => setSection(s)}
            >
              {names[s]}
            </button>
          ))}
        </nav>
        <div className="section">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h3>{names[section]}</h3>
            <button className="icon-button" aria-label={t`Close settings`} onClick={onClose}>
              <X size={16} />
            </button>
          </div>
          {section === 'general' && <General />}
          {section === 'appearance' && (
            <>
              <fieldset>
                <legend className="visually-hidden">{t`Theme`}</legend>
                <div className="themes">
                  {(
                    [
                      ['system', t`Same as Windows`, 'dark', 'light'],
                      ['light', t`Light`, 'light', 'light'],
                      ['dark', t`Dark`, 'dark', 'dark'],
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
              <SettingRow name={t`List density`} note={t`Compact shows more tasks at once`}>
                <SettingSelect
                  setting="density"
                  options={[
                    ['comfortable', t`Comfortable`],
                    ['compact', t`Compact`],
                  ]}
                />
              </SettingRow>
            </>
          )}
          {section === 'model' && (
            <>
              <fieldset style={{ padding: '6px 0 10px', borderBottom: '1px solid var(--border)' }}>
                <legend style={{ padding: '12px 0 2px' }}>{t`Model for new tasks`}</legend>
                {models(t).map((x) => (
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
                name={t`Effort`}
                note={t`More effort improves the result and uses more of your plan`}
              >
                <SettingSelect setting="effort" options={efforts(t)} />
              </SettingRow>
              <SettingRow
                name={t`Agents at once`}
                note={t`The tasks beyond this number wait for their turn. One that waits for you does not count.`}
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
          {section === 'permissions' && (
            <>
              <SettingRow name={t`New tasks`} note={t`It can be changed in each task`}>
                <SettingSelect setting="permissions" options={permissionModes(t)} />
              </SettingRow>
              <SettingRow
                name={t`If you do not answer`}
                note={t`When the time is up, the permission is denied`}
              >
                <select
                  className="field"
                  value={a.permission_hours}
                  onChange={(e) => app.updateSettings({ permission_hours: Number(e.target.value) })}
                >
                  {[1, 8, 24, 72].map((n) => (
                    <option key={n} value={n}>
                      {t`{${n} | one: # hour | other: # hours}`}
                    </option>
                  ))}
                </select>
              </SettingRow>
              <h4
                style={{ marginTop: 16, fontWeight: 500 }}
              >{t`Commands that are always allowed`}</h4>
              <p className="muted">
                {app.allowed.length
                  ? t`Only the exact command is allowed, in that project.`
                  : t`None. They are added with the “Always allow” button of each request.`}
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
                    aria-label={t`Remove ${p.command}`}
                    onClick={() => void app.run(() => api.revokeCommand(p).then(app.reload))}
                  >
                    {t`Remove`}
                  </button>
                </div>
              ))}
            </>
          )}
          {section === 'notices' && (
            <>
              <p className="muted" style={{ padding: '10px 0 4px' }}>
                {t`Windows notifications when Lacrax is not in the foreground.`}
              </p>
              {(
                [
                  ['notify_decision', t`An agent asks for permission or has a question`],
                  ['notify_done', t`A task finishes`],
                  ['notify_error', t`A task stops`],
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
          {section === 'usage' &&
            (app.usage ? (
              <div style={{ display: 'grid', gap: 22, paddingTop: 16 }}>
                <UsageMeter
                  detail
                  name={t`5-hour window`}
                  fraction={app.usage.five_hour}
                  resetsAt={app.usage.five_hour_resets_at}
                />
                <UsageMeter
                  detail
                  name={t`Week`}
                  fraction={app.usage.weekly}
                  resetsAt={app.usage.weekly_resets_at}
                />
                <p className="muted">
                  {t`It is the last figure Claude gave, when it answered in a task of Lacrax. What you use in other windows will show with the next answer.`}
                </p>
              </div>
            ) : (
              <p className="muted" style={{ paddingTop: 12 }}>
                {t`It will show up when Claude answers in your first task.`}
              </p>
            ))}
        </div>
      </div>
    </Dialog>
  );
}

function General() {
  const app = useApp();
  const t = useT();
  const { version = '', path = '' } = app.claude ?? {};
  const chooseFile = async () => {
    const path = await open({
      title: t`Choose claude.exe`,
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
      <SettingRow name={t`Language`} note={t`The agents answer in the language you write to them`}>
        <SettingSelect
          setting="language"
          options={[['system', t`Same as Windows`], ...LANGUAGES]}
        />
      </SettingRow>
      <SettingRow
        name="Claude Code"
        note={
          !app.claude
            ? t`Looking for it…`
            : app.claude.error
              ? explain(t, app.claude.error)
              : t`Version ${version}, in ${path}`
        }
      >
        {app.settings.claude && (
          <button className="button" onClick={() => void applyClaude('')}>
            {t`Find it automatically`}
          </button>
        )}
        <button className="button" onClick={() => void chooseFile()}>
          {t`Change location`}
        </button>
      </SettingRow>
      <SettingRow name={t`External editor`} note={t`Used to open the copy of a task`}>
        <SettingSelect
          setting="editor"
          options={[
            ['code', 'VS Code'],
            ['cursor', 'Cursor'],
          ]}
        />
      </SettingRow>
      <SettingRow
        name={t`When you close the window`}
        note={t`The agents keep working. Lacrax catches up when you open it again, but it sends no notifications while it is closed.`}
      />
      <SettingRow
        name={t`Keep Lacrax up to date`}
        note={t`You have ${app.version}. It brings the new one from GitHub on its own, without sending your data, and puts it in when you restart or close Lacrax.`}
      >
        <input
          type="checkbox"
          aria-label={t`Keep Lacrax up to date`}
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
  setting: 'language' | 'density' | 'effort' | 'permissions' | 'editor';
  options: readonly (readonly [string, string])[];
}) {
  const app = useApp();
  const t = useT();
  const name = {
    language: t`Language`,
    density: t`List density`,
    effort: t`Effort`,
    permissions: t`Permissions of new tasks`,
    editor: t`External editor`,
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
