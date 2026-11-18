import type { Medicine, MedicineAdder, MedicineInput } from '../../domain/entities/Medicine';
import type { Person } from '../../domain/entities/Person';
import type { IMedicineService } from '../../domain/services/IMedicineService';
import { ApiClient } from './ApiClient';
import { ApiError } from './ApiError';

function badAnswer(): ApiError {
  return new ApiError(200, 'bad_response', 'The server sent something the app could not read.');
}

const TIME = /^\d{2}:\d{2}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Who added it: { id, name, role }, or null. Something unreadable here is left out rather than failing the list. */
function toAdder(value: unknown): MedicineAdder | null {
  if (typeof value !== 'object' || value === null) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== 'string' || typeof row.name !== 'string') return null;
  return { id: row.id, name: row.name, role: typeof row.role === 'string' ? row.role : '' };
}

/** Reads one medicine as the backend sends it (MedicineOut in backend/app/schemas/medicines.py). */
function toMedicine(dto: unknown): Medicine {
  if (typeof dto !== 'object' || dto === null) throw badAnswer();
  const row = dto as Record<string, unknown>;
  const times = row.times;
  if (
    typeof row.id !== 'string' ||
    typeof row.patientId !== 'string' ||
    typeof row.name !== 'string' ||
    !(row.dosage === null || row.dosage === undefined || typeof row.dosage === 'string') ||
    !Array.isArray(times) ||
    !times.every((time) => typeof time === 'string' && TIME.test(time)) ||
    typeof row.startDate !== 'string' ||
    !DAY.test(row.startDate) ||
    !(row.endDate === null || row.endDate === undefined || (typeof row.endDate === 'string' && DAY.test(row.endDate))) ||
    !(row.stoppedAt === null || row.stoppedAt === undefined || typeof row.stoppedAt === 'string')
  ) {
    // One unreadable medicine must not be quietly left out of a medication list.
    throw badAnswer();
  }
  return {
    id: row.id,
    patientId: row.patientId,
    name: row.name,
    dosage: typeof row.dosage === 'string' && row.dosage.trim() !== '' ? row.dosage : null,
    addedBy: toAdder(row.addedBy),
    times: [...(times as string[])].sort(),
    startDate: row.startDate,
    endDate: typeof row.endDate === 'string' ? row.endDate : null,
    stoppedAt: typeof row.stoppedAt === 'string' ? row.stoppedAt : null,
  };
}

/**
 * Medicines from the CareCircle backend.
 *
 * `userId` is not sent: who is asking comes from the sign-in token. The server gives a patient
 * their own medicines and a caregiver the medicines of the patients they look after, and only a
 * caregiver (permission "medicines.manage") may add, change or stop one.
 */
export class HttpMedicineService implements IMedicineService {
  constructor(private readonly api: ApiClient) {}

  async list(_userId: string): Promise<readonly Medicine[]> {
    const answer = await this.api.get<unknown>('/medicines');
    if (!Array.isArray(answer)) throw badAnswer();
    return answer.map(toMedicine);
  }

  async add(_userId: string, input: MedicineInput): Promise<Medicine> {
    const answer = await this.api.post<unknown>('/medicines', {
      name: input.name,
      ...(input.dosage ? { dosage: input.dosage } : {}),
      // The server picks the patient itself when the caregiver looks after just one.
      ...(input.patientId ? { patientId: input.patientId } : {}),
      times: input.times,
      startDate: input.startDate,
      ...(input.endDate ? { endDate: input.endDate } : {}),
    });
    return toMedicine(answer);
  }

  async changeDosage(_userId: string, medicineId: string, dosage: string | null): Promise<Medicine> {
    // Changes only the dosage. An empty dosage is sent as null, which clears it.
    const answer = await this.api.patch<unknown>(`/medicines/${encodeURIComponent(medicineId)}`, { dosage });
    return toMedicine(answer);
  }

  async stop(_userId: string, medicineId: string): Promise<void> {
    // Stopping twice is harmless on the server.
    await this.api.delete(`/medicines/${encodeURIComponent(medicineId)}`);
  }

  /** The patients with an active care link to this person: for a caregiver, the ones they look after. */
  async patients(_userId: string): Promise<readonly Person[]> {
    const answer = await this.api.get<unknown>('/care-links');
    if (!Array.isArray(answer)) throw badAnswer();
    const seen = new Map<string, Person>();
    for (const link of answer) {
      if (typeof link !== 'object' || link === null) continue;
      const row = link as Record<string, unknown>;
      const patient = row.patient;
      if (row.status !== 'active' || typeof patient !== 'object' || patient === null) continue;
      const { id, name } = patient as Record<string, unknown>;
      if (typeof id !== 'string' || typeof name !== 'string') throw badAnswer();
      if (!seen.has(id)) seen.set(id, { id, name });
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
}
