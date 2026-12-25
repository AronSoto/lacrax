import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

// Who can use whom in the interface: from the piece that knows least to the whole screen
const without = (folder, ...others) => ({
  files: [`src/${folder}/**/*.{ts,tsx}`],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          { group: ['../*'], message: 'Write it from the top: @lacrax/...' },
          ...others.map((other) => ({
            group: [other.startsWith('react') ? other : `@lacrax/${other}/**`],
            message: `src/${folder} does not know ${other}.`,
          })),
        ],
      },
    ],
  },
});

export default defineConfig([
  globalIgnores(['dist/', 'src-tauri/', '.claude/']),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXOpeningElement[name.name=/^[a-z]/] > JSXAttribute[name.name="title"]',
          message: 'Windows would draw it. Write data-tip, and components/ui/Tips.tsx shows it.',
        },
      ],
    },
  },
  without('app'),
  without('features'),
  without('components', 'features'),
  without('components/ui', 'app', 'features', 'hooks', 'lib'),
  without('hooks', 'app', 'components', 'features'),
  without('lib', 'app', 'components', 'features', 'hooks'),
  without('utils', 'react', 'app', 'components', 'features', 'hooks'),
  {
    files: ['scripts/**/*.mjs', 'tests/**/*.mjs'],
    languageOptions: {
      globals: {
        Buffer: 'readonly',
        console: 'readonly',
        fetch: 'readonly',
        process: 'readonly',
        setTimeout: 'readonly',
        URL: 'readonly',
        WebSocket: 'readonly',
      },
    },
  },
]);
