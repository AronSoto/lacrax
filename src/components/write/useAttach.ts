import { type ClipboardEvent, useLayoutEffect, useRef, useState } from 'react';
import { useBackendEvent } from '@lacrax/hooks/useBackendEvent';
import { api, type ImageAttachment, type Prompt } from '@lacrax/lib/api';
import { useApp } from '@lacrax/state/context';
import type { Problem } from '@lacrax/utils/problems';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

const MAX_BYTES = 10 * 1024 * 1024;

const problem = (reason: Problem['reason']): Problem => ({ reason, detail: '' });

const readImage = (f: File) =>
  new Promise<ImageAttachment>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve({ mime: f.type, data: String(r.result).split(',')[1] ?? '' });
    r.onerror = () => reject(problem('image_damaged'));
    r.readAsDataURL(f);
  });

// What goes with a message, however it comes: chosen in Windows, pasted or dropped on the window.
export function useAttach(
  prompt: Prompt,
  onChange: (prompt: Prompt) => void,
  // Some boxes only take words, and there nothing of this does anything.
  onlyText?: boolean,
) {
  const { run } = useApp();
  const [isOver, setOver] = useState(false);
  // Reading what is attached takes a moment, and meanwhile the person goes on writing.
  const latest = useRef(prompt);
  useLayoutEffect(() => {
    latest.current = prompt;
  });
  const add = ({ images = [], attached = [] }: Partial<Prompt>) => {
    const now = latest.current;
    onChange({
      ...now,
      images: [...now.images, ...images],
      attached: [...now.attached, ...attached],
    });
  };
  const attach = (paths: string[]) => void run(async () => add(await api.lookAt(paths)));
  // What is pasted has no path: only an image can come like this.
  const onPaste = (e: ClipboardEvent) => {
    const files = [...e.clipboardData.files];
    if (!files.length) return;
    e.preventDefault();
    if (onlyText) return;
    void run(async () => {
      if (files.some((x) => !IMAGE_TYPES.includes(x.type))) throw problem('image_type');
      if (files.some((x) => x.size > MAX_BYTES)) throw problem('image_too_big');
      add({ images: await Promise.all(files.map(readImage)) });
    });
  };
  // What is dropped comes from Lacrax and not from the page. Under a dialog, it is not for here.
  const takes = () => !onlyText && !document.querySelector('dialog[open]');
  useBackendEvent('tauri://drag-enter', () => setOver(takes()));
  useBackendEvent('tauri://drag-leave', () => setOver(false));
  useBackendEvent<{ paths: string[] }>('tauri://drag-drop', ({ paths }) => {
    setOver(false);
    if (takes() && paths.length) attach(paths);
  });
  return { isOver, attach, onPaste };
}
