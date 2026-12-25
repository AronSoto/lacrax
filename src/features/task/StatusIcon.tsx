import {
  Check,
  CircleQuestionMark,
  CircleSlash,
  Clock,
  Hourglass,
  ListChecks,
  LoaderCircle,
  Lock,
  MessageCircle,
  TriangleAlert,
} from 'lucide-react';
import type { Status } from '@lacrax/lib/api';

const ICONS = {
  queued: [Clock, 'muted'],
  running: [LoaderCircle, 'blue spin'],
  permission: [Lock, 'brand-text'],
  question: [CircleQuestionMark, 'blue'],
  review: [ListChecks, 'green'],
  stopped: [TriangleAlert, 'red'],
  limit: [Hourglass, 'amber'],
  idle: [MessageCircle, 'muted'],
  done: [Check, 'muted'],
  cancelled: [CircleSlash, 'muted'],
} as const;

export function StatusIcon({ status }: { status: Status }) {
  const [Icon, className] = ICONS[status];
  return <Icon size={16} className={className} aria-hidden />;
}
