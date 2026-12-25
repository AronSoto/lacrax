import { expect, test } from 'vitest';
import { drawFace, partsOf } from './faces';

test('what the person chooses is what is drawn, and the rest of the face stays', async () => {
  const own = await partsOf('mara');
  expect(own.parts.beard).toBe(0);
  expect(own.parts.hair).toBeGreaterThan(0);
  const chosen = await partsOf('mara hair=7 glasses=2 beard=1');
  expect(chosen.parts).toEqual({ hair: 7, glasses: 2, beard: 1 });
  expect((await partsOf('mara hair=7 glasses=0 beard=0')).parts.glasses).toBe(0);
  const { hair, glasses } = own.parts;
  // Written out as it already was, it is the same one
  expect(await drawFace(`mara hair=${hair} glasses=${glasses} beard=0`)).toBe(
    await drawFace('mara'),
  );
});
