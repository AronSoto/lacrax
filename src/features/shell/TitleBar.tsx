import { getCurrentWindow } from '@tauri-apps/api/window';
import { Minus, Moon, Search, Square, Sun, X } from 'lucide-react';
import { useApp } from '../../app/context';
import { Logo } from '../../components/Logo';
import { THEME_LABELS } from '../../lib/tasks';

export function TitleBar() {
  const app = useApp();
  const v = getCurrentWindow();
  const otherTheme = app?.theme === 'light' ? 'dark' : 'light';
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
            Buscar tareas o acciones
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
            aria-label={`Cambiar a tema ${THEME_LABELS[otherTheme]}`}
            title={`Cambiar a tema ${THEME_LABELS[otherTheme]}`}
            onClick={() => app.updateSettings({ theme: otherTheme })}
          >
            {otherTheme === 'light' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        )}
        <button className="icon-button" aria-label="Minimizar" onClick={() => void v.minimize()}>
          <Minus size={16} />
        </button>
        <button
          className="icon-button"
          aria-label="Maximizar o restaurar"
          onClick={() => void v.toggleMaximize()}
        >
          <Square size={12} />
        </button>
        <button className="icon-button close" aria-label="Cerrar" onClick={() => void v.close()}>
          <X size={16} />
        </button>
      </div>
    </header>
  );
}
