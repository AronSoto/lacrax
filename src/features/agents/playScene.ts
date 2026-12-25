import type { Step } from './AgentScene';

const SOFT = 'cubic-bezier(.3, .1, .1, 1)';
const FIRM = 'cubic-bezier(.5, 0, .1, 1)';

type Frames = Keyframe[];
type Times = KeyframeAnimationOptions;
type Stage = {
  part: (name: string) => HTMLElement;
  move: (name: string, frames: Frames, times: Times) => void;
  show: (name: string, delay: number, from?: string, duration?: number) => void;
};

const at = (x: number, y: number) => `translate(${x}px, ${y}px)`;
const between = (from: Element, to: Element) => {
  const [a, b] = [from.getBoundingClientRect(), to.getBoundingClientRect()];
  return [b.x - a.x, b.y - a.y] as const;
};
const pressed: Frames = [
  { transform: 'none' },
  { transform: 'scale(.92)', opacity: 0.8 },
  { transform: 'none' },
];

const scenes: Record<Step, (stage: Stage) => void> = {
  what({ move, show }) {
    show('who', 0);
    for (const i of [0, 1, 2]) {
      const frames = [
        { opacity: 0, transform: at(-46, 0) },
        { opacity: 1, offset: 0.4 },
        { opacity: 1, transform: 'none' },
      ];
      move(`piece${i}`, frames, { delay: 450 + i * 380, duration: 620, easing: FIRM });
    }
  },

  build({ part, move, show }) {
    const typed = [250, 850, 1500];
    const press = 2350;
    const settle = 2560;
    // Letter by letter, with the caret behind.
    typed.forEach((delay, i) => {
      const line = part(`line${i}`);
      const letters = line.textContent.length;
      const { width } = line.getBoundingClientRect();
      move(`line${i}`, [{ width: '0px' }, { width: `${width}px` }], {
        delay,
        duration: letters * 17,
        easing: `steps(${letters})`,
      });
      const caret = [
        { borderColor: 'transparent' },
        { borderColor: 'currentColor', offset: 0.01 },
        { borderColor: 'currentColor', offset: 0.99 },
        { borderColor: 'transparent' },
      ];
      move(`line${i}`, caret, { delay, duration: (typed[i + 1] ?? press) - delay, fill: 'both' });
    });
    move('press', pressed, { delay: press, duration: 220 });
    // The lines take their places while it is one box, and only then it opens into three.
    const opens = settle + 470;
    const fades = { delay: settle - 40, duration: 180, fill: 'both' } as const;
    move('label', [{ opacity: 1 }, { opacity: 0 }], fades);
    move('press', [{ opacity: 1 }, { opacity: 0 }], fades);
    const whole = [
      { backgroundColor: 'var(--panel)', boxShadow: '0 0 0 1px var(--edge)' },
      { backgroundColor: 'transparent', boxShadow: '0 0 0 1px transparent' },
    ];
    move('box', whole, { delay: opens, duration: 160, fill: 'both' });
    [9, 0, -9].forEach((apart, i) => {
      const [x, y] = between(part(`line${i}`), part(`text${i}`));
      const goes = [
        { transform: 'none', color: 'var(--text)', opacity: 1 },
        { transform: at(x, y + apart), color: 'var(--muted)', opacity: 1 },
      ];
      move(`line${i}`, goes, { delay: settle, duration: 460, easing: FIRM, fill: 'both' });
      const ends = { delay: opens, duration: 140, fill: 'forwards' } as const;
      move(`line${i}`, [{ opacity: 1 }, { opacity: 0 }], ends);
      const parts = [
        { transform: at(0, apart), opacity: 0 },
        { transform: at(0, apart), opacity: 1, offset: 0.24 },
        { transform: 'none', opacity: 1 },
      ];
      move(`piece${i}`, parts, { delay: opens, duration: 580, easing: FIRM });
      const named = opens + 260 + i * 170;
      const grows = [
        { opacity: 0, transform: 'scale(.4)' },
        { opacity: 1, transform: 'none' },
      ];
      move(`icon${i}`, grows, { delay: named, duration: 320, easing: SOFT });
      show(`kind${i}`, named + 40, at(0, 7), 300);
    });
    // With its three pieces, their AI is somebody.
    const born = 3980;
    const breathes = [{ transform: 'none' }, { transform: 'scale(1.07)' }, { transform: 'none' }];
    move('orb', breathes, { delay: settle, duration: 1300, easing: 'ease-in-out' });
    const leaves = [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'scale(.55)' },
    ];
    move('orb', leaves, { delay: born, duration: 300, easing: FIRM, fill: 'both' });
    const comes = [
      { opacity: 0, transform: `${at(0, 30)} scale(.86)` },
      { opacity: 1, offset: 0.45 },
      { opacity: 1, transform: 'none' },
    ];
    move('face', comes, { delay: born + 170, duration: 560, easing: SOFT });
    const place = [
      { backgroundColor: 'var(--panel)', boxShadow: '0 0 0 1px var(--edge)' },
      { backgroundColor: 'var(--face)', boxShadow: '0 0 0 1px transparent' },
    ];
    move('picture', place, { delay: born + 60, duration: 360 });
    move('ai', [{ opacity: 1 }, { opacity: 0 }], { delay: born, duration: 200, fill: 'both' });
    show('agent', born + 360, at(0, 7), 360);
  },

  decide({ part, move, show }) {
    const comes = 350;
    const press = 2250;
    const yes = 2480;
    const before = [
      { transform: at(0, 9), height: '54px' },
      { transform: 'none', height: '74px' },
    ];
    move('piece0', before, { delay: yes + 180, duration: 460, easing: FIRM });
    for (const i of [1, 2]) {
      const [up, here] = [at(0, -10), 'none'];
      const covered = [
        { transform: up, opacity: 1 },
        { transform: up, opacity: 0 },
      ];
      move(`piece${i}`, covered, { delay: comes + 140, duration: 260, fill: 'both' });
      const back = [
        { transform: up, opacity: 0 },
        { transform: here, opacity: 1 },
      ];
      const times = { delay: yes + 240, duration: 460, easing: FIRM, fill: 'forwards' } as const;
      move(`piece${i}`, back, times);
    }
    // The change comes up, says once that it waits for the person, and stays there.
    const arrives = [
      { opacity: 0, transform: at(0, 26) },
      { opacity: 1, transform: 'none' },
    ];
    move('change', arrives, { delay: comes, duration: 420, easing: SOFT, fill: 'both' });
    const ends = [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: at(0, 12) },
    ];
    move('change', ends, { delay: yes + 40, duration: 220, easing: FIRM, fill: 'forwards' });
    const calls = [{ transform: 'none' }, { transform: 'scale(1.5)' }, { transform: 'none' }];
    move('corner', calls, { delay: 1000, duration: 460, easing: 'ease-in-out' });
    const goesIn = [
      { opacity: 1, transform: 'none' },
      { opacity: 1, offset: 0.6 },
      { opacity: 0, transform: at(-8, 8) },
    ];
    move('corner', goesIn, { delay: press + 60, duration: 260, easing: FIRM, fill: 'forwards' });
    const nears = [
      { opacity: 0, transform: at(89, 54) },
      { opacity: 1, offset: 0.25 },
      { opacity: 1, transform: 'none' },
    ];
    move('pointer', nears, { delay: 1500, duration: 620, easing: SOFT, fill: 'both' });
    const clicks = [{ transform: 'none' }, { transform: 'scale(.86)' }, { transform: 'none' }];
    move('pointer', clicks, { delay: press, duration: 220 });
    const goes = [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: at(24, 19) },
    ];
    move('pointer', goes, { delay: yes + 220, duration: 340, easing: SOFT, fill: 'forwards' });
    move('press', pressed, { delay: press, duration: 220 });
    // Only now the line goes into what the agent is.
    const [x, y] = between(part('moving'), part('line'));
    const [toX, toY] = between(part('moving'), part('new'));
    const gone = [{ color: 'var(--green)' }, { color: 'transparent' }];
    move('added', gone, { delay: yes, duration: 1, fill: 'forwards' });
    const travels = [
      { opacity: 1, transform: at(x, y), easing: FIRM },
      { opacity: 1, transform: at(toX, toY), offset: 0.98 },
      { opacity: 0, transform: at(toX, toY) },
    ];
    move('moving', travels, { delay: yes, duration: 640, fill: 'none' });
    const stays = [
      { opacity: 0, color: 'var(--green)' },
      { opacity: 1, color: 'var(--green)', offset: 0.01 },
      { opacity: 1, color: 'var(--green)', offset: 0.75 },
      { opacity: 1, color: 'var(--muted)' },
    ];
    move('new', stays, { delay: yes + 630, duration: 1500 });
    show('applied', yes + 720, at(0, 5), 300);
  },
};

// Moves a scene once. It is drawn as it ends: this only brings it there.
export function playScene(root: HTMLElement, step: Step) {
  const part = (name: string) => root.querySelector<HTMLElement>(`[data-part=${name}]`)!;
  const move: Stage['move'] = (name, frames, times) =>
    void part(name).animate(frames, { fill: 'backwards', ...times });
  const show: Stage['show'] = (name, delay, from = at(0, 7), duration = 320) => {
    const frames = [
      { opacity: 0, transform: from },
      { opacity: 1, transform: 'none' },
    ];
    move(name, frames, { delay, duration, easing: SOFT });
  };
  scenes[step]({ part, move, show });
}
