/**
 * Rules behind the Health records screen: which client it opens on, how the list is
 * grouped by day, and what the filter button says. Kept free of React so it can be tested.
 */

import type { HealthRecord } from '../domain/entities/HealthRecord';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Where the screen keeps the last client chosen on this device. */
export const LAST_CLIENT_KEY = 'carecircle.records.lastClient';

/**
 * The client the screen opens on: the last one chosen if it is still in the list,
 * otherwise the first. Null when the person has no clients to choose from.
 */
export function chooseClient(clients: readonly { id: string }[], savedId: string | null): string | null {
  if (clients.length === 0) return null;
  if (savedId && clients.some((client) => client.id === savedId)) return savedId;
  return clients[0].id;
}

/** "2026-11-29" in local time, the key that puts records of one day together. */
export function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Reads a stored date ("2026-11-29") or time ("2026-11-29T14:05:00Z") as a local day key. */
export function dayKeyOf(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : localDayKey(new Date(value));
}

/** "Today", "Yesterday", "Mon 23 Nov", or "Mon 23 Nov 2025" for another year. */
export function dayLabel(dayKey: string, now: Date): string {
  if (dayKey === localDayKey(now)) return 'Today';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dayKey === localDayKey(yesterday)) return 'Yesterday';
  const [year, month, day] = dayKey.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  const label = `${WEEKDAYS[date.getDay()]} ${day} ${MONTHS[month - 1]}`;
  return year === now.getFullYear() ? label : `${label} ${year}`;
}

export interface DayGroup<T> {
  readonly key: string;
  readonly label: string;
  readonly items: readonly T[];
}

/**
 * Puts items under a heading for each day, keeping their order. Items without a date go
 * last, under "No date". Expects the items already sorted newest first.
 */
export function groupByDay<T>(items: readonly T[], dateOf: (item: T) => string | null, now: Date): DayGroup<T>[] {
  const groups: { key: string; label: string; items: T[] }[] = [];
  const undated: T[] = [];
  for (const item of items) {
    const value = dateOf(item);
    if (!value) {
      undated.push(item);
      continue;
    }
    const key = dayKeyOf(value);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(item);
    else groups.push({ key, label: dayLabel(key, now), items: [item] });
  }
  if (undated.length > 0) groups.push({ key: 'undated', label: 'No date', items: undated });
  return groups;
}

/** "2:05 PM" */
export function clockTime(iso: string): string {
  const date = new Date(iso);
  const hours = date.getHours();
  return `${hours % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}

/**
 * The words on the chip that shows an active filter, such as "Incident · Last 7 days".
 * Null when nothing is filtered, so no chip is shown.
 */
export function filterSummary(typeLabel: string | null, periodText: string | null): string | null {
  const parts = [typeLabel, periodText].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** How many filters are on, shown on the Filter button. */
export function activeFilterCount(typeActive: boolean, periodActive: boolean): number {
  return Number(typeActive) + Number(periodActive);
}

/**
 * The documents of one client. A document the server did not label with a client stays
 * visible, so nothing is hidden by mistake. No client chosen shows them all.
 */
export function documentsForClient(records: readonly HealthRecord[], patientId: string | null): HealthRecord[] {
  if (!patientId) return [...records];
  return records.filter((record) => !record.patientId || record.patientId === patientId);
}

/** Initials for the client switcher, such as "AP" for "Ana Patient". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}
