/** The server's address for the live line, after its base address. */
export const LIVE_PATH = '/notifications/live';

/** Close codes the server uses. */
export const CLOSE_SIGN_IN_AGAIN = 4401;
export const CLOSE_TOO_MANY = 4429;

const FIRST_DELAY_MS = 1_000;
const LONGEST_DELAY_MS = 30_000;
const TOO_MANY_DELAY_MS = 60_000;

/** "http://host:8000" becomes "ws://host:8000/notifications/live" (https becomes wss). */
export function liveSocketUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  const socketBase = base.replace(/^http(s?):\/\//i, (_all, secure: string) => `ws${secure}://`);
  return `${socketBase}${LIVE_PATH}`;
}

/** The first message the server expects on a new line. */
export function authMessage(accessToken: string): string {
  return JSON.stringify({ token: accessToken });
}

export type LiveMessage =
  | { readonly kind: 'ready' }
  | { readonly kind: 'ping' }
  | { readonly kind: 'changed'; readonly topics: readonly string[] }
  | { readonly kind: 'unknown' };

/** Reads one message from the server. Anything the app does not understand is "unknown". */
export function parseLiveMessage(raw: unknown): LiveMessage {
  if (typeof raw !== 'string') return { kind: 'unknown' };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { kind: 'unknown' };
  }
  if (typeof value !== 'object' || value === null) return { kind: 'unknown' };
  const type = (value as Record<string, unknown>).type;
  if (type === 'ready') return { kind: 'ready' };
  if (type === 'ping') return { kind: 'ping' };
  if (type === 'changed') {
    const topics = (value as Record<string, unknown>).topics;
    const names = Array.isArray(topics) ? topics.filter((t): t is string => typeof t === 'string') : [];
    return { kind: 'changed', topics: names };
  }
  return { kind: 'unknown' };
}

/**
 * How long to wait before opening the line again. It doubles from one second up to thirty, and
 * waits a minute when the server said there are too many lines open.
 */
export function reconnectDelay(attempt: number, closeCode?: number): number {
  if (closeCode === CLOSE_TOO_MANY) return TOO_MANY_DELAY_MS;
  const doubled = FIRST_DELAY_MS * 2 ** Math.max(0, Math.min(attempt, 10));
  return Math.min(doubled, LONGEST_DELAY_MS);
}

/** True when the line was closed because the access token is no longer good. */
export function needsNewToken(closeCode: number | undefined): boolean {
  return closeCode === CLOSE_SIGN_IN_AGAIN;
}

/** True when this change means the notifications should be loaded again. */
export function touchesNotifications(topics: readonly string[]): boolean {
  return topics.includes('notification');
}

/** True when this change can alter what the person may see or do, so the account is loaded again. */
export function touchesAccount(topics: readonly string[]): boolean {
  return topics.includes('roles') || topics.includes('company');
}

/** What the app loads again for one "changed" message from the server. */
export interface LiveReloads {
  /** The bell and the notifications list. */
  readonly notifications: boolean;
  /** The person's role and permissions. */
  readonly account: boolean;
  /** Medicines, today's doses and the coming week's alarms. */
  readonly doses: boolean;
  /** The care plan's tasks. */
  readonly tasks: boolean;
  /** Record entries and health documents. */
  readonly records: boolean;
}

/**
 * Turns the topics the server named into what to load again. Only topic names travel over the
 * live line; the data itself is loaded through the normal API, with its permission checks.
 */
export function liveReloads(topics: readonly string[]): LiveReloads {
  return {
    notifications: touchesNotifications(topics),
    account: touchesAccount(topics),
    doses: topics.includes('doses'),
    tasks: topics.includes('tasks'),
    records: topics.includes('records'),
  };
}
