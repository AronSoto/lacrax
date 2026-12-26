import type { Ai, Model, Prompt } from '@lacrax/lib/api';
import type { T } from '@lacrax/lib/i18n';
import { type AiInfo, aiNames, canWork } from './ais';

// Until Claude Code tells its own. Codex chooses for itself when it is asked for none.
const KNOWN: Record<Ai, Model[]> = {
  claude: ['Opus', 'Sonnet', 'Haiku'].map((name) => ({
    id: name.toLowerCase(),
    name,
    note: '',
    efforts: ['low', 'medium', 'high'],
    default_effort: 'medium',
  })),
  codex: [],
};

const notes = (t: T): Record<string, string> => ({
  opus: t`For long or difficult work`,
  sonnet: t`A balance between quality and usage`,
  haiku: t`The fastest, for simple tasks`,
  fable: t`For the hardest and longest work`,
  'gpt-6-luna': t`Fast and affordable, for easier tasks`,
  'gpt-5.6-luna': t`The one before, for simpler tasks`,
});

// The models to choose from, each with what it is good for.
export const modelsOf = (t: T, { id, account }: AiInfo): Model[] =>
  (account?.models.length ? account.models : KNOWN[id]).map((m) => ({
    ...m,
    note: notes(t)[m.id] ?? m.note,
  }));

interface Effort {
  id: string;
  name: string;
  // What it is good for, or what it costs.
  note: string;
}

// How hard a model tries. Each AI calls it by the name of its own app, and so each of its steps.
export const effortWord = (t: T, ai: Ai) => ({ claude: t`Effort`, codex: t`Reasoning` })[ai];

const scales = (t: T): Record<Ai, Effort[]> => ({
  claude: [
    { id: 'low', name: t`Low`, note: t`For quick things.` },
    { id: 'medium', name: t`Medium`, note: t`For every day.` },
    { id: 'high', name: t`High`, note: t`When it matters to check it well.` },
    { id: 'xhigh', name: t`Extra`, note: t`It thinks more, and uses more of your plan.` },
    { id: 'max', name: t`Max`, note: t`For the most difficult. It uses much more of your plan.` },
  ],
  codex: [
    { id: 'minimal', name: t`Minimal`, note: t`It answers almost without reasoning.` },
    { id: 'low', name: t.id('effort.light')`Light`, note: t`It answers soon and reasons little.` },
    { id: 'medium', name: t`Medium`, note: t`For every day.` },
    { id: 'high', name: t`High`, note: t`It reasons more, for complex problems.` },
    { id: 'xhigh', name: t`Extra high`, note: t`It reasons more, and uses more of your plan.` },
    { id: 'max', name: t`Max`, note: t`All it can reason. It uses much more of your plan.` },
    {
      id: 'ultra',
      name: t`Ultra`,
      note: t`Several helpers at once. It uses your plan the fastest.`,
    },
  ],
});

const modelOf = (t: T, ai: AiInfo, model: string) => modelsOf(t, ai).find((m) => m.id === model);

// Only the ones this model takes.
export function effortsOf(t: T, ai: AiInfo, model: string) {
  const taken = modelOf(t, ai, model)?.efforts ?? [];
  return scales(t)[ai.id].filter((x) => taken.includes(x.id));
}

// The one it will work with: what was chosen or, without that, the one its app starts with.
export function effortOf(t: T, ai: AiInfo, model: string, effort: string): Effort | undefined {
  const all = effortsOf(t, ai, model);
  const start = modelOf(t, ai, model)?.default_effort;
  return all.find((x) => x.id === effort) ?? all.find((x) => x.id === start) ?? all[0];
}

// In a word, for where the model is already said. One that takes none has nothing to say.
export function effortNameOf(t: T, ais: AiInfo[], by: Choice) {
  const ai = ais.find((x) => x.id === by.ai);
  return ai && effortOf(t, ai, by.model, by.effort)?.name;
}

// Another model may not take the effort of the one before.
export const effortFor = (t: T, ai: AiInfo, model: string, effort: string) =>
  effortsOf(t, ai, model).some(({ id }) => id === effort) ? effort : '';

export interface Choice {
  ai: Ai;
  model: string;
  effort: string;
}

// What a task would be done with by that AI: what the settings say, or the first of its models.
export function choiceFor(t: T, ai: AiInfo, settings: Choice): Choice {
  if (settings.ai === ai.id) return { ai: ai.id, model: settings.model, effort: settings.effort };
  return { ai: ai.id, model: modelsOf(t, ai)[0]?.id ?? '', effort: '' };
}

// The one of the settings, unless it cannot work and another one can.
export function firstChoice(t: T, ais: AiInfo[], settings: Choice): Choice {
  const chosen = ais.find((ai) => ai.id === settings.ai);
  const ready = chosen && canWork(chosen) ? chosen : (ais.find(canWork) ?? chosen);
  return ready ? choiceFor(t, ready, settings) : settings;
}

// "Opus 5.6 Medium": the model and how hard it tries, by the names of its account.
export function worksWith(t: T, ais: AiInfo[], by: Pick<Prompt, 'ai' | 'model' | 'effort'>) {
  const ai = ais.find((x) => x.id === by.ai);
  if (!ai) return aiNames[by.ai];
  const model = modelsOf(t, ai).find((m) => m.id === by.model)?.name ?? by.model;
  const effort = effortOf(t, ai, by.model, by.effort)?.name;
  return [model || aiNames[by.ai], effort].filter(Boolean).join(' ');
}
