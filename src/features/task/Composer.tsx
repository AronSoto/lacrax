import { useT } from '@verbaly/react';
import { Paperclip, X } from 'lucide-react';
import { type ClipboardEvent, useRef } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Select } from '@lacrax/components/ui/Select';
import type { ImageAttachment, Prompt } from '@lacrax/lib/api';
import { effortFor, effortsOf } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import type { Problem } from '@lacrax/utils/problems';
import { permissionModes } from '@lacrax/utils/tasks';
import { ModelMenu } from './ModelMenu';
import styles from './Composer.module.css';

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
  autoFocus,
  tall,
  onBack,
}: {
  prompt: Prompt;
  onChange: (p: Prompt) => void;
  send: () => void;
  submitLabel: string;
  placeholder: string;
  note?: string;
  autoFocus?: boolean;
  tall?: boolean;
  // Where it took the place of something else.
  onBack?: () => void;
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
      className={classes('panel', styles.composer)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        attach(e.dataTransfer.files);
      }}
    >
      {prompt.images.length > 0 && (
        <div className={styles.images}>
          {prompt.images.map((image, i) => {
            const n = i + 1;
            return (
              <div key={i}>
                <img src={`data:${image.mime};base64,${image.data}`} alt={t`Attached image ${n}`} />
                <IconButton
                  name={t`Remove image ${n}`}
                  onClick={() =>
                    onChange({ ...prompt, images: prompt.images.filter((_, j) => j !== i) })
                  }
                >
                  <X size={12} />
                </IconButton>
              </div>
            );
          })}
        </div>
      )}
      <textarea
        className={classes(styles.text, tall && styles.tall)}
        autoFocus={autoFocus}
        aria-label={t`Instruction for the agent`}
        placeholder={placeholder}
        value={prompt.text}
        onPaste={onPaste}
        onChange={(e) => onChange({ ...prompt, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
          if (e.key === 'Escape' && !e.nativeEvent.isComposing) onBack?.();
        }}
      />
      <div className={styles.toolbar}>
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
        <IconButton
          name={t`Attach an image`}
          title={t`Attach an image`}
          onClick={() => fileInput.current?.click()}
        >
          <Paperclip size={16} />
        </IconButton>
        <ModelMenu
          note={note}
          value={prompt.model}
          onChange={(model) => {
            const effort = effortFor(t, app.account, model, prompt.effort);
            onChange({ ...prompt, model, effort });
          }}
        />
        <Select
          variant="quiet"
          aria-label={t`Effort`}
          options={effortsOf(t, app.account, prompt.model)}
          value={prompt.effort}
          onChange={(e) => onChange({ ...prompt, effort: e.target.value })}
        />
        <Select
          variant="quiet"
          aria-label={t`Permissions`}
          options={permissionModes(t)}
          value={prompt.permissions}
          onChange={(e) => onChange({ ...prompt, permissions: e.target.value })}
        />
        <span className="grow" />
        {onBack && (
          <Button variant="quiet" onClick={onBack}>
            {t`Back`}
          </Button>
        )}
        <Button variant="primary" disabled={!prompt.text.trim()} title="Enter" onClick={send}>
          {submitLabel}
        </Button>
      </div>
    </div>
  );
}
