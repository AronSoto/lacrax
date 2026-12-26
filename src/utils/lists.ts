import type { Task } from '@lacrax/lib/api';
import { isActive, isBlocked, isChat, isClosed, needsYou } from './tasks';

// "home" is where Lacrax begins, and "task", one of them, or a chat, with the whole sheet for it.
export type ViewName = 'home' | 'task' | 'chats' | 'ais' | 'agent' | 'new-agent' | 'project';

const oldest = (a: Task, b: Task) => a.since - b.since;
const newest = (a: Task, b: Task) => b.since - a.since;

// What the person pinned, and then the rest, each part as it was.
export const pinnedFirst = <Row extends { is_pinned: boolean }>(all: Row[]) =>
  [...all].sort((a, b) => +b.is_pinned - +a.is_pinned);

// The last one that said something goes first, after those that are pinned.
export const chatsOf = (tasks: Task[]) => pinnedFirst(tasks.filter(isChat).sort(newest));

// Those that fit in the sidebar. One that waits, works or is pinned is always there, however old.
export function lastChats(chats: Task[], most: number) {
  const stays = (x: Task) => needsYou(x) || isActive(x) || x.is_pinned;
  const room = Math.max(0, most - chats.filter(stays).length);
  const rest = chats.filter((x) => !stays(x)).slice(0, room);
  return chats.filter((x) => stays(x) || rest.includes(x));
}

// The one that waits longest goes first, and before what only ended, whoever cannot go on.
export const waitingOf = (tasks: Task[]) =>
  tasks.filter(needsYou).sort((a, b) => +isBlocked(b) - +isBlocked(a) || oldest(a, b));

// Those of an agent or of a project: what waits, what works, what is open, and the rest.
export function listOf(tasks: Task[]) {
  const rest = tasks.filter((x) => !needsYou(x)).sort(newest);
  const rank = (x: Task) => (isActive(x) ? 0 : isClosed(x) ? 2 : 1);
  return [...waitingOf(tasks), ...rest.sort((a, b) => rank(a) - rank(b))];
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
