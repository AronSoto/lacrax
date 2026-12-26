import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { AiState } from '@lacrax/utils/usage';

const media = Object.assign(new EventTarget(), { matches: false });
let surface: HTMLCanvasElement;
let pictures = 0;
let flat = 0;
let card = true;

// Stands in for the graphics card: it takes any call, and says yes to every question.
const webgl = new Proxy(
  {},
  {
    get: (_, name) => () => {
      if (name === 'drawArrays') pictures++;
      return name === 'isContextLost' ? !card : 1;
    },
  },
);
const plain = new Proxy(
  {},
  {
    get: (_, name) => () => {
      if (name === 'arc') flat++;
    },
    set: () => true,
  },
);

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame'] });
  vi.stubGlobal('matchMedia', () => media);
  Object.assign(media, { matches: false });
  card = true;
  pictures = flat = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open(state: AiState, withCard = true) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    (kind: string) => (kind === '2d' ? plain : withCard ? webgl : null) as never,
  );
  // The surface is the first canvas that the module makes.
  const create = vi.spyOn(document, 'createElement');
  const { showOrb } = await import('./orbs');
  surface = create.mock.results[0]!.value as HTMLCanvasElement;
  create.mockRestore();
  const show = (size: number) =>
    showOrb({ canvas: document.createElement('canvas'), ai: 'claude', state, size });
  return Object.assign(show(16), { show });
}

test('a sphere at rest is drawn once, and then asks the machine for nothing', async () => {
  await open('rest');
  expect(pictures).toBe(1);
  vi.advanceTimersByTime(5000);
  expect(pictures).toBe(1);
  expect(vi.getTimerCount()).toBe(0);
});

test('the equal ones share a picture, as in a history of hundreds of tasks', async () => {
  const { show } = await open('rest');
  for (let i = 0; i < 300; i++) show(16);
  expect(pictures).toBe(1);
  show(20);
  expect(pictures).toBe(2);
});

test('it turns while its agent works, some 20 pictures a second, and stops with it', async () => {
  const stop = await open('working');
  vi.advanceTimersByTime(2000);
  expect(pictures).toBeGreaterThan(30);
  expect(pictures).toBeLessThan(45);
  stop();
  vi.advanceTimersByTime(200);
  const drawn = pictures;
  vi.advanceTimersByTime(2000);
  expect(pictures).toBe(drawn);
  expect(vi.getTimerCount()).toBe(0);
});

test('with the animations of Windows turned off it stays still, also if they change', async () => {
  media.matches = true;
  await open('working');
  vi.advanceTimersByTime(2000);
  expect(pictures).toBe(1);
  media.matches = false;
  media.dispatchEvent(new Event('change'));
  vi.advanceTimersByTime(1000);
  expect(pictures).toBeGreaterThan(10);
});

test('when the graphics card restarts it keeps its picture, and is drawn again after', async () => {
  await open('rest');
  card = false;
  surface.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  dispatchEvent(new Event('resize'));
  expect([pictures, flat]).toEqual([1, 0]);
  card = true;
  surface.dispatchEvent(new Event('webglcontextrestored'));
  expect(pictures).toBe(2);
});

test('with no graphics card it is a plain circle', async () => {
  await open('rest', false);
  expect([pictures, flat]).toEqual([0, 1]);
});
