import { memo } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useApp } from '../app/context';
import { api } from '../lib/api';

// An agent's formatted text. Links open in the browser, never inside Lacrax.
export const AgentText = memo(function AgentText({ children }: { children: string }) {
  const { run } = useApp();
  return (
    <div className="markdown selectable">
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
