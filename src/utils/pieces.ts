import type { Ai, Made, Piece, PieceKind, Stage } from '@lacrax/lib/api';
import type { T } from '@lacrax/lib/i18n';
import { aiNames } from './ais';

// They are plugins of Claude Code: another AI does not run everything that is in them.
const LEFT_OUT: Record<Ai, PieceKind[]> = { claude: [], codex: ['hook', 'helper'] };

// One that the person turned off does not run with anybody.
export const isLeftOut = (ai: Ai, { kind, is_on }: Piece) => is_on && LEFT_OUT[ai].includes(kind);

// The same in words: short to choose, and whole where there is room for it.
export function leftOut(t: T, ai: Ai, pieces: Piece[]) {
  const kinds = new Set(pieces.filter((piece) => isLeftOut(ai, piece)).map((piece) => piece.kind));
  const name = aiNames[ai];
  if (kinds.has('hook') && kinds.has('helper'))
    return {
      short: t`Without its hooks or its helpers`,
      whole: t`With ${name}, its hooks and its helpers do not run.`,
    };
  if (kinds.has('hook'))
    return { short: t`Without its hooks`, whole: t`With ${name}, its hooks do not run.` };
  if (kinds.has('helper'))
    return { short: t`Without its helpers`, whole: t`With ${name}, its helpers do not run.` };
  return undefined;
}

export const kindNames = (t: T): Record<PieceKind, string> => ({
  instructions: t`Instructions`,
  rule: t`Rules`,
  skill: t`Skills`,
  helper: t`Helpers`,
  hook: t`Hooks`,
  server: t`Connections`,
});

const moments = (t: T): Record<string, string> => ({
  SessionStart: t`When it starts`,
  UserPromptSubmit: t`When it gets a message of yours`,
  PreToolUse: t`Before an action`,
  PostToolUse: t`After an action`,
  PostToolUseFailure: t`After an action that fails`,
  SubagentStop: t`When one of its helpers ends`,
  PreCompact: t`Before it sums up a long conversation`,
  Stop: t`Before it says that it finished`,
  SessionEnd: t`When it ends`,
});

// When a hook runs. A project can have some that Lacrax does not know: those, by their name.
export function whenRuns(t: T, { when, tools }: Pick<Piece, 'when' | 'tools'>) {
  const moment = moments(t)[when] ?? when;
  return tools ? `${moment} (${tools.replaceAll('|', ', ')})` : moment;
}

// What whoever builds it is with. Of what is new, it is told what it will be for.
export function stageWords(t: T, stage: Stage, isDraft: boolean) {
  if (stage === 'thinking')
    return isDraft ? t`Thinking how it should work` : t`Thinking of the change`;
  if (stage === 'checking') return t`Checking that nothing acts without asking you`;
  const words: Record<PieceKind, string> = {
    instructions: t`Writing how it works`,
    rule: t`Writing how it works`,
    skill: t`Preparing what it knows how to do`,
    helper: t`Preparing its helpers`,
    hook: t`Preparing what runs on its own`,
    server: t`Preparing its connections`,
  };
  return words[stage.writing];
}

// One thing it did: the verb, and what.
export function madeWords(t: T, { kind, name, is_gone }: Made): [string, string] {
  const what = name || t`how it works`;
  if (is_gone) return [t`Took away`, what];
  if (!kind) return [t`Named it`, what];
  return [kind === 'instructions' ? t`Wrote` : t`Prepared`, what];
}

// How it works, line by line, in its order. A title says nothing, and an example is only named.
export function sentencesOf(text: string) {
  const lines: string[] = [];
  let [isOpen, inCode, hasMore] = [false, false, false];
  for (const line of text.split('\n')) {
    const isFence = line.trim().startsWith('```');
    if (isFence) inCode = !inCode;
    hasMore ||= inCode;
    const listed = /^\s*(?:[-*+]|\d+[.)])\s+(.+)/.exec(line)?.[1];
    if (inCode || isFence || !line.trim() || /^\s*#/.test(line)) isOpen = false;
    else if (!listed && isOpen) lines.push(`${lines.pop()} ${line.trim()}`);
    else {
      lines.push(listed ?? line.trim());
      isOpen = true;
    }
  }
  return { lines, hasMore };
}

// What a proposal changes, with a line around it to know where. The rest is only named.
export function nearChanges(lines: string) {
  const all = lines.split('\n');
  const isChange = (line?: string) => line?.startsWith('+') || line?.startsWith('-');
  const isNear = (i: number) => [i - 1, i, i + 1].some((k) => isChange(all[k]));
  return all.flatMap((line, i) => {
    if (isNear(i)) return [line];
    return i > 0 && isNear(i - 1) ? ['…'] : [];
  });
}

const LONGEST = { instructions: 200, skill: 500 };
const linesOf = (text: string) => text.split('\n').length;

// How it follows the guide of Anthropic for the plugins of Claude Code.
export function guideOf(t: T, pieces: Piece[]) {
  const of = (kind: PieceKind) => pieces.filter((p) => p.kind === kind);
  const [skills, hooks] = [of('skill'), of('hook')];
  const lines = linesOf(of('instructions')[0]?.text ?? '');
  const isShort = lines <= LONGEST.instructions;
  const long = skills.filter((s) => linesOf(s.text) > LONGEST.skill).length;
  return [
    {
      isGood: isShort,
      text: isShort
        ? t`Short instructions: {${lines} | one: # line | other: # lines}, and 200 is the most it should have`
        : t`Its instructions are long: ${lines} lines, and 200 is the most it should have`,
    },
    {
      isGood: !long,
      text: long
        ? t`{${long} | one: # skill is | other: # skills are} too long: more than 500 lines`
        : skills.length
          ? t`{${skills.length} | one: # skill, that says | other: # skills, and each one says} when to use it`
          : t`No skills: all it knows is in its instructions`,
    },
    {
      isGood: true,
      text: hooks.length
        ? t`{${hooks.length} | one: # hook, approved | other: # hooks, approved} by you`
        : t`No hooks: nothing runs on its own`,
    },
  ];
}
