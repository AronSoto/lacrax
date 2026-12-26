import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { ResizeHandle } from './ResizeHandle';

function open() {
  const [onChange, onFold] = [vi.fn(), vi.fn()];
  render(
    <>
      <aside />
      <ResizeHandle
        name="Width"
        value={236}
        min={190}
        max={360}
        onChange={onChange}
        onFold={onFold}
      />
    </>,
  );
  const edge = screen.getByRole('separator');
  edge.setPointerCapture = () => {};
  const drag = (to: number) => {
    fireEvent.pointerDown(edge, { clientX: 236, pointerId: 1 });
    fireEvent.pointerMove(edge, { clientX: to, pointerId: 1 });
    fireEvent.lostPointerCapture(edge, { pointerId: 1 });
  };
  return { drag, onChange, onFold };
}

test('dragging the edge changes the width, inside its limits', () => {
  const { drag, onChange, onFold } = open();
  drag(300);
  expect(onChange).toHaveBeenLastCalledWith(300);
  drag(170);
  expect(onChange).toHaveBeenLastCalledWith(190);
  expect(onFold).not.toHaveBeenCalled();
});

test('dragged almost to the side it folds, and keeps its width for later', () => {
  const { drag, onChange, onFold } = open();
  drag(80);
  expect(onFold).toHaveBeenCalledOnce();
  expect(onChange).not.toHaveBeenCalled();
});

test('at the left of its panel it grows the other way, and never under its smallest width', () => {
  const onChange = vi.fn();
  render(
    <div>
      <ResizeHandle name="Width" edge="left" value={324} min={324} max={640} onChange={onChange} />
      <aside data-testid="panel" />
    </div>,
  );
  const edge = screen.getByRole('separator');
  edge.setPointerCapture = () => {};
  const drag = (to: number) => {
    fireEvent.pointerDown(edge, { clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(edge, { clientX: to, pointerId: 1 });
    // It is the panel that moves, and not whatever is before it
    const { width } = screen.getByTestId('panel').style;
    fireEvent.lostPointerCapture(edge, { pointerId: 1 });
    return width;
  };
  expect(drag(1100)).toBe('324px');
  expect(onChange).not.toHaveBeenCalled();
  expect(drag(900)).toBe('424px');
  expect(onChange).toHaveBeenLastCalledWith(424);
  expect(drag(100)).toBe('640px');
});
