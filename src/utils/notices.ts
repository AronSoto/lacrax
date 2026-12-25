import type { Decision, Notice } from '@lacrax/lib/api';
import type { T } from '@lacrax/lib/i18n';
import { limitTitle } from './ais';
import { shorten } from './format';
import { explain, toProblem } from './problems';

// The first paragraph of what an agent wrote, without the marks of its format.
function firstParagraph(markdown: string) {
  const paragraphs = markdown.replace(/```[\s\S]*?(```|$)/g, '').split(/\n\s*\n/);
  const text = paragraphs.find((p) => p.trim() && !/^\s*(#|\||-{3})/.test(p)) ?? '';
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:[-*>]|\d+\.)\s+/gm, '')
    .replace(/\*\*|`/g, '')
    .trim();
}

const fileName = (path = '') => path.split(/[\\/]/).pop();

function site(address = '') {
  try {
    return new URL(address).hostname;
  } catch {
    return '';
  }
}

// What is approved is read whole in the window: here, only what fits in a glance.
function request(t: T, d: Decision) {
  const command = d.code ?? '';
  const [changed, read, page] = [fileName(d.detail), fileName(d.code), site(d.code)];
  switch (d.kind) {
    case 'command':
      return command && command.length <= 60 && !command.includes('\n')
        ? t`Asks for permission to run ${command}`
        : t`Asks for permission to run a command`;
    case 'edit':
      return t`Asks for permission to edit ${changed}`;
    case 'write':
      return t`Asks for permission to create ${changed}`;
    case 'delete':
      return t`Asks for permission to delete ${changed}`;
    case 'changes':
      return t`Asks for permission to change several files`;
    case 'read':
      return t`Asks for permission to read ${read}`;
    case 'web_page':
      return page
        ? t`Asks for permission to open ${page}`
        : t`Asks for permission to open a web page`;
    case 'web_search':
      return t`Asks for permission to search the web`;
    case 'plan':
      return t`Has a plan ready and waits for your approval`;
    default:
      return t`Asks for permission to use a tool`;
  }
}

function sentence(t: T, { ai, status, decision }: Notice) {
  const d = decision ?? {};
  const [question, reason, summary] = [d.question, explain(t, toProblem(d)), d.summary ?? ''];
  if (status === 'permission') return request(t, d);
  if (status === 'question') return t`Asks: ${question}`;
  if (status === 'limit') {
    const title = limitTitle(t, ai, d.limit);
    return t`${title}. It waits for what you decide`;
  }
  if (status === 'stopped') return t`Stopped. ${reason}`;
  const said = firstParagraph(summary);
  if (status === 'idle') return said || t`It has an answer for you`;
  return said ? t`Finished. ${said}` : t`Finished and waits for your review`;
}

// A Windows notice: which task, and what it needs in one sentence.
export const noticeWords = (t: T, notice: Notice) => ({
  title: shorten(notice.title, 70),
  body: shorten(sentence(t, notice), 160),
});
