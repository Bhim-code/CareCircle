import type { EntryAuthor, RecordEntry, RecordEntryInput } from '../entities/RecordEntry';
import type { Person } from '../entities/Person';

/**
 * Where a person's written records (incidents, medical, behavioural and
 * medication notes) are kept.
 *
 * Entries belong to the patient. A patient sees their own; a caregiver sees
 * those of the patient they look after. An implementation must never return
 * anyone else's.
 */
/** What to leave out of the list. Both are optional: no query means everything the person can see. */
export interface EntryQuery {
  /** Only records that happened on or after this day (YYYY-MM-DD, counted in UTC by the server). */
  readonly from?: string;
  /** Only this patient's records (a caregiver with several patients). */
  readonly patientId?: string;
}

export interface IRecordEntryService {
  list(viewerId: string, query?: EntryQuery): Promise<readonly RecordEntry[]>;

  /** Saves a new entry. The service sets the id and the recorded time. */
  add(author: EntryAuthor, input: RecordEntryInput): Promise<RecordEntry>;

  /** Replaces the details of an entry and marks it edited. The recorded time never changes. */
  update(author: EntryAuthor, entryId: string, input: RecordEntryInput): Promise<RecordEntry>;

  /** The people this person writes records about (their clients, for a caregiver). */
  clients(viewerId: string): Promise<readonly Person[]>;
}
