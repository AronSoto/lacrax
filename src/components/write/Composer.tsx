import { useT } from '@verbaly/react';
import { X } from 'lucide-react';
import { type ClipboardEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { useApp } from '@lacrax/state/context';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { useBackendEvent } from '@lacrax/hooks/useBackendEvent';
import { api, type ImageAttachment, type Prompt } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import type { Problem } from '@lacrax/utils/problems';
import { AttachedList } from './AttachedList';
import { AttachMenu } from './AttachMenu';
import { ModelMenu } from './ModelMenu';
import { PermissionMenu } from './PermissionMenu';
import { WhoMenu } from './WhoMenu';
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
  tail,
  only,
  folder,
  tall,
  crew,
  inChat,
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
  // What sending it does, while there is something to send.
  tail?: string;
  // What it takes, if not everything: text, or also what is attached but with no options.
  only?: 'text' | 'files';
  // What is read of a folder, where it is not all of it.
  folder?: string;
  tall?: boolean;
  // Something new: who does it is chosen too, and where it works.
  crew?: boolean;
  // With no project, what is chosen is for a chat and not for a task.
  inChat?: boolean;
  place?: ReactNode;
  before?: ReactNode;
  after?: ReactNode;
}) {
  const app = useApp();
  const t = useT();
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
  const attach = (paths: string[]) => void app.run(async () => add(await api.lookAt(paths)));
  // What is pasted has no path: only an image can come like this.
  const paste = (files: File[]) => {
    if (only === 'text') return;
    void app.run(async () => {
      if (files.some((x) => !IMAGE_TYPES.includes(x.type))) throw problem('image_type');
      if (files.some((x) => x.size > MAX_BYTES)) throw problem('image_too_big');
      add({ images: await Promise.all(files.map(readImage)) });
    });
  };
  // What is dropped comes from Lacrax and not from the page. Under a dialog, it is not for here.
  const takes = () => only !== 'text' && !document.querySelector('dialog[open]');
  useBackendEvent('tauri://drag-enter', () => setOver(takes()));
  useBackendEvent('tauri://drag-leave', () => setOver(false));
  useBackendEvent<{ paths: string[] }>('tauri://drag-drop', ({ paths }) => {
    setOver(false);
    if (takes() && paths.length) attach(paths);
  });
  const onPaste = (e: ClipboardEvent) => {
    const f = [...e.clipboardData.files];
    if (f.length) {
      e.preventDefault();
      paste(f);
    }
  };
  return (
    <div className={classes(styles.box, isOver && styles.over)}>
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
      <AttachedList
        attached={prompt.attached}
        className={styles.attached}
        onRemove={(at) =>
          onChange({ ...prompt, attached: prompt.attached.filter((_, i) => i !== at) })
        }
      />
      <textarea
        className={classes(styles.text, tall && styles.tall)}
        aria-label={label}
        placeholder={isOver ? t`Drop it to attach it` : placeholder}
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
      {tail && prompt.text.trim() && <p className={styles.tail}>{tail}</p>}
      <div className={styles.toolbar}>
        {before}
        {before && <span className="grow" />}
        {only !== 'text' && <AttachMenu folder={folder} onChoose={attach} />}
        {place}
        {crew && <WhoMenu prompt={prompt} onChange={onChange} />}
        {!only && (
          <>
            <ModelMenu prompt={prompt} inChat={inChat} onChange={onChange} />
            <PermissionMenu prompt={prompt} inChat={inChat} onChange={onChange} />
          </>
        )}
        {!before && <span className="grow" />}
        {after}
      </div>
    </div>
  );
}
