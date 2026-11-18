import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { ILiveUpdates, LiveTopic } from '../../domain/services/ILiveUpdates';

/**
 * Keeps the live line open while a person is signed in and the app is in front. It closes when
 * the app goes to the background and opens again when it comes back.
 */
export function useLiveUpdates(live: ILiveUpdates, userId: string, onChange: (topics: readonly LiveTopic[]) => void) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!userId) return;
    let stop: (() => void) | null = null;
    const open = () => {
      if (!stop) stop = live.connect((topics) => onChangeRef.current(topics));
    };
    const close = () => {
      stop?.();
      stop = null;
    };
    if (AppState.currentState === 'active') open();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') open();
      else close();
    });
    return () => {
      subscription.remove();
      close();
    };
  }, [live, userId]);
}
