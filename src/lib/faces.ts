import type { Avatar } from '@dicebear/core';

// The faces of the agents, drawn on this PC from a word that never changes.
const drawn = new Map<string, string>();
let artist: Promise<(seed: string) => Avatar> | undefined;

// It weighs more than the rest of the window: it only comes when there is an agent to draw.
const bringArtist = async () => {
  const [{ Avatar, Style }, { default: lorelei }] = await Promise.all([
    import('@dicebear/core'),
    import('@dicebear/styles/lorelei.json'),
  ]);
  const style = new Style(lorelei);
  // Its AI gives it a name later, and a beard would not go with half of them.
  return (seed: string) => new Avatar(style, { seed, beardProbability: 0 });
};

export const knownFace = (seed: string) => drawn.get(seed);

export async function drawFace(seed: string) {
  artist ??= bringArtist();
  const face = drawn.get(seed) ?? (await artist)(seed).toDataUri();
  drawn.set(seed, face);
  return face;
}
