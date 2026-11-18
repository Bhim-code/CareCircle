import type { Handover, Shift, ShiftNote, ShiftNoteInput } from '../../domain/entities/ShiftNote';
import type { IShiftNoteService } from '../../domain/services/IShiftNoteService';

const SHIFTS: readonly Shift[] = [
  { start: '07:00', end: '15:00', label: '7 am to 3 pm' },
  { start: '15:00', end: '23:00', label: '3 pm to 11 pm' },
  { start: '23:00', end: '07:00', label: '11 pm to 7 am' },
];

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function fail(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

/** Notes kept in memory, so the screens can be tried without a backend. */
export class DemoShiftNoteService implements IShiftNoteService {
  private readonly notes: ShiftNote[] = [];

  constructor(
    private readonly latencyMs: number = 300,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async handover(patientId: string): Promise<Handover> {
    await this.pause();
    const { shift, day } = this.current();
    const mine = this.notes.filter((n) => n.patientId === patientId);
    const sorted = [...mine].sort((a, b) => a.writtenAt.localeCompare(b.writtenAt));
    return {
      shifts: SHIFTS,
      currentShift: shift,
      lastNote: sorted[sorted.length - 1] ?? null,
      thisShift: mine.filter((n) => n.day === day && n.shift.start === shift.start),
    };
  }

  async recent(patientId: string): Promise<readonly ShiftNote[]> {
    await this.pause();
    return this.notes.filter((n) => n.patientId === patientId);
  }

  async write(patientId: string, input: ShiftNoteInput): Promise<ShiftNote> {
    await this.pause();
    const shift = SHIFTS.find((s) => s.start === input.shiftStart);
    if (!shift) throw fail('validation', 'That is not one of the shifts.');
    const { shift: now, day } = this.current();
    // A later shift today has not started yet.
    if (this.isLaterToday(shift, now)) {
      throw fail('shift_not_started', 'This shift has not started yet.');
    }
    const at = this.clock();
    const note: ShiftNote = {
      id: `demo-note-${this.notes.length + 1}`,
      patientId,
      day,
      shift,
      mood: input.mood,
      text: input.text.trim(),
      writtenAt: at.toISOString(),
      writtenBy: 'Demo Caregiver',
      initials: 'DC',
      signature: 'Demo Caregiver',
      late: false,
      correctedAt: null,
      correctionReason: null,
    };
    this.notes.push(note);
    return note;
  }

  private isLaterToday(shift: Shift, now: Shift): boolean {
    return SHIFTS.indexOf(shift) > SHIFTS.indexOf(now);
  }

  private current(): { shift: Shift; day: string } {
    const date = this.clock();
    const hour = date.getHours();
    if (hour >= 7 && hour < 15) return { shift: SHIFTS[0], day: dayKey(date) };
    if (hour >= 15 && hour < 23) return { shift: SHIFTS[1], day: dayKey(date) };
    // A night shift belongs to the day it started.
    const start = hour >= 23 ? date : new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1);
    return { shift: SHIFTS[2], day: dayKey(start) };
  }

  private pause(): Promise<void> {
    return this.latencyMs > 0 ? new Promise((resolve) => setTimeout(resolve, this.latencyMs)) : Promise.resolve();
  }
}
