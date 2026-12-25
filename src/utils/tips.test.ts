import { expect, test } from 'vitest';
import { saysMore, spotFor } from './tips';

const box = (left: number, top: number, width = 32, height = 32) =>
  ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
const screen = { width: 1000, height: 600 };
const tip = { width: 200, height: 26 };

test('a tip goes under its control, whole, and over it when there is no room', () => {
  expect(spotFor(box(400, 100), tip, screen)).toEqual({ x: 316, y: 138 });
  expect(spotFor(box(4, 100), tip, screen).x).toBe(8);
  expect(spotFor(box(960, 100), tip, screen).x).toBe(792);
  expect(spotFor(box(400, 560), tip, screen).y).toBe(528);
});

test('it only comes out to say what cannot be read already', () => {
  const x = document.createElement('p');
  x.dataset.tip = 'Fix the cart';
  x.textContent = 'Fix the cart';
  expect(saysMore(x)).toBe(false);
  // The same, cut with "…".
  Object.defineProperty(x, 'scrollWidth', { value: 300 });
  expect(saysMore(x)).toBe(true);
  const icon = document.createElement('button');
  icon.dataset.tip = 'Close';
  expect(saysMore(icon)).toBe(true);
});
