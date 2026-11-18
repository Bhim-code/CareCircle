import type { Medicine, MedicineAdder, MedicineInput } from '../../domain/entities/Medicine';
import type { Person } from '../../domain/entities/Person';
import type { IMedicineService } from '../../domain/services/IMedicineService';
import { DEMO_CAREGIVER_ID, DEMO_PATIENT_ID } from './demoIds';

// The demo patient's medicines at the start: [name, dosage, time]. They match the demo reminders.
const SEED: readonly (readonly [string, string, string])[] = [
  ['Blood pressure tablet', '5 mg, 1 tablet', '08:00'],
  ['Metformin', '500 mg, 1 tablet with food', '13:00'],
  ['Vitamin D', '1000 IU, 1 capsule', '18:30'],
  ['Evening heart tablet', '25 mg, 1 tablet', '21:00'],
];

const DEMO_CAREGIVER: MedicineAdder = { id: DEMO_CAREGIVER_ID, name: 'Sam Caregiver', role: 'caregiver' };

/** What the real server answers when a patient tries to add, change or stop a medicine. */
class DemoMedicineError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'DemoMedicineError';
  }
}

/**
 * Made-up medicines for running the app with no server. The demo patient has four and can only
 * see them; the demo caregiver looks after that patient and adds, changes and stops them.
 * Everyone else starts empty. Used in development builds only. Changes are lost on reload.
 */
export class DemoMedicineService implements IMedicineService {
  private medicines: Medicine[] = SEED.map(([name, dosage, time], index) => ({
    id: `demo-med-${index + 1}`,
    patientId: DEMO_PATIENT_ID,
    name,
    dosage,
    addedBy: DEMO_CAREGIVER,
    times: [time],
    startDate: '2020-01-01',
    endDate: null,
    stoppedAt: null,
  }));
  /** When each medicine was added. The demo reminders use it, like the real backend: no doses before that. */
  private readonly addedAt = new Map<string, number>();
  private counter = SEED.length;

  constructor(private readonly latencyMs = 300) {}

  async list(userId: string): Promise<readonly Medicine[]> {
    await this.pause();
    return userId === DEMO_PATIENT_ID || userId === DEMO_CAREGIVER_ID ? [...this.medicines] : [];
  }

  async add(userId: string, input: MedicineInput): Promise<Medicine> {
    await this.pause();
    this.requireCaregiver(userId);
    if (input.patientId !== null && input.patientId !== DEMO_PATIENT_ID) throw new DemoMedicineError(404, 'not_found', 'Patient not found.');
    this.counter += 1;
    const medicine: Medicine = {
      id: `demo-med-${this.counter}`,
      patientId: DEMO_PATIENT_ID,
      name: input.name,
      dosage: input.dosage,
      addedBy: DEMO_CAREGIVER,
      times: [...input.times].sort(),
      startDate: input.startDate,
      endDate: input.endDate,
      stoppedAt: null,
    };
    this.medicines = [...this.medicines, medicine];
    this.addedAt.set(medicine.id, Date.now());
    return medicine;
  }

  async changeDosage(userId: string, medicineId: string, dosage: string | null): Promise<Medicine> {
    await this.pause();
    this.requireCaregiver(userId);
    const found = this.find(medicineId);
    const changed: Medicine = { ...found, dosage };
    this.medicines = this.medicines.map((medicine) => (medicine.id === medicineId ? changed : medicine));
    return changed;
  }

  async stop(userId: string, medicineId: string): Promise<void> {
    await this.pause();
    this.requireCaregiver(userId);
    const found = this.find(medicineId);
    if (found.stoppedAt !== null) return;
    const stopped: Medicine = { ...found, stoppedAt: new Date().toISOString() };
    this.medicines = this.medicines.map((medicine) => (medicine.id === medicineId ? stopped : medicine));
  }

  async patients(userId: string): Promise<readonly Person[]> {
    await this.pause();
    return userId === DEMO_CAREGIVER_ID ? [{ id: DEMO_PATIENT_ID, name: 'Ana Patient' }] : [];
  }

  /** For the demo reminders: every medicine the demo patient has, right now. */
  snapshot(): readonly Medicine[] {
    return this.medicines;
  }

  /** For the demo reminders: when a medicine was added (0 for the starting ones). */
  addedAtMs(medicineId: string): number {
    return this.addedAt.get(medicineId) ?? 0;
  }

  private requireCaregiver(userId: string): void {
    if (userId === DEMO_CAREGIVER_ID) return;
    if (userId === DEMO_PATIENT_ID) {
      throw new DemoMedicineError(403, 'missing_permission', 'Medicines are added and stopped by your caregiver or supervisor.');
    }
    throw new DemoMedicineError(403, 'missing_permission', 'You do not have permission to manage medicines.');
  }

  private find(medicineId: string): Medicine {
    const found = this.medicines.find((medicine) => medicine.id === medicineId);
    if (!found) throw new DemoMedicineError(404, 'not_found', 'Medicine not found.');
    return found;
  }

  private pause(): Promise<void> {
    return this.latencyMs > 0 ? new Promise((resolve) => setTimeout(resolve, this.latencyMs)) : Promise.resolve();
  }
}
