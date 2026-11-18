import type { Handover, Mood, Shift, ShiftNote, ShiftNoteInput } from '../../domain/entities/ShiftNote';
import type { IShiftNoteService } from '../../domain/services/IShiftNoteService';
import { ApiClient } from './ApiClient';
import { ApiError } from './ApiError';

const MOODS: readonly string[] = ['settled', 'restless', 'upset', 'asleep'];

function badAnswer(): ApiError {
  return new ApiError(200, 'bad_response', 'The server sent something the app could not read.');
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw badAnswer();
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (typeof value !== 'string') throw badAnswer();
  return value;
}

function optionalText(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function toShift(value: unknown): Shift {
  const row = record(value);
  return { start: text(row.start), end: text(row.end), label: text(row.label) };
}

/** Reads ShiftNoteOut (backend/app/schemas/care_records.py). */
export function toShiftNote(value: unknown): ShiftNote {
  const row = record(value);
  const by = record(row.writtenBy);
  const mood = typeof row.mood === 'string' && MOODS.includes(row.mood) ? (row.mood as Mood) : null;
  return {
    id: text(row.id),
    patientId: text(row.patientId),
    day: text(row.day),
    shift: toShift(row.shift),
    mood,
    text: text(row.text),
    writtenAt: text(row.writtenAt),
    writtenBy: text(by.name),
    initials: text(row.initials),
    signature: text(row.signature),
    late: row.late === true,
    correctedAt: optionalText(row.correctedAt),
    correctionReason: optionalText(row.correctionReason),
  };
}

/** Reads HandoverOut. */
export function toHandover(value: unknown): Handover {
  const row = record(value);
  if (!Array.isArray(row.shifts) || !Array.isArray(row.thisShift)) throw badAnswer();
  return {
    shifts: row.shifts.map(toShift),
    currentShift: toShift(row.currentShift),
    lastNote: row.lastNote === null || row.lastNote === undefined ? null : toShiftNote(row.lastNote),
    thisShift: row.thisShift.map(toShiftNote),
  };
}

/** Shift notes from the CareCircle backend. Who is asking comes from the sign-in token. */
export class HttpShiftNoteService implements IShiftNoteService {
  constructor(private readonly api: ApiClient) {}

  async handover(patientId: string): Promise<Handover> {
    return toHandover(await this.api.get<unknown>(`/patients/${encodeURIComponent(patientId)}/shift-notes/handover`));
  }

  async recent(patientId: string): Promise<readonly ShiftNote[]> {
    // No dates sent: the server answers with the last 7 days.
    const rows = await this.api.get<unknown>(`/patients/${encodeURIComponent(patientId)}/shift-notes`);
    if (!Array.isArray(rows)) throw badAnswer();
    return rows.map(toShiftNote);
  }

  async write(patientId: string, input: ShiftNoteInput): Promise<ShiftNote> {
    const body: Record<string, unknown> = { shiftStart: input.shiftStart, text: input.text.trim() };
    if (input.mood) body.mood = input.mood;
    return toShiftNote(await this.api.post<unknown>(`/patients/${encodeURIComponent(patientId)}/shift-notes`, body));
  }
}
