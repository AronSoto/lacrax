import { useT } from '@verbaly/react';
import { FileText } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@lacrax/state/context';
import { Aside } from '@lacrax/components/page/Aside';
import { PieceList, PieceText } from '@lacrax/components/page/Pieces';
import { Button } from '@lacrax/components/ui/Button';
import { Lines, Skeleton } from '@lacrax/components/ui/Skeleton';
import { type Agent, type AgentPage, api, type Piece } from '@lacrax/lib/api';
import { agentName } from '@lacrax/utils/agents';
import { aiNames } from '@lacrax/utils/ais';
import { isLeftOut } from '@lacrax/utils/pieces';
import { AgentOptions } from './AgentOptions';
import { AgentSheet, type Look } from './AgentSheet';
import { GuideMenu } from './GuideMenu';
import styles from './AgentPanel.module.css';

// How an agent is, next to the conversation where it is built. Its files are read right here.
export function AgentPanel({
  agent,
  page,
  onClose,
}: {
  agent: Agent;
  // Nothing: it is still being read.
  page?: AgentPage;
  onClose: () => void;
}) {
  const app = useApp();
  const t = useT();
  const { id, is_draft } = agent;
  // By their file, and not by their place: they may change with this open.
  const [at, go] = useState<'sheet' | 'files' | Pick<Piece, 'file' | 'hook' | 'name'>>('sheet');
  const pieces = page?.pieces ?? [];
  const general = t`How it works`;
  const [ai, whole, name] = [aiNames[agent.ai], aiNames.claude, agentName(t, agent)];
  const idle = {
    has: (piece: Piece) => isLeftOut(agent.ai, piece),
    label: t`Not with ${ai}`,
    note: t`${ai} does not run it. It is back when ${name} works with ${whole}.`,
  };
  const turn = (hook: string, on: boolean) => void app.run(() => api.turnHook(id, hook, on));
  const piece =
    typeof at === 'object' &&
    pieces.find((p) => p.file === at.file && p.hook === at.hook && p.name === at.name);
  if (piece)
    return (
      <Aside title={piece.name || general} onBack={() => go('files')} onClose={onClose}>
        <PieceText
          piece={piece}
          general={general}
          isTitled={false}
          idle={idle}
          // Before it is created it has no files yet: it is read, to know what one says yes to.
          onEdit={is_draft ? undefined : (file) => void app.run(() => api.openAgentFile(id, file))}
          onTurn={is_draft ? undefined : turn}
        />
      </Aside>
    );
  if (at !== 'sheet')
    return (
      <Aside title={t`Its files`} onBack={() => go('sheet')} onClose={onClose}>
        <div className={styles.files}>
          <PieceList
            pieces={pieces}
            general={general}
            idle={idle}
            onChoose={(i) => go(pieces[i]!)}
          />
        </div>
        <GuideMenu pieces={pieces} />
      </Aside>
    );
  const isComing = is_draft && !!agent.builder;
  const look = { name: page?.name ?? agent.name, job: page?.job ?? agent.job, face: agent.face };
  const dress = async (change: Partial<Look>) => {
    // What the person did not touch goes as it was: a name that is still of its AI is not chosen.
    const { name = agent.name, job = agent.job, face = agent.face } = change;
    if (await app.run(() => api.setAgentLook(id, name, job, face), t`Saved.`)) await app.reload();
  };
  return (
    <Aside title={t`How it is`} onClose={onClose}>
      {page ? (
        <AgentSheet
          id={id}
          ai={agent.ai}
          look={look}
          about={page.about}
          works={<AgentOptions agent={agent} pieces={pieces} />}
          pieces={is_draft && !isComing && !pieces.length ? undefined : pieces}
          isComing={isComing}
          onLook={dress}
          onOpen={isComing ? undefined : go}
          onTurn={is_draft ? undefined : turn}
        >
          {!isComing && pieces.length > 0 && (
            <Button className={styles.open} onClick={() => go('files')}>
              <FileText size={16} aria-hidden />
              {t`See its files`}
            </Button>
          )}
        </AgentSheet>
      ) : (
        <Skeleton name={t`Loading…`}>
          <Lines of={6} />
        </Skeleton>
      )}
    </Aside>
  );
}
