import { memo } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useApp } from '@lacrax/app/context';
import { api } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import styles from './AgentText.module.css';

// An agent's formatted text. Links open in the browser, never inside Lacrax.
export const AgentText = memo(function AgentText({
  className,
  children,
}: {
  className?: string;
  children: string;
}) {
  const { run } = useApp();
  return (
    <div className={classes(styles.text, 'selectable', className)}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        disallowedElements={['img']}
        components={{
          a: ({ href, children }) => (
            <a
              href={href}
              title={href}
              onClick={(e) => {
                e.preventDefault();
                if (href) void run(() => api.openLink(href));
              }}
            >
              {children}
            </a>
          ),
        }}
      >
        {children}
      </Markdown>
    </div>
  );
});
