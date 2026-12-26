import type { Prompt } from '@lacrax/lib/api';
import { ModelMenu } from './ModelMenu';
import { PermissionMenu } from './PermissionMenu';

// How it is done: with which model, how hard it tries, and what it can do without asking.
export function HowMenus(props: {
  prompt: Prompt;
  // With no project, what is chosen is for a chat and not for a task.
  inChat?: boolean;
  onChange: (prompt: Prompt) => void;
}) {
  return (
    <>
      <ModelMenu {...props} />
      <PermissionMenu {...props} />
    </>
  );
}
