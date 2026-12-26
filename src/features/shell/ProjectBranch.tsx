import { useT } from '@verbaly/react';
import { ChevronDown, Folder } from 'lucide-react';
import { useApp } from '@lacrax/state/context';
import { TaskFace } from '@lacrax/components/who/TaskFace';
import { Fold } from '@lacrax/components/ui/Fold';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Option } from '@lacrax/components/ui/Option';
import type { Project, Task } from '@lacrax/lib/api';
import { aiNames } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { leavesOf } from '@lacrax/utils/lists';
import { needsYou, statusLabels, titleOf } from '@lacrax/utils/tasks';
import { Row } from './Row';
import styles from './ProjectBranch.module.css';

// The ones that are alive, always. With them, up to this many: the rest are in its page.
const MOST = 5;

// A project, and its tasks under it. Its name leads to its page, and the arrow only folds it.
export function ProjectBranch({ project }: { project: Project }) {
  const app = useApp();
  const t = useT();
  const { id, name, path } = project;
  const key = `project ${id}` as const;
  const own = app.tasks.filter((task) => task.project === id);
  const leaves = leavesOf(own, app.selected?.id, MOST);
  const isOpen = !app.folded && !app.settings.folded.includes(key);
  const isHere = app.view === 'project' && app.place === id;
  const many = own.length;
  const waits = own.some(needsYou);
  const how = waits ? t`Needs you` : '';
  // Unfolded, the piece is on the task that waits.
  const isTold = waits && !isOpen;
  const press = () => {
    if (!app.folded && own.length > 0 && (isHere || !isOpen)) app.toggleSection(key);
    app.openPlace('project', id);
  };
  return (
    <div>
      <Row
        kind="project"
        id={id}
        name={name}
        isPinned={project.is_pinned}
        aria-label={[name, how, project.is_pinned && t`Pinned`].filter(Boolean).join(', ')}
        tip={[name, path, how].filter(Boolean).join('\n')}
        aria-current={isHere}
        onClick={press}
        beside={
          own.length > 0 && (
            <IconButton
              className={classes(styles.fold, 'unfolded-only')}
              name={isOpen ? t`Fold ${name}` : t`Unfold ${name}`}
              aria-expanded={isOpen}
              onClick={() => app.toggleSection(key)}
            >
              <ChevronDown size={12} />
            </IconButton>
          )
        }
      >
        {app.folded ? (
          <span className={styles.initial} aria-hidden>
            {[...name][0]?.toUpperCase()}
            {waits && <i className="piece" />}
          </span>
        ) : (
          <Folder size={16} aria-hidden />
        )}
        <span className="grow truncate label">{name}</span>
        {isTold && <i className="piece unfolded-only" aria-hidden />}
      </Row>
      <Fold isOpen={isOpen}>
        {leaves.map((task) => (
          <Leaf key={task.id} task={task} />
        ))}
        {own.length > leaves.length && (
          <Option
            dense
            className={classes(styles.leaf, 'muted')}
            onClick={() => app.openPlace('project', id)}
          >
            {t`See all ${many}`}
          </Option>
        )}
      </Fold>
    </div>
  );
}

function Leaf({ task }: { task: Task }) {
  const app = useApp();
  const t = useT();
  const title = titleOf(t, task);
  const status = statusLabels(t)[task.status];
  const agent = app.agent(task.agent)?.name;
  const who = agent ? t`${agent}, agent` : aiNames[task.ai];
  return (
    <Row
      kind="task"
      id={task.id}
      name={title}
      dense
      className={styles.leaf}
      tip={`${title}\n${who}\n${status}`}
      aria-current={app.selected?.id === task.id}
      onClick={() => app.openTask(task.id)}
    >
      <TaskFace task={task} size={18} works={task.status === 'running'} waits={needsYou(task)} />
      <span className="grow truncate">{title}</span>
      <span className="visually-hidden">{`${who}. ${status}`}</span>
    </Row>
  );
}
