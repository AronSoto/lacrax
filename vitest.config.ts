import { defineConfig, mergeConfig } from 'vitest/config';
import vite from './vite.config.ts';

// The same plugins as the app: the texts go through Verbaly in the tests too
export default mergeConfig(
  vite,
  defineConfig({
    test: {
      include: ['src/**/*.test.{ts,tsx}'],
      environment: 'happy-dom',
      setupFiles: ['src/test/setup.ts'],
      restoreMocks: true,
      // a failure says its reason, not the whole page
      env: { DEBUG_PRINT_LIMIT: '0' },
      // GitHub's machines are slower than the one these are written on
      testTimeout: 20000,
    },
  }),
);
