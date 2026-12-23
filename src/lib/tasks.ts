import type { Message, Prompt, Status, Task } from './api';

export const MODELS = [
  { id: 'opus', name: 'Opus', note: 'Para trabajos largos o difíciles' },
  { id: 'sonnet', name: 'Sonnet', note: 'Equilibrio entre calidad y consumo' },
  { id: 'haiku', name: 'Haiku', note: 'El más rápido, para tareas simples' },
];

export const EFFORTS = [
  ['', 'Esfuerzo normal'],
  ['low', 'Esfuerzo bajo'],
  ['medium', 'Esfuerzo medio'],
  ['high', 'Esfuerzo alto'],
] as const;

export const PERMISSION_MODES = [
  ['default', 'Pedir permiso'],
  ['acceptEdits', 'Aceptar ediciones'],
  ['plan', 'Solo planificar'],
] as const;

export const STATUS_LABELS: Record<Status, string> = {
  queued: 'En espera',
  running: 'En curso',
  permission: 'Permiso',
  question: 'Pregunta',
  review: 'Revisión',
  stopped: 'Detenida',
  done: 'Terminada',
  cancelled: 'Cancelada',
};

export const THEME_LABELS = { dark: 'oscuro', light: 'claro' };

export const needsYou = (t: Task) =>
  ['permission', 'question', 'review', 'stopped'].includes(t.status);

export const isActive = (t: Task) => ['queued', 'running', 'permission'].includes(t.status);

export const isClosed = (t: Task) => t.status === 'done' || t.status === 'cancelled';

export const emptyPrompt = (o: Pick<Prompt, 'model' | 'effort' | 'permissions'>): Prompt => ({
  text: '',
  images: [],
  model: o.model,
  effort: o.effort,
  permissions: o.permissions,
});

// "claude-haiku-4-5-20251001" becomes "Haiku 4.5".
export function modelName(t: Task) {
  const p = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(t.actual_model);
  if (p) return `${p[1]![0]!.toUpperCase()}${p[1]!.slice(1)} ${p[2]}${p[3] ? '.' + p[3] : ''}`;
  return MODELS.find((m) => m.id === t.model)?.name ?? (t.actual_model || 'Predeterminado');
}

const PRESENT_TENSE: Record<string, string> = {
  Leyó: 'Lee',
  Editó: 'Edita',
  Escribió: 'Escribe',
  Ejecutó: 'Ejecuta',
  Buscó: 'Busca',
  Abrió: 'Abre',
  Delegó: 'Delega',
  Usó: 'Usa',
  Propuso: 'Propone',
};

export const wasDenied = (x: Message) =>
  x.error && /^(La persona negó|Nadie respondió)/.test(x.result);

// Present tense while it runs, past once done. A denied action never happened: it was asked.
export const verbFor = (x: Message) =>
  wasDenied(x) ? 'Pidió' : x.live ? (PRESENT_TENSE[x.verb] ?? x.verb) : x.verb;
