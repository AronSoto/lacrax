import { useT } from '@verbaly/react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Minus, Moon, Search, Square, Sun, X } from 'lucide-react';
import { useApp } from '../../app/context';
import { Logo } from '../../components/Logo';

export function TitleBar() {
  const app = useApp();
  const t = useT();
  const v = getCurrentWindow();
  const otherTheme = app?.theme === 'light' ? 'dark' : 'light';
  const changeTheme =
    otherTheme === 'light' ? t`Switch to the light theme` : t`Switch to the dark theme`;
  return (
    <header className="title-bar" data-tauri-drag-region>
      <span className="brand">
        <Logo px={17} />
        Lacrax
      </span>
      {app ? (
        <button className="search" onClick={() => app.openDialog('palette')}>
          <Search size={14} aria-hidden />
          <span className="grow" style={{ textAlign: 'left' }}>
            {t`Search tasks or actions`}
          </span>
          <kbd>Ctrl K</kbd>
        </button>
      ) : (
        <span />
      )}
      <div className="controls" data-tauri-drag-region>
        {app && (
          <button
            className="icon-button"
            aria-label={changeTheme}
            title={changeTheme}
            onClick={() => app.updateSettings({ theme: otherTheme })}
          >
            {otherTheme === 'light' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        )}
        <button className="icon-button" aria-label={t`Minimize`} onClick={() => void v.minimize()}>
          <Minus size={16} />
        </button>
        <button
          className="icon-button"
          aria-label={t`Maximize or restore`}
          onClick={() => void v.toggleMaximize()}
        >
          <Square size={12} />
        </button>
        <button className="icon-button close" aria-label={t`Close`} onClick={() => void v.close()}>
          <X size={16} />
        </button>
      </div>
    </header>
  );
}
