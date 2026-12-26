import { useT } from '@verbaly/react';
import { CodeXml, FolderOpen } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { PieceList, PieceText } from '@lacrax/components/Pieces';
import { Button } from '@lacrax/components/ui/Button';
import { SidePanel } from '@lacrax/components/ui/SidePanel';
import { Lines, Skeleton } from '@lacrax/components/ui/Skeleton';
import type { useLoad } from '@lacrax/hooks/useLoad';
import { api, type Project, type ProjectPage } from '@lacrax/lib/api';
import { explain } from '@lacrax/utils/problems';
import styles from './ProjectDetails.module.css';

// Where a project is, and what it already tells to whoever works in it. It is read right here.
export function ProjectDetails({
  project: { id, path },
  page: { data, error },
  repo,
  onAsk,
  onClose,
}: {
  project: Project;
  page: ReturnType<typeof useLoad<ProjectPage>>;
  // Empty: it is not on GitHub. Nothing: it is not known.
  repo?: string;
  // Asks for something in the box of the project.
  onAsk: (text: string) => void;
  onClose: () => void;
}) {
  const app = useApp();
  const t = useT();
  const [at, choose] = useState<number>();
  const editor = app.settings.editor === 'cursor' ? 'Cursor' : 'VS Code';
  const pieces = data?.pieces ?? [];
  const piece = at === undefined ? undefined : pieces[at];
  const general = t`What every session should know`;
  const names = { close: t`Close`, onClose };
  if (piece)
    return (
      <SidePanel
        title={piece.name || general}
        back={t`Back`}
        onBack={() => choose(undefined)}
        {...names}
      >
        <PieceText
          piece={piece}
          general={general}
          isTitled={false}
          note={t`It lives in your repository, so it changes with a task and goes through your review.`}
          onEdit={(file) => void app.run(() => api.openProjectFile(id, file))}
        />
      </SidePanel>
    );
  return (
    <SidePanel title={t`Details`} {...names}>
      <div className={styles.details}>
        <section>
          <h3>{t`On your PC`}</h3>
          <p className="code selectable">{path}</p>
          <div className={styles.actions}>
            <Button onClick={() => void app.run(() => api.openProject(id))}>
              <CodeXml size={16} aria-hidden />
              {t`Open in ${editor}`}
            </Button>
            <Button onClick={() => void app.run(() => api.openProjectFolder(id))}>
              <FolderOpen size={16} aria-hidden />
              {t`Open the folder`}
            </Button>
          </div>
        </section>
        {repo !== undefined && (
          <section>
            <h3>{t`On GitHub`}</h3>
            {repo ? (
              <Button
                variant="faint"
                className={styles.repo}
                onClick={() => void app.run(() => api.openLink(`https://github.com/${repo}`))}
              >
                {repo}
              </Button>
            ) : (
              <p>{t`It is not there. It lives only on this PC.`}</p>
            )}
          </section>
        )}
        <section>
          <h3>{t`What whoever works here already knows`}</h3>
          {error ? (
            <p role="alert">{explain(t, error)}</p>
          ) : !data ? (
            <Skeleton name={t`Loading…`}>
              <Lines of={3} />
            </Skeleton>
          ) : pieces.length ? (
            <div className={styles.pieces}>
              <PieceList pieces={pieces} general={general} onChoose={choose} />
            </div>
          ) : (
            <>
              <p>{t`Nothing yet. With a file of instructions, every task starts knowing how you work here.`}</p>
              <div className={styles.actions}>
                <Button
                  onClick={() =>
                    onAsk(t`Write a short AGENTS.md with how to work in this project.`)
                  }
                >
                  {t`Ask for it`}
                </Button>
              </div>
            </>
          )}
        </section>
      </div>
    </SidePanel>
  );
}
