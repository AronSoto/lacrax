import type { Task } from '@lacrax/lib/api';
import { isActive, isChat, isClosed, needsYou } from './tasks';

// "home" is where Lacrax begins, and "task", one of them, or a chat, with the whole sheet for it.
export type ViewName = 'home' | 'task' | 'chats' | 'ais' | 'agent' | 'project';

export interface Group {
  id: 'waiting' | 'working' | 'closed';
  tasks: Task[];
}

const oldest = (a: Task, b: Task) => a.since - b.since;
const newest = (a: Task, b: Task) => b.since - a.since;

// The last one that said something goes first.
export const chatsOf = (tasks: Task[]) => tasks.filter(isChat).sort(newest);

// Those that fit in the sidebar. One that waits or works is always there, however old it is.
export function lastChats(chats: Task[], most: number) {
  const stays = (x: Task) => needsYou(x) || isActive(x);
  const room = Math.max(0, most - chats.filter(stays).length);
  const rest = chats.filter((x) => !stays(x)).slice(0, room);
  return chats.filter((x) => stays(x) || rest.includes(x));
}

// The one that waits longest goes first.
export const waitingOf = (tasks: Task[]) => tasks.filter(needsYou).sort(oldest);

// The tasks of an agent or of a project, in its page.
export function queue(tasks: Task[]): Group[] {
  const groups: Group[] = [
    // A pending permission is active and needs the person: here it waits.
    { id: 'waiting', tasks: waitingOf(tasks) },
    { id: 'working', tasks: tasks.filter((x) => isActive(x) && !needsYou(x)).sort(oldest) },
    { id: 'closed', tasks: tasks.filter(isClosed).sort(newest) },
  ];
  return groups.filter((group) => group.tasks.length);
}

// Those that are seen under their project: all that is alive, the open one, and the last closed.
export function leavesOf(tasks: Task[], open: string | undefined, most: number) {
  const stays = (x: Task) => !isClosed(x) || x.id === open;
  const room = Math.max(0, most - tasks.filter(stays).length);
  const last = tasks
    .filter((x) => !stays(x))
    .sort(newest)
    .slice(0, room);
  // By when they were asked for: one that changes does not move from under the mouse.
  return [...tasks.filter(stays), ...last].sort((a, b) => b.created_at - a.created_at);
}
