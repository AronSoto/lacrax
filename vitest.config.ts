import { defineConfig } from 'vitest/config';

// GitHub's machines are slower than the one these are written on
const shared = { restoreMocks: true, testTimeout: 20000 };

export default defineConfig({
  test: {
    projects: [
      {
        // The same plugins as the app: the texts go through Verbaly in the tests too
        extends: './vite.config.ts',
        test: {
          ...shared,
          name: 'interface',
          include: ['src/**/*.test.{ts,tsx}'],
          environment: 'happy-dom',
          // As wide as it opens on most screens: narrower, the sidebar folds
          environmentOptions: { happyDOM: { width: 1440, height: 900 } },
          setupFiles: ['src/test/setup.ts'],
          // a failure says its reason, not the whole page
          env: { DEBUG_PRINT_LIMIT: '0' },
        },
      },
      { test: { ...shared, name: 'scripts', include: ['scripts/**/*.test.mjs'] } },
      {
        // The built program, with real processes: on its own, with pnpm test:app
        test: {
          ...shared,
          name: 'app',
          include: ['tests/app/*.test.mjs'],
          testTimeout: 120000,
          hookTimeout: 120000,
        },
      },
    ],
  },
});
