import { useEffect, useRef } from 'react';
import type { AiState } from '../lib/ais';
import { type Ai, showOrb } from '../lib/orbs';

// Which AI it is, by its colors. Its light turns only where it says how the AI is doing.
export function AiOrb({
  ai,
  state = 'rest',
  size = 16,
}: {
  ai: Ai;
  state?: AiState;
  size?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => showOrb({ canvas: canvas.current!, ai, state, size }), [ai, state, size]);
  return <canvas ref={canvas} className="orb" style={{ width: size, height: size }} aria-hidden />;
}
