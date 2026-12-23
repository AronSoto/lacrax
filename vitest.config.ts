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
          setupFiles: ['src/test/setup.ts'],
          // a failure says its reason, not the whole page
          env: { DEBUG_PRINT_LIMIT: '0' },
        },
      },
      { test: { ...shared, name: 'scripts', include: ['scripts/**/*.test.mjs'] } },
    ],
  },
});
