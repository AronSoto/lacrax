import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { applyLanguage } from './lib/i18n';
import './styles/index.css';

// In the language of Windows until the settings say another.
void applyLanguage('system').then(() =>
  createRoot(document.getElementById('root')!).render(<App />),
);
