import { useT } from '@verbaly/react';
import { Paperclip, X } from 'lucide-react';
import { type ClipboardEvent, type RefObject, useRef } from 'react';
import { useApp } from '../../app/context';
import type { ImageAttachment, Prompt } from '../../lib/api';
import type { Problem } from '../../lib/problems';
import { efforts, permissionModes } from '../../lib/tasks';
import { ModelMenu } from './ModelMenu';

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

// Where a prompt is written: text, pasted images and the agent's options.
export function Composer({
  prompt,
  onChange,
  send,
  submitLabel,
  placeholder,
  note,
  field,
  blocked,
}: {
  prompt: Prompt;
  onChange: (p: Prompt) => void;
  send: () => void;
  submitLabel: string;
  placeholder: string;
  note?: string;
  field?: RefObject<HTMLTextAreaElement | null>;
  // What replaces Send while the agent cannot be written to.
  blocked?: { text: string; button: string; action: () => void };
}) {
  const app = useApp();
  const t = useT();
  const fileInput = useRef<HTMLInputElement>(null);
  const attach = (files: Iterable<File>) =>
    void app.run(async () => {
      const f = [...files];
      if (f.some((x) => !IMAGE_TYPES.includes(x.type))) throw problem('image_type');
      if (f.some((x) => x.size > MAX_BYTES)) throw problem('image_too_big');
      onChange({ ...prompt, images: [...prompt.images, ...(await Promise.all(f.map(readImage)))] });
    });
  const onPaste = (e: ClipboardEvent) => {
    const f = [...e.clipboardData.files];
    if (f.length) {
      e.preventDefault();
      attach(f);
    }
  };
  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        attach(e.dataTransfer.files);
      }}
    >
      {prompt.images.length > 0 && (
        <div className="attachments">
          {prompt.images.map((image, i) => {
            const n = i + 1;
            return (
              <div key={i}>
                <img src={`data:${image.mime};base64,${image.data}`} alt={t`Attached image ${n}`} />
                <button
                  type="button"
                  className="icon-button"
                  aria-label={t`Remove image ${n}`}
                  onClick={() =>
                    onChange({ ...prompt, images: prompt.images.filter((_, j) => j !== i) })
                  }
                >
                  <X size={12} />
                </button>
              </div>
            );
          })}
        </div>
      )}
      <textarea
        ref={field}
        aria-label={t`Instruction for the agent`}
        placeholder={placeholder}
        value={prompt.text}
        onPaste={onPaste}
        onChange={(e) => onChange({ ...prompt, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!blocked) send();
          }
        }}
      />
      <div className="toolbar">
        <input
          ref={fileInput}
          type="file"
          hidden
          multiple
          accept={IMAGE_TYPES.join()}
          onChange={(e) => {
            attach(e.target.files ?? []);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          className="icon-button"
          aria-label={t`Attach an image`}
          title={t`Attach an image`}
          onClick={() => fileInput.current?.click()}
        >
          <Paperclip size={16} />
        </button>
        <ModelMenu
          note={note}
          value={prompt.model}
          onChange={(model) => onChange({ ...prompt, model })}
        />
        <select
          className="field quiet"
          aria-label={t`Effort`}
          value={prompt.effort}
          onChange={(e) => onChange({ ...prompt, effort: e.target.value })}
        >
          {efforts(t).map(([v, n]) => (
            <option key={v} value={v}>
              {n}
            </option>
          ))}
        </select>
        <select
          className="field quiet"
          aria-label={t`Permissions`}
          value={prompt.permissions}
          onChange={(e) => onChange({ ...prompt, permissions: e.target.value })}
        >
          {permissionModes(t).map(([v, n]) => (
            <option key={v} value={v}>
              {n}
            </option>
          ))}
        </select>
        <span className="grow" />
        {blocked ? (
          <>
            <span className="muted wide-only">{blocked.text}</span>
            <button type="button" className="button" onClick={blocked.action}>
              {blocked.button}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="button primary"
            disabled={!prompt.text.trim()}
            title="Enter"
            onClick={send}
          >
            {submitLabel}
          </button>
        )}
      </div>
    </div>
  );
}
