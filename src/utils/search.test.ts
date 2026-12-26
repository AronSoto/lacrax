import { expect, test } from 'vitest';
import { searchIn } from './search';

const names = (all: { name: string; kind: string }[], query: string) =>
  searchIn(all, query).map((x) => x.name);

test('it is found by any of its words, in any order and with no accents', () => {
  const all = [
    { name: 'Sección de precios', kind: 'In progress' },
    { name: 'Fechas', kind: 'Done' },
  ];
  expect(names(all, 'precios seccion')).toEqual(['Sección de precios']);
  expect(names(all, 'DONE')).toEqual(['Fechas']);
  expect(names(all, 'precios done')).toEqual([]);
  expect(names(all, '  ')).toEqual(['Sección de precios', 'Fechas']);
});

test('of many, only the first ones', () => {
  const all = Array.from({ length: 50 }, (_, i) => ({ name: `Task ${i}`, kind: 'Done' }));
  expect(names(all, 'task')).toHaveLength(40);
});
