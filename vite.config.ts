import verbaly from '@verbaly/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [verbaly(), react()],
  resolve: { tsconfigPaths: true },
  // The window, and the menu that it leaves next to the clock
  input: ['index.html', 'menu.html'],
  clearScreen: false,
  server: { port: 5173, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
});
