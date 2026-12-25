import type { Avatar } from '@dicebear/core';
import { PARTS, type Part, type Parts, readFace } from '@lacrax/utils/looks';

// The faces of the agents, drawn on this PC from a word that never changes.
const drawn = new Map<string, string>();

interface Artist {
  draw: (face: string) => Avatar;
  // How many there are of each part.
  many: Parts;
}
let artist: Promise<Artist> | undefined;

const nameOf = (n: number) => `variant${String(n).padStart(2, '0')}`;

// It weighs more than the rest of the window: it only comes when there is an agent to draw.
const bringArtist = async (): Promise<Artist> => {
  const [{ Avatar, Style }, { default: lorelei }] = await Promise.all([
    import('@dicebear/core'),
    import('@dicebear/styles/lorelei.json'),
  ]);
  const style = new Style(lorelei);
  const count = (part: Part) => Object.keys(lorelei.components[part].variants).length;
  return {
    many: { hair: count('hair'), glasses: count('glasses'), beard: count('beard') },
    draw: (face) => {
      const { seed, parts } = readFace(face);
      // Its AI gives it a name later, and a beard would not go with half of them.
      const how: Record<string, unknown> = { seed, beardProbability: 0 };
      for (const part of PARTS) {
        const n = parts[part];
        if (n === undefined) continue;
        if (n) how[`${part}Variant`] = [nameOf(n)];
        if (part !== 'hair') how[`${part}Probability`] = n ? 100 : 0;
      }
      return new Avatar(style, how);
    },
  };
};

export const knownFace = (face: string) => drawn.get(face);

export async function drawFace(face: string) {
  artist ??= bringArtist();
  const picture = drawn.get(face) ?? (await artist).draw(face).toDataUri();
  drawn.set(face, picture);
  return picture;
}

// What a face has of each part, also when nobody chose it, and how many there are to choose from.
export async function partsOf(face: string): Promise<{ parts: Parts; many: Parts }> {
  artist ??= bringArtist();
  const { draw, many } = await artist;
  const { options } = draw(face).toJSON() as { options: Record<string, unknown> };
  const which = (part: Part) => Number(/\d+$/.exec(String(options[`${part}Variant`]))?.[0] ?? 0);
  return { many, parts: { hair: which('hair'), glasses: which('glasses'), beard: which('beard') } };
}
