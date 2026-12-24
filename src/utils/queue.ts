import type { Task } from '@lacrax/lib/api';
import { isActive, isClosed, needsYou } from './tasks';

export type ViewName = 'inbox' | 'history' | 'ais';

export interface Group {
  id: 'waiting' | 'working' | 'today' | 'closed';
  tasks: Task[];
}

const oldest = (a: Task, b: Task) => a.since - b.since;
const newest = (a: Task, b: Task) => b.since - a.since;

// The list on the left, in the order it is worth looking at. A group with nothing is not there.
export function queue(tasks: Task[], view: ViewName, now = new Date()): Group[] {
  const closed = tasks.filter(isClosed).sort(newest);
  const today = new Date(now).setHours(0, 0, 0, 0);
  const groups: Group[] =
    view === 'history'
      ? [{ id: 'closed', tasks: closed }]
      : [
          // A pending permission is active and needs the person: here it waits.
          { id: 'waiting', tasks: tasks.filter(needsYou).sort(oldest) },
          { id: 'working', tasks: tasks.filter((x) => isActive(x) && !needsYou(x)).sort(oldest) },
          { id: 'today', tasks: closed.filter((x) => x.since >= today) },
        ];
  return groups.filter((group) => group.tasks.length);
}
