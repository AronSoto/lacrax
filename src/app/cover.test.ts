import { expect, test, vi } from 'vitest';
import { uncover } from './cover';

test('back from an update with its window closed, the cover does not wait to be seen', async () => {
  document.body.innerHTML = '<div id="cover"><div class="mark"><i></i></div></div>';
  // With nobody looking, an animation never ends
  Element.prototype.animate = () => ({ finished: new Promise(() => {}) }) as unknown as Animation;
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  void uncover();
  await new Promise((done) => setTimeout(done));
  expect(document.getElementById('cover')).toBeNull();
});
