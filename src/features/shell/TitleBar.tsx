import { useT } from '@verbaly/react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Minus, PanelLeft, Search, Square, X } from 'lucide-react';
import { useApp } from '@lacrax/state/context';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { classes } from '@lacrax/utils/classes';
import { Logo } from './Logo';
import { UpdateButton } from './UpdateButton';
import styles from './TitleBar.module.css';

export function TitleBar() {
  const app = useApp();
  const t = useT();
  const v = getCurrentWindow();
  const fold = app?.folded ? t`Show the sidebar` : t`Fold the sidebar`;
  return (
    <header className={styles.bar} data-tauri-drag-region>
      <div className={styles.start} data-tauri-drag-region>
        {app && (
          <IconButton
            name={fold}
            tip={`${fold} (Ctrl B)`}
            aria-expanded={!app.folded}
            onClick={app.toggleSidebar}
          >
            <PanelLeft size={16} />
          </IconButton>
        )}
        {app ? (
          <button
            className={styles.brand}
            aria-label={t`Lacrax, to the start`}
            onClick={app.goHome}
          >
            <Logo px={17} />
            Lacrax
          </button>
        ) : (
          <span className={styles.brand}>
            <Logo px={17} />
            Lacrax
          </span>
        )}
      </div>
      {app ? (
        <button className={styles.search} onClick={() => app.openDialog('palette')}>
          <Search size={14} aria-hidden />
          <span className={classes(styles.hint, 'grow')}>{t`Search tasks or actions`}</span>
          <kbd>Ctrl K</kbd>
        </button>
      ) : (
        <span />
      )}
      <div className={styles.end} data-tauri-drag-region>
        {app && <UpdateButton />}
        <div className={styles.controls}>
          <IconButton name={t`Minimize`} onClick={() => void v.minimize()}>
            <Minus size={16} />
          </IconButton>
          <IconButton name={t`Maximize or restore`} onClick={() => void v.toggleMaximize()}>
            <Square size={12} />
          </IconButton>
          <IconButton name={t`Close`} className={styles.close} onClick={() => void v.close()}>
            <X size={16} />
          </IconButton>
        </div>
      </div>
    </header>
  );
}
