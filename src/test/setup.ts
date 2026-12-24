import { cleanup } from '@testing-library/react';
import { clearMocks } from '@tauri-apps/api/mocks';
import type { DetachedWindowAPI } from 'happy-dom';
import { afterEach, beforeEach } from 'vitest';
import { applyLanguage } from '@lacrax/lib/i18n';

declare global {
  interface Window {
    // Changes the size of the window: only in the tests
    happyDOM: DetachedWindowAPI;
  }
}

beforeEach(() => applyLanguage('en'));
afterEach(async () => {
  cleanup();
  // The window stops listening a moment later, and it needs the fake backend for that
  await new Promise((done) => setTimeout(done));
  clearMocks();
});
