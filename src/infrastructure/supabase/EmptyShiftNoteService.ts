import type { Handover, ShiftNote, ShiftNoteInput } from '../../domain/entities/ShiftNote';
import type { IShiftNoteService } from '../../domain/services/IShiftNoteService';

function noServer(): Error {
  return Object.assign(new Error('No server is set up.'), { code: 'network' });
}

/** Used when no backend address is set (and not in demo mode): there are no notes. */
export class EmptyShiftNoteService implements IShiftNoteService {
  async handover(_patientId: string): Promise<Handover> {
    throw noServer();
  }
  async recent(_patientId: string): Promise<readonly ShiftNote[]> {
    return [];
  }
  async write(_patientId: string, _input: ShiftNoteInput): Promise<ShiftNote> {
    throw noServer();
  }
}
