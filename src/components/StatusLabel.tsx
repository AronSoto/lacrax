import { useT } from '@verbaly/react';
import {
  Check,
  CircleQuestionMark,
  CircleSlash,
  Clock,
  ListChecks,
  LoaderCircle,
  Lock,
  TriangleAlert,
} from 'lucide-react';
import type { Status } from '../lib/api';
import { statusLabels } from '../lib/tasks';

const ICONS = {
  queued: [Clock, 'muted'],
  running: [LoaderCircle, 'blue spin'],
  permission: [Lock, 'brand-text'],
  question: [CircleQuestionMark, 'blue'],
  review: [ListChecks, 'green'],
  stopped: [TriangleAlert, 'red'],
  done: [Check, 'muted'],
  cancelled: [CircleSlash, 'muted'],
} as const;

export function StatusIcon({ status }: { status: Status }) {
  const [Icon, className] = ICONS[status];
  return <Icon size={16} className={className} aria-hidden />;
}

export function StatusLabel({ status }: { status: Status }) {
  const t = useT();
  return (
    <span className="row">
      <StatusIcon status={status} />
      {statusLabels(t)[status]}
    </span>
  );
}
