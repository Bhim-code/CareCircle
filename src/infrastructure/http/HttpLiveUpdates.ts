import { authMessage, needsNewToken, parseLiveMessage, reconnectDelay } from '../../application/liveUpdates';
import type { ILiveUpdates, LiveTopic } from '../../domain/services/ILiveUpdates';
import { ApiError } from './ApiError';

/** The part of a WebSocket this service uses, so tests can stand in for one. */
export interface LiveSocket {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(): void;
}

/** What this service needs from the backend connection. */
export interface LiveApi {
  currentAccessToken(renew?: boolean): Promise<string>;
  liveUrl(): string;
}

export type LiveSocketFactory = (url: string) => LiveSocket;
export type LiveTimers = {
  readonly set: (run: () => void, ms: number) => unknown;
  readonly clear: (handle: unknown) => void;
};

const realTimers: LiveTimers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * The backend's live line (WebSocket /notifications/live). It sends the access token as the first
 * message, waits for "ready", then passes on every "changed" message. When the line closes it opens
 * again after a pause, with a new token when the server asked for one.
 */
export class HttpLiveUpdates implements ILiveUpdates {
  constructor(
    private readonly api: LiveApi,
    private readonly makeSocket: LiveSocketFactory = (url) => new WebSocket(url) as unknown as LiveSocket,
    private readonly timers: LiveTimers = realTimers,
  ) {}

  connect(onChange: (topics: readonly LiveTopic[]) => void): () => void {
    let stopped = false;
    let socket: LiveSocket | null = null;
    let timer: unknown = null;
    let attempt = 0;
    let renewToken = false;

    const later = (closeCode?: number) => {
      if (stopped) return;
      const wait = reconnectDelay(attempt, closeCode);
      attempt += 1;
      timer = this.timers.set(() => void open(), wait);
    };

    const open = async () => {
      timer = null;
      if (stopped) return;
      let token: string;
      try {
        token = await this.api.currentAccessToken(renewToken);
        renewToken = false;
      } catch (error) {
        // The sign-in ended: the app goes back to the sign-in screen, so the line stays shut.
        if (error instanceof ApiError && error.code === 'session_expired') return;
        later();
        return;
      }
      if (stopped) return;
      let current: LiveSocket;
      try {
        current = this.makeSocket(this.api.liveUrl());
      } catch {
        later();
        return;
      }
      socket = current;
      current.onopen = () => current.send(authMessage(token));
      current.onmessage = (event) => {
        const message = parseLiveMessage(event.data);
        if (message.kind === 'ready') attempt = 0;
        if (message.kind === 'changed') onChange(message.topics);
      };
      current.onerror = () => {
        // A close always follows, and it decides what happens next.
      };
      current.onclose = (event) => {
        if (stopped || socket !== current) return;
        socket = null;
        if (needsNewToken(event.code)) renewToken = true;
        later(event.code);
      };
    };

    void open();

    return () => {
      stopped = true;
      if (timer !== null) this.timers.clear(timer);
      const open = socket;
      socket = null;
      if (open) {
        open.onclose = null;
        open.onmessage = null;
        open.close();
      }
    };
  }
}
