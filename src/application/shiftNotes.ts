import type { Mood, ShiftNote } from '../domain/entities/ShiftNote';
import { describeServiceError } from './describeServiceError';

export const NOTE_MAX = 2000;
export const SHIFT_NOTES_WRITE = 'shiftnotes.write';

export const MOODS: readonly { value: Mood; label: string }[] = [
  { value: 'settled', label: 'Settled' },
  { value: 'restless', label: 'Restless' },
  { value: 'upset', label: 'Upset' },
  { value: 'asleep', label: 'Asleep' },
];

/** The word for a mood, or '' when none was given. */
export function moodLabel(mood: Mood | string | null | undefined): string {
  return MOODS.find((m) => m.value === mood)?.label ?? '';
}

/** What is wrong with the typed note, or '' when it is fine. */
export function validateNote(text: string): string {
  const note = text.trim();
  if (note === '') return 'Write how the shift went.';
  if (note.length > NOTE_MAX) return `Use at most ${NOTE_MAX} characters.`;
  return '';
}

function codeOf(error: unknown): string {
  return typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : '';
}

/** True when the server refused because the caregiver has not set a signature yet. */
export function isNoteSignatureNeeded(error: unknown): boolean {
  return codeOf(error) === 'signature_needed';
}

/** A sentence for a note that could not be saved or loaded. */
export function describeNoteError(error: unknown): string {
  switch (codeOf(error)) {
    case 'shift_not_started':
      return 'That shift has not started yet, so it has no note to write.';
    case 'shift_too_old':
      return 'Notes can be written up to 7 days after the shift.';
    case 'signature_needed':
      return 'Set your initials and signature first. Every note you write is signed with them.';
    case 'missing_permission':
    case 'forbidden':
      return 'Your account is not allowed to do this.';
    default:
      return describeServiceError(error);
  }
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Mon, Nov 16" for a YYYY-MM-DD day. */
export function noteDayLabel(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  if (!year || !month || !date) return day;
  const d = new Date(year, month - 1, date);
  return `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${date}`;
}

/** Short marks a note carries, so a reader knows to look twice. */
export function noteMarks(note: ShiftNote): string[] {
  const marks: string[] = [];
  if (note.late) marks.push('Written late');
  if (note.correctedAt) marks.push('Corrected by a supervisor');
  return marks;
}

/** Newest first, for a list of earlier notes. */
export function newestFirst(notes: readonly ShiftNote[]): ShiftNote[] {
  return [...notes].sort(
    (a, b) => b.day.localeCompare(a.day) || b.shift.start.localeCompare(a.shift.start) || b.writtenAt.localeCompare(a.writtenAt),
  );
}
