import { useT } from '@verbaly/react';
import { Check, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Button } from '@lacrax/components/ui/Button';
import { Popover } from '@lacrax/components/ui/Popover';
import type { Piece } from '@lacrax/lib/api';
import { guideOf } from '@lacrax/utils/pieces';
import styles from './GuideMenu.module.css';

// Whether it is how Anthropic says that a plugin should be, and in what.
export function GuideMenu({ pieces }: { pieces: Piece[] }) {
  const t = useT();
  const checks = guideOf(t, pieces);
  const isGood = checks.every((x) => x.isGood);
  const name = isGood ? t`Follows the guide` : t`Something is not as in the guide`;
  const Icon = isGood ? ShieldCheck : TriangleAlert;
  return (
    <Popover
      name={name}
      className={styles.panel}
      button={(opens) => (
        <Button variant="quiet" {...opens}>
          <Icon size={15} className={isGood ? 'muted' : 'amber'} aria-hidden />
          {name}
        </Button>
      )}
    >
      <h3>{t`The guide of Anthropic`}</h3>
      <ul>
        {checks.map((x) => (
          <li key={x.text}>
            {x.isGood ? (
              <Check size={14} className="green" aria-hidden />
            ) : (
              <TriangleAlert size={14} className="amber" aria-hidden />
            )}
            {x.text}
          </li>
        ))}
      </ul>
      <p className="muted">{t`It is a plugin of Claude Code. Lacrax looks at it again each time it changes.`}</p>
    </Popover>
  );
}
