import type { Medicine, MedicineInput } from '../entities/Medicine';
import type { Person } from '../entities/Person';

/**
 * Where medicines are kept.
 *
 * A patient only reads their own. A caregiver reads and manages the medicines of the
 * patients they look after. The server decides who may do what; an implementation must
 * never give a person medicines they may not see.
 */
export interface IMedicineService {
  /** All the medicines the person may see, including stopped ones (they stay as history). */
  list(userId: string): Promise<readonly Medicine[]>;

  /** Adds a medicine for a patient. Its doses start from now (never for a time that has already passed today). */
  add(userId: string, input: MedicineInput): Promise<Medicine>;

  /** Changes only the dosage text. An empty dosage clears it. */
  changeDosage(userId: string, medicineId: string, dosage: string | null): Promise<Medicine>;

  /**
   * Stops a medicine from now on. Doses already taken or past stay as history;
   * later doses are removed. Stopping twice is harmless.
   */
  stop(userId: string, medicineId: string): Promise<void>;

  /** The patients the person may add medicines for (a caregiver's patients). */
  patients(userId: string): Promise<readonly Person[]>;
}
