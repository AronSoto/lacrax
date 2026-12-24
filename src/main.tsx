import { uncoverAtLast } from '@lacrax/app/cover';
import { applyLanguage } from '@lacrax/lib/i18n';
import './styles/index.css';

uncoverAtLast();

// Reading the whole app holds the page for a while: the logo goes on screen before that.
const painted = new Promise((done) => {
  requestAnimationFrame(() => setTimeout(done));
  // A window that opens minimized paints nothing, and the app has to start all the same.
  setTimeout(done, 400);
});

async function start() {
  // In the language of Windows until the settings say another.
  await Promise.all([painted, applyLanguage('system')]);
  const [{ createRoot }, { App }] = await Promise.all([
    import('react-dom/client'),
    import('@lacrax/app/App'),
  ]);
  createRoot(document.getElementById('root')!).render(<App />);
}
void start();
