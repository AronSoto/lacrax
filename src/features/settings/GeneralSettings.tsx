import { useT } from '@verbaly/react';
import { useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { Select } from '@lacrax/components/ui/Select';
import { LANGUAGES } from '@lacrax/lib/i18n';
import { DiagnosisDialog } from './DiagnosisDialog';
import { ProgramSetting } from './ProgramSetting';
import { SettingRow } from './SettingRow';

export function GeneralSettings() {
  const app = useApp();
  const t = useT();
  const [isTelling, setIsTelling] = useState(false);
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
      {app.ais.map((ai) => (
        <ProgramSetting key={ai.id} ai={ai} />
      ))}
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
        name={t`Stay open when you close the window`}
        note={t`Lacrax stays next to the clock of Windows and lets you know when an agent needs you. Turned off, closing the window quits Lacrax and stops the agents, after asking you.`}
      >
        <input
          type="checkbox"
          role="switch"
          aria-label={t`Stay open when you close the window`}
          checked={app.settings.stay_open}
          onChange={(e) => app.updateSettings({ stay_open: e.target.checked })}
        />
      </SettingRow>
      <SettingRow
        name={t`Keep Lacrax up to date`}
        note={t`You have ${app.version}. It brings the new one from GitHub on its own, without sending your data, and puts it in when you close the window or press Restart.`}
      >
        <input
          type="checkbox"
          role="switch"
          aria-label={t`Keep Lacrax up to date`}
          checked={app.settings.check_updates}
          onChange={(e) => app.updateSettings({ check_updates: e.target.checked })}
        />
      </SettingRow>
      <SettingRow
        name={t`Copy a diagnosis`}
        note={t`Versions and latest problems, to tell us about one. Without your code, your messages or the names of your projects.`}
      >
        <Button onClick={() => setIsTelling(true)}>{t`See and copy`}</Button>
      </SettingRow>
      {isTelling && <DiagnosisDialog onClose={() => setIsTelling(false)} />}
    </>
  );
}
