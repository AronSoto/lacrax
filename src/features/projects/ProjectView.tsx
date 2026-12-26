import { useT } from '@verbaly/react';
import { Folder, PanelRight } from 'lucide-react';
import { useRef, useState } from 'react';
import { useApp } from '@lacrax/state/context';
import { useOwnTask } from '@lacrax/state/useNewTask';
import { ItemDots } from '@lacrax/components/page/ItemDots';
import { SheetHeader } from '@lacrax/components/page/SheetHeader';
import { StartBox, useStart } from '@lacrax/components/write/StartBox';
import { TaskList } from '@lacrax/components/page/TaskList';
import { Button } from '@lacrax/components/ui/Button';
import { useLoad } from '@lacrax/hooks/useLoad';
import { api, type Project } from '@lacrax/lib/api';
import { listOf } from '@lacrax/utils/lists';
import { emptyPrompt, joinPrompts } from '@lacrax/utils/tasks';
import { ProjectDetails } from './ProjectDetails';
import styles from './ProjectView.module.css';

// A project begins in its box, with all its tasks under it. What it is made of is one step away.
export function ProjectView({ project }: { project: Project }) {
  const app = useApp();
  const t = useT();
  const { id, name } = project;
  const start = useStart(`start project ${id}`, useOwnTask({ project: id }));
  const page = useLoad(id, () => api.projectPage(id), 'project');
  const { data: repos, error: noRepos } = useLoad('repos', api.projectRepos, 'every');
  const repo = repos?.find((r) => r.project === id)?.repo;
  const [isOpen, setOpen] = useState(app.showsHow);
  const button = useRef<HTMLButtonElement>(null);
  const branch = page.data?.branch;
  const about = [
    branch && t`Branch ${branch}`,
    repo ? t`${repo} on GitHub` : repo === '' && t`only on this PC`,
  ];
  return (
    <main className={styles.project} aria-label={name}>
      <SheetHeader
        picture={
          <span className={styles.tile} aria-hidden>
            <Folder size={16} />
          </span>
        }
        name={name}
        item={{ kind: 'project', id, spot: 'page' }}
        about={about.filter(Boolean).join(', ') || project.path}
      >
        <Button ref={button} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
          <PanelRight size={16} aria-hidden />
          {t`Details`}
        </Button>
        <ItemDots item={{ kind: 'project', id, spot: 'page' }} name={t`More about this project`} />
      </SheetHeader>
      <div className={styles.sheet}>
        <StartBox
          start={start}
          title={t`What do we do in ${name}?`}
          placeholder={t`Ask something, or ask for some work`}
        >
          <TaskList
            title={t`Tasks`}
            tasks={listOf(app.tasks.filter((task) => task.project === id))}
          />
        </StartBox>
        {isOpen && (
          <ProjectDetails
            project={project}
            page={page}
            repo={noRepos ? undefined : repo}
            onAsk={(text) => {
              const { draft, write } = start;
              // After what was already written: it is not in the way of anything.
              const asked = { ...emptyPrompt(draft.prompt), text };
              write({ project: id, prompt: joinPrompts(draft.prompt, asked) });
              setOpen(false);
            }}
            onClose={() => {
              setOpen(false);
              button.current?.focus();
            }}
          />
        )}
      </div>
    </main>
  );
}
