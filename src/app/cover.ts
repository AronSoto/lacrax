// It leaves slowly, so the eye catches the piece outside, and arrives fast.
const EASE = 'cubic-bezier(.5, 0, .1, 1)';
const LONGEST = 5000;

const fade = (el: Element, options: KeyframeAnimationOptions) =>
  el.animate([{ opacity: 1 }, { opacity: 0 }], { fill: 'both', ...options }).finished;

// The piece goes into place from wherever it was, and the cover leaves with the app behind it.
export async function uncover() {
  const cover = document.getElementById('cover');
  if (!cover || cover.dataset.leaving) return;
  cover.dataset.leaving = 'true';
  // Next to the clock nobody sees it, and there its animation would never end.
  if (document.hidden) return cover.remove();
  const mark = cover.querySelector('.mark')!;
  const piece = cover.querySelector('i')!;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    await fade(cover, { duration: 160 });
  } else {
    const { transform, opacity } = getComputedStyle(piece);
    piece.style.animation = 'none';
    piece.animate(
      [
        { transform, opacity },
        { transform: 'none', opacity: 1 },
      ],
      {
        duration: 240,
        easing: EASE,
        fill: 'both',
      },
    );
    // The logo leaves first: over the app it would look like a ghost.
    void fade(mark, { duration: 90, delay: 210 });
    await fade(cover, { duration: 120, delay: 250 });
  }
  cover.remove();
}

// If something is stuck, the person sees the window and its buttons, not a logo that never ends.
export const uncoverAtLast = () => setTimeout(() => void uncover(), LONGEST);
