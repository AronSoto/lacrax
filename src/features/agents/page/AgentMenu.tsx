import { useT } from '@verbaly/react';
import { Ellipsis, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Option } from '@lacrax/components/ui/Option';
import { Popover } from '@lacrax/components/ui/Popover';
import type { Agent } from '@lacrax/lib/api';
import { DeleteAgentDialog } from './DeleteAgentDialog';
import styles from './AgentMenu.module.css';

// What is not needed every time.
export function AgentMenu({ agent }: { agent: Agent }) {
  const t = useT();
  const [isDeleting, setDeleting] = useState(false);
  const more = t`More about this agent`;
  return (
    <>
      <Popover
        name={more}
        side="end"
        className={styles.panel}
        button={(opens) => (
          <IconButton name={more} {...opens}>
            <Ellipsis size={16} />
          </IconButton>
        )}
      >
        {(close) => (
          <Option
            onClick={() => {
              close();
              setDeleting(true);
            }}
          >
            <Trash2 size={16} aria-hidden />
            {agent.is_draft ? t`Discard the agent…` : t`Delete the agent…`}
          </Option>
        )}
      </Popover>
      {isDeleting && <DeleteAgentDialog agent={agent} onClose={() => setDeleting(false)} />}
    </>
  );
}
