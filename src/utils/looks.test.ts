import { expect, test } from 'vitest';
import { offeredFaces, readFace, writeFace } from './looks';

test('a face reads back as it was written, and one of before is only its word', () => {
  const parts = { hair: 12, glasses: 0, beard: 2 };
  expect(readFace(writeFace('mara', parts))).toEqual({ seed: 'mara', parts });
  expect(readFace('mara')).toEqual({ seed: 'mara', parts: {} });
  expect(readFace('mara hair=x hat=3')).toEqual({ seed: 'mara', parts: { hair: 0 } });
});

test('the face it has is the first one that is offered, and no other is repeated', () => {
  const all = [0, 1, 2].flatMap((page) => offeredFaces('mara', 'own', page));
  expect(all[0]).toBe('own');
  expect(new Set(all).size).toBe(36);
});
