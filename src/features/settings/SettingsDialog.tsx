import { useT } from '@verbaly/react';
import { X } from 'lucide-react';
import { useState } from 'react';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Option } from '@lacrax/components/ui/Option';
import { AppearanceSettings } from './AppearanceSettings';
import { ConnectionSettings } from './ConnectionSettings';
import { GeneralSettings } from './GeneralSettings';
import { ModelSettings } from './ModelSettings';
import { NoticeSettings } from './NoticeSettings';
import { PermissionSettings } from './PermissionSettings';
import styles from './SettingsDialog.module.css';

// A new section is its own file and a line here.
const SECTIONS = {
  general: GeneralSettings,
  appearance: AppearanceSettings,
  model: ModelSettings,
  permissions: PermissionSettings,
  notices: NoticeSettings,
  connections: ConnectionSettings,
};
type SectionName = keyof typeof SECTIONS;

export function SettingsDialog({ first, onClose }: { first: SectionName; onClose: () => void }) {
  const t = useT();
  const [section, setSection] = useState(first);
  const names: Record<SectionName, string> = {
    general: t`General`,
    appearance: t`Appearance`,
    model: t`Model`,
    permissions: t`Permissions`,
    notices: t`Notifications`,
    connections: t`Connections`,
  };
  const Section = SECTIONS[section];
  return (
    <Dialog bare name={t`Settings`} width={860} onClose={onClose}>
      <div className={styles.settings}>
        <nav className={styles.sections} aria-label={t`Sections`}>
          <h2>{t`Settings`}</h2>
          {(Object.keys(SECTIONS) as SectionName[]).map((id) => (
            <Option key={id} aria-current={id === section} onClick={() => setSection(id)}>
              {names[id]}
            </Option>
          ))}
        </nav>
        <div className={styles.section}>
          <div className={styles.header}>
            <h3>{names[section]}</h3>
            <IconButton name={t`Close settings`} onClick={onClose}>
              <X size={16} />
            </IconButton>
          </div>
          <div key={section} className="appears">
            <Section />
          </div>
        </div>
      </div>
    </Dialog>
  );
}
