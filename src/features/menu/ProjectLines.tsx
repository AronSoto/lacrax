import { useT } from '@verbaly/react';
import {
  CircleMinus,
  CodeXml,
  ExternalLink,
  FolderOpen,
  MessageCircle,
  PanelRight,
} from 'lucide-react';
import { type OpenMenu, useApp } from '@lacrax/state/context';
import { useLoad } from '@lacrax/hooks/useLoad';
import { api, type Project } from '@lacrax/lib/api';
import { editorName } from '@lacrax/utils/editors';
import { Lines } from './Lines';
import { useActions } from './useActions';

export function ProjectLines({
  project,
  menu,
  close,
  onRemove,
}: {
  project: Project;
  menu: OpenMenu;
  close: () => void;
  onRemove: () => void;
}) {
  const app = useApp();
  const t = useT();
  const { rename, pin } = useActions(menu);
  const { id } = project;
  const editor = editorName(app.settings);
  const { data: repos, error } = useLoad('repos', api.projectRepos, 'every');
  const repo = repos?.find((r) => r.project === id)?.repo;
  return (
    <Lines
      close={close}
      groups={[
        [
          { icon: MessageCircle, text: t`New task here`, run: () => app.openPlace('project', id) },
          {
            icon: PanelRight,
            text: t`See its details`,
            run: () => app.openPlace('project', id, true),
          },
        ],
        [
          {
            icon: CodeXml,
            text: t`Open in ${editor}`,
            run: () => app.run(() => api.openProject(id)),
          },
          {
            icon: FolderOpen,
            text: t`Open the folder`,
            run: () => app.run(() => api.openProjectFolder(id)),
          },
          {
            icon: ExternalLink,
            text: t`See on GitHub`,
            // Always there and as tall: coming late, it would move the rest under the mouse.
            note: repo || (repo === '' || error ? t`It lives only on this PC` : t`Looking for it…`),
            isOff: !repo,
            run: () => app.run(() => api.openLink(`https://github.com/${repo}`)),
          },
        ],
        [rename(t`Change its name`), pin(project.is_pinned)],
        [{ icon: CircleMinus, text: t`Remove from Lacrax…`, run: onRemove, loses: true }],
      ]}
    />
  );
}
