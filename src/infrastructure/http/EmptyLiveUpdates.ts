import type { ILiveUpdates } from '../../domain/services/ILiveUpdates';

/** No backend (or demo mode): there is nothing to listen to. */
export class EmptyLiveUpdates implements ILiveUpdates {
  connect(): () => void {
    return () => undefined;
  }
}
