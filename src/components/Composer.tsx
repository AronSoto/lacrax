import { useT } from '@verbaly/react';
import { Paperclip, X } from 'lucide-react';
import { type ClipboardEvent, type ReactNode, useRef } from 'react';
import { useApp } from '@lacrax/app/context';
import { IconButton } from '@lacrax/components/ui/IconButton';
import type { ImageAttachment, Prompt } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import type { Problem } from '@lacrax/utils/problems';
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

// Where the person writes. Its frame, and the buttons that use what is written, are of its holder.
export function Composer({
  prompt,
  onChange,
  send,
  label,
  placeholder,
  note,
  only,
  tall,
  crew,
  place,
  before,
  after,
}: {
  prompt: Prompt;
  onChange: (p: Prompt) => void;
  // With Enter. Where a key must send nothing, Enter is a new line.
  send?: () => void;
  label: string;
  placeholder: string;
  note?: string;
  // What it takes, if not everything: text, or also images but with no options.
  only?: 'text' | 'images';
  tall?: boolean;
  // Agents can be chosen too, and where it works.
  crew?: boolean;
  place?: ReactNode;
  before?: ReactNode;
  after?: ReactNode;
}) {
  const app = useApp();
  const t = useT();
  const fileInput = useRef<HTMLInputElement>(null);
  const attach = (files: Iterable<File>) => {
    if (only === 'text') return;
    void app.run(async () => {
      const f = [...files];
      if (f.some((x) => !IMAGE_TYPES.includes(x.type))) throw problem('image_type');
      if (f.some((x) => x.size > MAX_BYTES)) throw problem('image_too_big');
      onChange({ ...prompt, images: [...prompt.images, ...(await Promise.all(f.map(readImage)))] });
    });
  };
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
        aria-label={label}
        placeholder={placeholder}
        value={prompt.text}
        onPaste={onPaste}
        onChange={(e) => onChange({ ...prompt, text: e.target.value })}
        onKeyDown={(e) => {
          if (send && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
      />
      <div className={styles.toolbar}>
        {before}
        {before && <span className="grow" />}
        {only !== 'text' && (
          <>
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
            <IconButton name={t`Attach an image`} onClick={() => fileInput.current?.click()}>
              <Paperclip size={16} />
            </IconButton>
          </>
        )}
        {place}
        {!only && (
          <ModelMenu prompt={prompt} note={note} crew={crew} keepsAi={!!note} onChange={onChange} />
        )}
        {!before && <span className="grow" />}
        {after}
      </div>
    </div>
  );
}
