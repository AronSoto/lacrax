import { createRoot } from 'react-dom/client';
import { TrayMenu } from '@lacrax/features/tray/TrayMenu';
import './styles/index.css';

// The menu next to the clock, in a window of its own: menu.html
createRoot(document.getElementById('root')!).render(<TrayMenu />);
