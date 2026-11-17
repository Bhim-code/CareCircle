/** The phone's own time zone, such as America/Halifax. Undefined if the phone will not say. */
export function currentTimeZone(): string | undefined {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' && zone.trim() !== '' ? zone.trim() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The time zone to send to the server, or null when there is nothing to send: the phone does not
 * say, the server already holds it, or the server did not say what it holds (then nothing is known,
 * so nothing is changed).
 */
export function timeZoneToSync(serverZone: string | undefined, phoneZone: string | undefined): string | null {
  if (!phoneZone || !serverZone) return null;
  return phoneZone === serverZone ? null : phoneZone;
}
