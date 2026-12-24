import { listen } from '@tauri-apps/api/event';
import { useEffect, useEffectEvent } from 'react';

// Listens to a backend event with the latest version of the listener.
export function useBackendEvent<T>(name: string, listener: (payload: T) => unknown) {
  const onEvent = useEffectEvent((payload: T) => void listener(payload));
  useEffect(() => {
    const subscription = listen<T>(name, (e) => onEvent(e.payload));
    return () => void subscription.then((stop) => stop());
  }, [name]);
}
