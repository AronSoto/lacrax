import { useEffect, useRef } from 'react';
import type { Ai } from '@lacrax/lib/api';
import { showOrb } from '@lacrax/lib/orbs';
import type { AiState } from '@lacrax/utils/usage';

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
  return <canvas ref={canvas} style={{ width: size, height: size }} aria-hidden />;
}
