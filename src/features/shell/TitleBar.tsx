import { useT } from '@verbaly/react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Minus, Moon, Search, Square, Sun, X } from 'lucide-react';
import { useApp } from '@lacrax/app/context';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { classes } from '@lacrax/utils/classes';
import { Logo } from './Logo';
import styles from './TitleBar.module.css';

export function TitleBar() {
  const app = useApp();
  const t = useT();
  const v = getCurrentWindow();
  const otherTheme = app?.theme === 'light' ? 'dark' : 'light';
  const changeTheme =
    otherTheme === 'light' ? t`Switch to the light theme` : t`Switch to the dark theme`;
  return (
    <header className={styles.bar} data-tauri-drag-region>
      <span className={styles.brand}>
        <Logo px={17} />
        Lacrax
      </span>
      {app ? (
        <button className={styles.search} onClick={() => app.openDialog('palette')}>
          <Search size={14} aria-hidden />
          <span className={classes(styles.hint, 'grow')}>{t`Search tasks or actions`}</span>
          <kbd>Ctrl K</kbd>
        </button>
      ) : (
        <span />
      )}
      <div className={styles.controls} data-tauri-drag-region>
        {app && (
          <IconButton
            name={changeTheme}
            title={changeTheme}
            onClick={() => app.updateSettings({ theme: otherTheme })}
          >
            {otherTheme === 'light' ? <Sun size={16} /> : <Moon size={16} />}
          </IconButton>
        )}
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
    </header>
  );
}
