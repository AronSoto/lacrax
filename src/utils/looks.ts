// What a face is drawn from: a word that never changes and, behind it, what the person chose.
export const PARTS = ['hair', 'glasses', 'beard'] as const;
export type Part = (typeof PARTS)[number];
// Which one of each. Zero is none.
export type Parts = Record<Part, number>;

export function readFace(face: string) {
  const [seed = '', ...chosen] = face.split(' ');
  const parts: Partial<Parts> = {};
  for (const one of chosen) {
    const [part, n] = one.split('=');
    if (PARTS.includes(part as Part)) parts[part as Part] = Number(n) || 0;
  }
  return { seed, parts };
}

export const writeFace = (seed: string, parts: Parts) =>
  [seed, ...PARTS.map((part) => `${part}=${parts[part]}`)].join(' ');

const MANY = 12;
// Those that are offered at once. The first ones begin with the one it has.
export const offeredFaces = (id: string, now: string, page: number) =>
  Array.from({ length: MANY }, (_, i) => (page || i ? `${id}-${page * MANY + i}` : now));
