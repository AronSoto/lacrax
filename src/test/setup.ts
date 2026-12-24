import { cleanup } from '@testing-library/react';
import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach } from 'vitest';
import { applyLanguage } from '@lacrax/lib/i18n';

beforeEach(() => applyLanguage('en'));
afterEach(async () => {
  cleanup();
  // The window stops listening a moment later, and it needs the fake backend for that
  await new Promise((done) => setTimeout(done));
  clearMocks();
});
