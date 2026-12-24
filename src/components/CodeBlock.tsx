import { useT } from '@verbaly/react';
import { Copy } from 'lucide-react';
import { useApp } from '@lacrax/app/context';
import { CodeText } from './CodeText';
import { IconButton } from './ui/IconButton';
import styles from './CodeBlock.module.css';

// Code that an agent wrote in what it says.
export function CodeBlock({ text, language }: { text: string; language: string }) {
  const { run } = useApp();
  const t = useT();
  const name = t`Copy the code`;
  return (
    <div className={styles.block}>
      <div className={styles.bar}>
        <span className="grow truncate">{language}</span>
        <IconButton
          name={name}
          title={name}
          onClick={() => void run(() => navigator.clipboard.writeText(text), t`Copied.`)}
        >
          <Copy size={14} />
        </IconButton>
      </div>
      <pre>
        <code>
          <CodeText text={text} language={language} />
        </code>
      </pre>
    </div>
  );
}
