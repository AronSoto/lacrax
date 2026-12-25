import { useT } from '@verbaly/react';
import { FileText, Folder } from 'lucide-react';
import { useMemo, useState } from 'react';
import { EmptyState } from '@lacrax/components/ui/EmptyState';
import { Option } from '@lacrax/components/ui/Option';
import { Lines, Skeleton } from '@lacrax/components/ui/Skeleton';
import { useLoad } from '@lacrax/hooks/useLoad';
import { api, type DiffLine, type FileChange, type Task } from '@lacrax/lib/api';
import { explain } from '@lacrax/utils/problems';
import { isClosed } from '@lacrax/utils/tasks';
import { CodeLines } from './CodeLines';
import { Explorer } from './Explorer';
import styles from './Files.module.css';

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
  const list = useLoad(
    `${task.id} ${task.since} ${changes.length}`,
    () => api.files(task.id),
    'files',
  );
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
          <Option
            dense
            className="muted"
            style={indent}
            aria-expanded={isOpen}
            onClick={() => setExpanded({ ...expanded, [n.path]: !isOpen })}
          >
            <Folder size={16} aria-hidden />
            <span className="truncate">{n.name}</span>
          </Option>
          {isOpen && renderNodes(n.children, depth + 1)}
        </div>
      ) : (
        <Option
          key={n.path}
          dense
          style={indent}
          tip={n.path}
          aria-current={n.path === selected}
          onClick={() => setSelected(n.path)}
        >
          <FileText size={16} aria-hidden />
          <span className="grow truncate">{n.name}</span>
          {touched.has(n.path) && (
            <span className="amber" data-tip={t`Changed`} aria-label={t`Changed`}>
              M
            </span>
          )}
        </Option>
      );
    });
  return (
    <Explorer
      listName={t`Project files`}
      name={t`File`}
      path={selected}
      note={t`Read only`}
      list={
        list.data ? (
          renderNodes(tree, 0)
        ) : (
          <Skeleton name={t`Loading…`} className={styles.names}>
            <Lines of={8} />
          </Skeleton>
        )
      }
    >
      {!selected ? (
        <EmptyState title={t`Choose a file`}>
          <p>
            {isClosed(task)
              ? t`It is shown as the agent left it.`
              : t`It is shown as the agent has it in its working copy.`}
          </p>
        </EmptyState>
      ) : text.error ? (
        <EmptyState>{explain(t, text.error)}</EmptyState>
      ) : text.data === undefined ? (
        <Skeleton name={t`Loading…`} className={styles.code}>
          <Lines of={9} />
        </Skeleton>
      ) : (
        <CodeLines lines={lines} path={selected} />
      )}
    </Explorer>
  );
}
