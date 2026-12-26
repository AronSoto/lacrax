import { useEffect, useEffectEvent } from 'react';

// The person comes back to the window: what they did in another one may have changed something.
export function useOnFocus(look: () => unknown, isOn = true) {
  const onFocus = useEffectEvent(() => void look());
  useEffect(() => {
    if (!isOn) return;
    const listen = () => onFocus();
    addEventListener('focus', listen);
    return () => removeEventListener('focus', listen);
  }, [isOn]);
}
