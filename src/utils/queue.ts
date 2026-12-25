import type { Task } from '@lacrax/lib/api';
import { isActive, isChat, isClosed, needsYou } from './tasks';

// "home" is where Lacrax begins, and "chat", one of them with the whole sheet for it.
export type ViewName = 'home' | 'chat' | 'inbox' | 'history' | 'ais' | 'agent' | 'project';

export interface Group {
  id: 'waiting' | 'working' | 'today' | 'closed' | 'chats';
  tasks: Task[];
}

// Those of an agent or of a project, in its page. In any other place, all of them.
export const tasksOf = (tasks: Task[], { view, place }: { view: ViewName; place: string }) =>
  view === 'agent' || view === 'project' ? tasks.filter((x) => x[view] === place) : tasks;

const oldest = (a: Task, b: Task) => a.since - b.since;
const newest = (a: Task, b: Task) => b.since - a.since;

// The last one that said something goes first.
export const chatsOf = (tasks: Task[]) => tasks.filter(isChat).sort(newest);

// What was closed before `cleared` is only in the history, and so is what was thrown away.
export function queue(tasks: Task[], view: ViewName, cleared = 0, now = new Date()): Group[] {
  if (view === 'home' || view === 'chat') return [];
  const closed = tasks.filter(isClosed).sort(newest);
  const today = Math.max(cleared, new Date(now).setHours(0, 0, 0, 0));
  const groups: Group[] =
    view === 'history'
      ? [
          { id: 'closed', tasks: closed },
          { id: 'chats', tasks: chatsOf(tasks) },
        ]
      : [
          // A pending permission is active and needs the person: here it waits.
          { id: 'waiting', tasks: tasks.filter(needsYou).sort(oldest) },
          { id: 'working', tasks: tasks.filter((x) => isActive(x) && !needsYou(x)).sort(oldest) },
          view === 'inbox' || view === 'ais'
            ? { id: 'today', tasks: closed.filter((x) => x.since >= today && !x.discarded) }
            : { id: 'closed', tasks: closed },
        ];
  return groups.filter((group) => group.tasks.length);
}
