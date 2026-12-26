import { useT } from '@verbaly/react';
import { Plus } from 'lucide-react';
import { useApp } from '@lacrax/state/context';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { pinnedFirst } from '@lacrax/utils/lists';
import { isChat, needsYou } from '@lacrax/utils/tasks';
import { ProjectBranch } from './ProjectBranch';
import { Section } from './Section';

// Where they work: each project, with its tasks under it.
export function ProjectSection() {
  const app = useApp();
  const t = useT();
  return (
    <Section
      id="projects"
      name={t`Projects`}
      waits={app.tasks.some((task) => !isChat(task) && needsYou(task))}
      none={!app.projects.length && t`No projects yet.`}
      action={
        <IconButton name={t`Add project`} onClick={() => void app.addProject()}>
          <Plus size={16} />
        </IconButton>
      }
    >
      {pinnedFirst(app.projects).map((project) => (
        <ProjectBranch key={project.id} project={project} />
      ))}
    </Section>
  );
}
