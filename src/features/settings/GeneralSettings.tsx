import { useT } from '@verbaly/react';
import { open } from '@tauri-apps/plugin-dialog';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { Select } from '@lacrax/components/ui/Select';
import { api } from '@lacrax/lib/api';
import { LANGUAGES } from '@lacrax/lib/i18n';
import { explain } from '@lacrax/utils/problems';
import { SettingRow } from './SettingRow';

export function GeneralSettings() {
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
        <Select
          aria-label={t`Language`}
          options={[['system', t`Same as Windows`], ...LANGUAGES]}
          value={app.settings.language}
          onChange={(e) => app.updateSettings({ language: e.target.value })}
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
          <Button onClick={() => void applyClaude('')}>{t`Find it automatically`}</Button>
        )}
        <Button onClick={() => void chooseFile()}>{t`Change location`}</Button>
      </SettingRow>
      <SettingRow name={t`External editor`} note={t`Used to open the copy of a task`}>
        <Select
          aria-label={t`External editor`}
          options={[
            ['code', 'VS Code'],
            ['cursor', 'Cursor'],
          ]}
          value={app.settings.editor}
          onChange={(e) => app.updateSettings({ editor: e.target.value })}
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
