import { cleanup } from '@testing-library/react';
import { clearMocks } from '@tauri-apps/api/mocks';
import type { DetachedWindowAPI } from 'happy-dom';
import { afterEach, beforeEach } from 'vitest';
import { forgetLoaded } from '@lacrax/hooks/useLoad';
import { applyLanguage } from '@lacrax/lib/i18n';

declare global {
  interface Window {
    // Changes the size of the window: only in the tests
    happyDOM: DetachedWindowAPI;
  }
}

// As a browser does: a dialog takes the focus, and gives it back only if it closes on the page
const openers = new WeakMap<HTMLDialogElement, HTMLElement>();
const { showModal, close } = HTMLDialogElement.prototype;
HTMLDialogElement.prototype.showModal = function () {
  openers.set(this, document.activeElement as HTMLElement);
  showModal.call(this);
  this.querySelector<HTMLElement>('button, input, select, textarea')?.focus();
};
HTMLDialogElement.prototype.close = function (value) {
  const isHere = this.open && this.isConnected;
  close.call(this, value);
  if (isHere) openers.get(this)?.focus();
};

beforeEach(() => applyLanguage('en'));
afterEach(async () => {
  cleanup();
  // The window stops listening a moment later, and it needs the fake backend for that
  await new Promise((done) => setTimeout(done));
  clearMocks();
  forgetLoaded();
});
