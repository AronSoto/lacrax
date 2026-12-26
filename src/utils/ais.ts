import type { Account, Ai, Limit, ProgramInfo } from '@lacrax/lib/api';
import type { Problem } from './problems';

// Everything the window knows of one AI.
export interface AiInfo {
  id: Ai;
  // Its program on this PC. Nothing while it is looked for.
  program: ProgramInfo | null;
  // As it last said it: also of the last time Lacrax was open.
  account: Account | null;
  limits: Limit[];
  // Asking it for its account takes a few seconds.
  checking: boolean;
  // Bringing a newer version of its program takes longer.
  updating: boolean;
  // It has not brought one in a while, and it can.
  isOld: boolean;
  error: Problem | null;
  refresh: () => Promise<void>;
  // Looks for its program again.
  find: () => void;
  update: () => Promise<void>;
}

export const aiNames: Record<Ai, string> = { claude: 'Claude', codex: 'Codex' };
// The program that does the work, which is what is installed.
export const programNames: Record<Ai, string> = { claude: 'Claude Code', codex: 'Codex' };

// In days. They bring a version almost every day, and new models only come with one.
export const OLD = 14;

export const isHere = ({ program, account }: AiInfo) => (program ? !program.error : !!account);

// It can take a task right now.
export const canWork = (ai: AiInfo) => isHere(ai) && ai.account?.signed_in !== false;

// Each one is always there, also when it is not on this PC.
export const aiOf = (ais: AiInfo[], id: Ai) => ais.find((ai) => ai.id === id) ?? ais[0]!;

// Those to choose from. The one that is chosen stays, although it cannot work now.
export const offeredAis = (ais: AiInfo[], own: AiInfo) =>
  ais.filter((ai) => ai === own || canWork(ai));

// Those the person has. With none, the first one says what is missing.
export function ownAis(ais: AiInfo[]) {
  const here = ais.filter(isHere);
  return here.length ? here : ais.slice(0, 1);
}
