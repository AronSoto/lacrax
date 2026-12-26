import type { AiState } from '@lacrax/utils/usage';
import type { Ai } from './backend';
import fragment from './orb.frag?raw';

interface Look {
  seed: number;
  // Which way it turns.
  turn: 1 | -1;
  deep: string;
  body: string;
  light: string;
  glow: string;
  second: string;
}

// How each AI looks. Another one is five colors, and a seed that folds its films differently.
const looks: Record<Ai, Look> = {
  claude: {
    seed: 0.4,
    turn: 1,
    deep: '#2b0a05',
    body: '#d8552f',
    light: '#ff9d72',
    glow: '#fff1e8',
    second: '#ff4d6d',
  },
  codex: {
    seed: 2.3,
    turn: -1,
    deep: '#04043a',
    body: '#1f22ff',
    light: '#4fc4ff',
    glow: '#f2f4ff',
    second: '#c65cff',
  },
};

interface Orb {
  canvas: HTMLCanvasElement;
  ai: Ai;
  state: AiState;
  size: number;
}

// Between two pictures everything sleeps: 60 a second look the same and cost the triple.
const GAP = 50;
// The films are back where they started after this angle, so the time never grows.
const ROUND = 20 * Math.PI;
const SPEED = 0.32;

const orbs = new Set<Orb>();
const still = matchMedia('(prefers-reduced-motion: reduce)');
// One surface draws them all, and each canvas takes its copy: a page has few WebGL contexts.
const surface = document.createElement('canvas');
surface.width = surface.height = 1;
// It starts where the folds read best in a sphere of 16 pixels.
let time = 28;
let last = 0;
let planned = false;
let card: ReturnType<typeof prepare> | undefined;
// The equal ones share a picture: a long history has hundreds of them.
const pictures = new Map<string, { canvas: HTMLCanvasElement; time: number }>();

function prepare() {
  const gl = surface.getContext('webgl', {
    antialias: false,
    depth: false,
    powerPreference: 'low-power',
  });
  const program = gl?.createProgram();
  if (!gl || !program) return null;
  const add = (type: number, code: string) => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  };
  add(gl.VERTEX_SHADER, 'attribute vec2 at; void main() { gl_Position = vec4(at, 0., 1.); }');
  add(gl.FRAGMENT_SHADER, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, 'at');
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  // Asked for once: it is the slow part of telling the card a value.
  const places = new Map<string, WebGLUniformLocation | null>();
  const place = (name: string) => {
    if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
    return places.get(name)!;
  };
  return {
    gl,
    number: (name: string, value: number) => gl.uniform1f(place(name), value),
    color: (name: string, hex: string) =>
      gl.uniform3fv(
        place(name),
        [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2),
      ),
  };
}

function paint({ canvas, ai, state, size }: Orb) {
  card ??= prepare();
  const context = canvas.getContext('2d');
  // While the graphics card restarts, the picture it already had stays.
  if (!context || card?.gl.isContextLost()) return;
  const side = Math.round(size * devicePixelRatio);
  if (canvas.width !== side) canvas.width = canvas.height = side;
  context.clearRect(0, 0, side, side);
  const { seed, turn, ...colors } = looks[ai];
  if (!card) {
    context.beginPath();
    context.arc(side / 2, side / 2, side / 2 - 1, 0, 2 * Math.PI);
    context.fillStyle = context.strokeStyle =
      state === 'working' || state === 'rest' ? colors.body : '#80858f';
    if (state === 'off') context.stroke();
    else context.fill();
    return;
  }
  const key = `${ai} ${state} ${side}`;
  let picture = pictures.get(key);
  if (!picture)
    pictures.set(key, (picture = { canvas: document.createElement('canvas'), time: -1 }));
  if (picture.time !== time) {
    picture.time = time;
    draw(card, picture.canvas, side, { seed, turn, state, colors });
  }
  context.drawImage(picture.canvas, 0, 0);
}

function draw(
  { gl, number, color }: NonNullable<ReturnType<typeof prepare>>,
  canvas: HTMLCanvasElement,
  side: number,
  look: { seed: number; turn: number; state: AiState; colors: Record<string, string> },
) {
  // Drawn three times larger and shrunk: its lines stay clean.
  const large = side * 3;
  if (surface.width < large) surface.width = surface.height = large;
  gl.viewport(0, 0, large, large);
  number('size', large);
  number('time', time);
  number('seed', look.seed);
  number('turn', look.turn);
  number('spent', look.state === 'spent' ? 1 : 0);
  number('off', look.state === 'off' ? 1 : 0);
  for (const [name, hex] of Object.entries(look.colors)) color(name, hex);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  // Its size also cleans what it had.
  canvas.width = canvas.height = side;
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(surface, 0, surface.height - large, large, large, 0, 0, side, side);
}

const working = () => (still.matches ? [] : [...orbs].filter((orb) => orb.state === 'working'));

// With none working nothing is asked for: no pictures, no work for the machine.
function plan() {
  if (planned || !working().length) return;
  planned = true;
  // A hidden window gives no frame, so they also stop with it.
  setTimeout(() => requestAnimationFrame(next), GAP - 12);
}

function next(now: number) {
  planned = false;
  time = (time + (Math.min(now - last, 2 * GAP) / 1000) * SPEED) % ROUND;
  last = now;
  working().forEach(paint);
  plan();
}

const paintAll = () => orbs.forEach(paint);
still.addEventListener('change', plan);
// Also when the window moves to a screen with other pixels.
addEventListener('resize', paintAll);
surface.addEventListener('webglcontextlost', (e) => e.preventDefault());
surface.addEventListener('webglcontextrestored', () => {
  card = undefined;
  pictures.clear();
  paintAll();
});

// Draws a sphere, and turns it while its agent works. Returns how to take it away.
export function showOrb(orb: Orb) {
  orbs.add(orb);
  paint(orb);
  plan();
  return () => void orbs.delete(orb);
}
