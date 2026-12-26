import { useEffect, useEffectEvent, useState } from 'react';
import { flushSync } from 'react-dom';
import { api } from '@lacrax/lib/api';
import { useApp } from '@lacrax/state/context';
import { type Problem, toProblem } from '@lacrax/utils/problems';

const EVERY = 6 * 60 * 60 * 1000;
// What the frame of the logo takes to be drawn: `cover-draw` in cover.css
const DRAWS_IN = 900;

type Stage = 'none' | 'bringing' | 'ready' | 'retrying' | 'restarting' | Problem;

// Looks for a newer Lacrax every so often, brings it, and restarts with it when the person says.
export function useUpdate(onFailed: () => void) {
  const { settings, selected, offerVersion } = useApp();
  const isOn = settings.check_updates;
  const [version, setVersion] = useState('');
  const [stage, setStage] = useState<Stage>('none');

  const bring = async () => {
    try {
      await api.downloadUpdate();
      setStage('ready');
    } catch (e) {
      setStage(toProblem(e));
    }
  };
  const onFound = useEffectEvent((found: string | null) => {
    if (!found) return;
    // An even newer one: what was ready no longer is.
    if (found !== version || stage !== 'ready') setStage('bringing');
    setVersion(found);
    void bring();
  });
  useEffect(() => {
    if (!isOn) return;
    // Being offline is not something to complain about: it asks again later.
    const look = () => void api.checkUpdate().then(onFound, () => undefined);
    look();
    const i = setInterval(look, EVERY);
    return () => clearInterval(i);
  }, [isOn]);

  // The menu next to the clock offers it too.
  const ready = isOn && stage === 'ready' ? version : '';
  useEffect(() => offerVersion(ready), [offerVersion, ready]);

  const retry = () => {
    setStage('retrying');
    void bring();
  };
  const restart = async () => {
    setStage('restarting');
    await new Promise((done) => setTimeout(done, DRAWS_IN));
    try {
      await api.installUpdate(selected?.id ?? '');
    } catch (e) {
      // At once: the button is back where the cover was, and its panel can be opened.
      flushSync(() => setStage(toProblem(e)));
      onFailed();
    }
  };
  // While it comes there is nothing to do about it, so nothing is said.
  const isTold = isOn && stage !== 'bringing';
  return { version, stage: isTold ? stage : 'none', retry, restart: () => void restart() };
}
