import hljs from 'highlight.js/lib/common';
import { memo } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './CodeText.module.css';

// Not an object: an agent can call its language "constructor".
const ALIASES = new Map([
  ['astro', 'xml'],
  ['vue', 'xml'],
  ['svelte', 'xml'],
  ['jsonc', 'json'],
  ['mts', 'typescript'],
  ['cts', 'typescript'],
  ['ps1', 'shell'],
  ['toml', 'ini'],
]);

// The only place that writes HTML: highlight.js escapes the text, so it is safe.
export const CodeText = memo(function CodeText({
  text,
  language,
  className,
}: {
  text: string;
  // The extension of its file, or the name a block of code gives it.
  language: string;
  className?: string;
}) {
  const name = ALIASES.get(language) ?? language;
  if (!hljs.getLanguage(name)) return <span className={className}>{text}</span>;
  const { value } = hljs.highlight(text, { language: name, ignoreIllegals: true });
  return (
    <span className={classes(styles.code, className)} dangerouslySetInnerHTML={{ __html: value }} />
  );
});
