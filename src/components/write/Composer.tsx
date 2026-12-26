import { useT } from '@verbaly/react';
import type { ReactNode } from 'react';
import type { Prompt } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { AttachedImages } from './AttachedImages';
import { AttachedList } from './AttachedList';
import { AttachMenu } from './AttachMenu';
import { useAttach } from './useAttach';
import styles from './Composer.module.css';

const without = <One,>(all: One[], at: number) => all.filter((_, i) => i !== at);

// Where the person writes. Its frame, and what is chosen or pressed in it, are of its holder.
export function Composer({
  prompt,
  onChange,
  send,
  label,
  placeholder,
  tail,
  onlyText,
  folder,
  tall,
  tools,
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
  // Nothing can go with what is written.
  onlyText?: boolean;
  // What is read of a folder, where it is not all of it.
  folder?: string;
  tall?: boolean;
  // Where it works, who does it and how: the menus of what can be chosen here.
  tools?: ReactNode;
  // At the end: what sends it.
  after?: ReactNode;
}) {
  const t = useT();
  const { isOver, attach, onPaste } = useAttach(prompt, onChange, onlyText);
  return (
    <div className={classes(styles.box, isOver && styles.over)}>
      <AttachedImages
        images={prompt.images}
        className={styles.attached}
        onRemove={(at) => onChange({ ...prompt, images: without(prompt.images, at) })}
      />
      <AttachedList
        attached={prompt.attached}
        className={styles.attached}
        onRemove={(at) => onChange({ ...prompt, attached: without(prompt.attached, at) })}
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
        {!onlyText && <AttachMenu folder={folder} onChoose={attach} />}
        {tools}
        <span className="grow" />
        {after}
      </div>
    </div>
  );
}
