import { type ReactElement, useMemo } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useApp } from '@lacrax/state/context';
import { api } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { CodeBlock } from './CodeBlock';
import styles from './AgentText.module.css';

// An agent's formatted text. Links open in the browser, never inside Lacrax.
export function AgentText({ className, children }: { className?: string; children: string }) {
  const { run } = useApp();
  // Read once: anything that changes in the window would read it all again.
  const written = useMemo(
    () => (
      <Markdown
        remarkPlugins={[remarkGfm]}
        disallowedElements={['img']}
        components={{
          a: ({ href, children }) => (
            <a
              href={href}
              data-tip={href}
              onClick={(e) => {
                e.preventDefault();
                if (href) void run(() => api.openLink(href));
              }}
            >
              {children}
            </a>
          ),
          table: ({ children }) => (
            <div className={styles.table}>
              <table>{children}</table>
            </div>
          ),
          // Markdown puts one code element inside, with its language as a class.
          pre: ({ children }) => {
            const { props } = children as ReactElement<{ className?: string; children?: string }>;
            const language = /language-(\S+)/.exec(props.className ?? '')?.[1] ?? '';
            return <CodeBlock text={(props.children ?? '').trimEnd()} language={language} />;
          },
        }}
      >
        {children}
      </Markdown>
    ),
    [run, children],
  );
  return <div className={classes(styles.text, 'selectable', className)}>{written}</div>;
}
