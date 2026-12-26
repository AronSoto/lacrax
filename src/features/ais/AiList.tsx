import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { AiOrb } from '@lacrax/components/who/AiOrb';
import { Meter } from '@lacrax/components/ui/Meter';
import { Option } from '@lacrax/components/ui/Option';
import { Bone } from '@lacrax/components/ui/Skeleton';
import { useNow } from '@lacrax/hooks/useNow';
import { type AiInfo, aiNames } from '@lacrax/utils/ais';
import { aiState, standingOf } from '@lacrax/utils/usage';
import styles from './AiList.module.css';

// One place to press at the foot of the sidebar, since all of them lead to the same page.
export function AiList({ ais }: { ais: AiInfo[] }) {
  const app = useApp();
  return (
    <Option
      className={styles.list}
      aria-current={app.view === 'ais'}
      onClick={() => app.showView('ais')}
    >
      {ais.map((ai) => (
        <Row key={ai.id} ai={ai} />
      ))}
    </Option>
  );
}

function Row({ ai }: { ai: AiInfo }) {
  const app = useApp();
  const t = useT();
  const now = useNow(60000);
  const { used, words, tone } = standingOf(t, ai, now);
  const name = aiNames[ai.id];
  // The first time ever, before its account answers.
  const isComing = !ai.account && ai.checking;
  return (
    <span className={styles.row} data-tip={app.folded ? `${name}: ${words}` : undefined}>
      <AiOrb ai={ai.id} state={aiState(ai, app.tasks, now)} />
      <span className="grow label">{name}</span>
      {isComing ? <Bone width={62} /> : <span className={tone}>{words}</span>}
      {(isComing || used !== undefined) && (
        <span>
          <Meter name={t`How much of ${name} is used`} used={used ?? 0} />
        </span>
      )}
    </span>
  );
}
