import { useT } from '@verbaly/react';
import type { ReactNode } from 'react';
import { useApp } from '@lacrax/state/context';
import { SidePanel } from '@lacrax/components/ui/SidePanel';

// The panel on the right of a page. As wide as the person left it, whatever page it is.
export function Aside(props: {
  title: string;
  // There is a way back only with something to go back to.
  onBack?: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const { settings, updateSettings } = useApp();
  const t = useT();
  return (
    <SidePanel
      back={t`Back`}
      close={t`Close`}
      width={settings.panel_width}
      resize={t`Width of the panel`}
      onResize={(panel_width) => updateSettings({ panel_width })}
      {...props}
    />
  );
}
