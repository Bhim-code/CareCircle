import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sectionsFor } from '../src/application/navigation';
import { policyFor } from '../src/application/policies/policyFor';
import type { AuthUser } from '../src/domain/entities/AuthUser';

// The defaults the backend gives each role (backend/app/core/permissions.py DEFAULT_ROLES).
const PATIENT_DEFAULTS = ['entries.write.medical', 'entries.write.incident', 'entries.write.medication', 'documents.upload', 'documents.view', 'tasks.view'];
const CAREGIVER_DEFAULTS = ['entries.write.behavioural', 'entries.write.incident', 'entries.write.medication', 'documents.upload', 'documents.view', 'tasks.view', 'tasks.complete'];

function user(role: 'patient' | 'caregiver', permissions?: string[]): AuthUser {
  return { id: `u-${role}`, email: `${role}@x.test`, name: role, role, ...(permissions ? { permissions } : {}) };
}

describe('sectionsFor: tabs and Home shortcuts follow the backend', () => {
  it('gives a patient with the default permissions every section', () => {
    assert.deepEqual(sectionsFor(user('patient', PATIENT_DEFAULTS), policyFor('patient')), { medications: true, tasks: true, records: true });
  });

  it('never gives a caregiver the Medications tab, which only holds a patient’s own reminders', () => {
    const sections = sectionsFor(user('caregiver', CAREGIVER_DEFAULTS), policyFor('caregiver'));
    assert.equal(sections.medications, false);
    assert.equal(sections.tasks, true);
    assert.equal(sections.records, true);
  });

  it('hides Tasks as soon as a supervisor removes tasks.view', () => {
    const without = PATIENT_DEFAULTS.filter((code) => code !== 'tasks.view');
    assert.equal(sectionsFor(user('patient', without), policyFor('patient')).tasks, false);
  });

  it('allows nothing switchable when the backend sent no permission list', () => {
    const sections = sectionsFor(user('caregiver'), policyFor('caregiver'));
    assert.equal(sections.tasks, false);
    assert.equal(sections.medications, false);
  });

  it('shows nothing before someone is signed in', () => {
    assert.deepEqual(sectionsFor(null, null), { medications: false, tasks: false, records: false });
  });
});
