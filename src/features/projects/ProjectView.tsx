import { useT } from '@verbaly/react';
import { CodeXml, GitBranch, Plus } from 'lucide-react';
import { useApp } from '@lacrax/app/context';
import { useNewTask } from '@lacrax/app/useNewTask';
import { PageHeader } from '@lacrax/components/PageHeader';
import { Pieces, PiecesComing } from '@lacrax/components/Pieces';
import { Button } from '@lacrax/components/ui/Button';
import { EmptyState } from '@lacrax/components/ui/EmptyState';
import { Bone } from '@lacrax/components/ui/Skeleton';
import { useLoad } from '@lacrax/hooks/useLoad';
import { api, type Project } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { explain } from '@lacrax/utils/problems';
import styles from './ProjectView.module.css';

// What a project already tells to whoever works in it, with an agent or without one.
export function ProjectView({ project }: { project: Project }) {
  const app = useApp();
  const t = useT();
  const { id, name } = project;
  const startTask = useNewTask();
  const page = useLoad(id, () => api.projectPage(id), 'project');
  const { data: repos, error: noRepos } = useLoad('repos', api.projectRepos, 'every');
  const repo = repos?.find((r) => r.project === id)?.repo;
  const editor = app.settings.editor === 'cursor' ? 'Cursor' : 'VS Code';
  const pieces = page.data?.pieces ?? [];
  return (
    <main className={classes(styles.project, 'arrives')} aria-label={name}>
      <PageHeader
        picture={
          <span className={styles.initial} aria-hidden>
            {[...name][0]?.toUpperCase()}
          </span>
        }
        name={name}
        about={<p className="code muted truncate selectable">{project.path}</p>}
        actions={
          <>
            <Button onClick={() => void app.run(() => api.openProject(id))}>
              <CodeXml size={16} aria-hidden />
              <span className={styles.editor}>{t`Open in ${editor}`}</span>
            </Button>
            <Button onClick={() => startTask((draft) => ({ ...draft, project: id }))}>
              <Plus size={16} aria-hidden />
              {t`New task`}
            </Button>
          </>
        }
      >
        <p className={styles.facts}>
          {repo === undefined ? (
            !noRepos && <Bone width={150} />
          ) : repo ? (
            <Button
              variant="faint"
              onClick={() => void app.run(() => api.openLink(`https://github.com/${repo}`))}
            >
              {t`${repo} on GitHub`}
            </Button>
          ) : (
            <span>{t`Only on this PC, without GitHub`}</span>
          )}
          {page.data?.branch && (
            <span className="row">
              <GitBranch size={14} aria-hidden />
              {page.data.branch}
            </span>
          )}
        </p>
        <p className={styles.about}>
          {t`What the repository already brings. Every task of this project reads it, with an agent or without one.`}
        </p>
      </PageHeader>
      {page.error ? (
        <EmptyState role="alert">{explain(t, page.error)}</EmptyState>
      ) : pieces.length ? (
        <Pieces
          pieces={pieces}
          general={t`What every session should know`}
          note={t`It lives in your repository, so it changes with a task and goes through your review.`}
          onEdit={(file) => void app.run(() => api.openProjectFile(id, file))}
        />
      ) : !page.data ? (
        <PiecesComing />
      ) : (
        <EmptyState title={t`It tells nothing to the agents yet`}>
          <p>{t`With a CLAUDE.md or an AGENTS.md at its top, every task starts knowing how you work here. You can ask for it as a task.`}</p>
        </EmptyState>
      )}
    </main>
  );
}
