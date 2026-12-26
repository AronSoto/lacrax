import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

// Who can use whom in the interface: from the piece that knows least to the whole screen
const allowed = (folder, ...others) => ({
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
});
const without = (folder, ...others) => ({
  files: [`src/${folder}/**/*.{ts,tsx}`],
  rules: allowed(folder, ...others),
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
  without('features', 'app'),
  without('components', 'app', 'features'),
  without('components/ui', 'app', 'features', 'state', 'hooks', 'lib'),
  without('state', 'app', 'features', 'components'),
  without('hooks', 'app', 'features', 'components', 'state'),
  without('lib', 'app', 'features', 'components', 'state', 'hooks'),
  without('utils', 'react', 'app', 'features', 'components', 'state', 'hooks'),
  // A test uses the whole window, as a person does
  { files: ['src/**/*.test.{ts,tsx}'], rules: allowed('') },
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
