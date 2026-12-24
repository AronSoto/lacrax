import { useT } from '@verbaly/react';
import { FileText, Folder } from 'lucide-react';
import { useMemo, useState } from 'react';
import { EmptyState } from '../../components/EmptyState';
import { api, type DiffLine, type FileChange, type Task } from '../../lib/api';
import { useLoad } from '../../lib/hooks';
import { explain } from '../../lib/problems';
import { isClosed } from '../../lib/tasks';
import { CodeLines } from './CodeLines';

interface TreeNode {
  name: string;
  path: string;
  children?: TreeNode[];
}

function buildTree(paths: string[]) {
  const root: TreeNode = { name: '', path: '', children: [] };
  const folders = new Map([['', root]]);
  const folderFor = (path: string): TreeNode => {
    const existing = folders.get(path);
    if (existing) return existing;
    const i = path.lastIndexOf('/');
    const n: TreeNode = { name: path.slice(i + 1), path, children: [] };
    folders.set(path, n);
    folderFor(path.slice(0, Math.max(i, 0))).children!.push(n);
    return n;
  };
  for (const path of paths) {
    const i = path.lastIndexOf('/');
    folderFor(path.slice(0, Math.max(i, 0))).children!.push({ name: path.slice(i + 1), path });
  }
  for (const n of folders.values())
    n.children!.sort(
      (a, b) => Number(!!b.children) - Number(!!a.children) || a.name.localeCompare(b.name),
    );
  return root.children!;
}

export function Files({ task, changes }: { task: Task; changes: FileChange[] }) {
  const t = useT();
  const list = useLoad(`${task.id} ${task.since} ${changes.length}`, () => api.files(task.id));
  const [selected, setSelected] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const touched = useMemo(() => new Set(changes.map((c) => c.path)), [changes]);
  const tree = useMemo(() => buildTree(list.data ?? []), [list.data]);
  const change = changes.find((c) => c.path === selected);
  const text = useLoad(`${task.id} ${selected} ${change?.added} ${change?.removed}`, () =>
    selected ? api.read(task.id, selected) : Promise.resolve(''),
  );
  const lines = useMemo<DiffLine[]>(
    () =>
      (text.data ?? '')
        .replace(/\r?\n$/, '')
        .split(/\r?\n/)
        .map((l, i) => ({ sign: ' ', n: i + 1, text: l })),
    [text.data],
  );
  if (list.error)
    return (
      <EmptyState title={t`The files could not be read`}>
        <p>{explain(t, list.error)}</p>
      </EmptyState>
    );

  const renderNodes = (nodes: TreeNode[], depth: number) =>
    nodes.map((n) => {
      const indent = { paddingLeft: 10 + depth * 16 };
      // Folders with changed files start open.
      const isOpen =
        n.children && (expanded[n.path] ?? [...touched].some((r) => r.startsWith(n.path + '/')));
      return n.children ? (
        <div key={n.path}>
          <button
            className="option muted"
            style={indent}
            aria-expanded={isOpen}
            onClick={() => setExpanded({ ...expanded, [n.path]: !isOpen })}
          >
            <Folder size={16} aria-hidden />
            <span className="truncate">{n.name}</span>
          </button>
          {isOpen && renderNodes(n.children, depth + 1)}
        </div>
      ) : (
        <button
          key={n.path}
          className="option"
          style={indent}
          title={n.path}
          aria-current={n.path === selected}
          onClick={() => setSelected(n.path)}
        >
          <FileText size={16} aria-hidden />
          <span className="grow truncate">{n.name}</span>
          {touched.has(n.path) && (
            <span className="amber" title={t`Changed`} aria-label={t`Changed`}>
              M
            </span>
          )}
        </button>
      );
    });
  return (
    <>
      <nav className="tree" aria-label={t`Project files`}>
        {list.data ? (
          renderNodes(tree, 0)
        ) : (
          <p className="muted" style={{ padding: 10 }}>
            {t`Loading…`}
          </p>
        )}
      </nav>
      <section className="viewer" aria-label={t`File`}>
        {!selected ? (
          <EmptyState title={t`Choose a file`}>
            <p>
              {isClosed(task)
                ? t`It is shown as the agent left it.`
                : t`It is shown as the agent has it in its working copy.`}
            </p>
          </EmptyState>
        ) : (
          <>
            <div className="file-path">
              <span className="grow code selectable truncate" title={selected}>
                {selected}
              </span>
              <span className="muted">{t`Read only`}</span>
            </div>
            {text.error ? (
              <p className="empty muted">{explain(t, text.error)}</p>
            ) : text.data === undefined ? (
              <p className="empty muted">{t`Loading…`}</p>
            ) : (
              <CodeLines lines={lines} path={selected} />
            )}
          </>
        )}
      </section>
    </>
  );
}
