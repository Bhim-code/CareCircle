import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HEALTH_RECORD_CATEGORIES } from '../src/domain/entities/HealthRecord';
import { ENTRY_KINDS } from '../src/domain/entities/RecordEntry';
import { CATEGORY_ICON, KIND_ICON, ROLE_ICON } from '../src/presentation/components/icons';

describe('icons for the things people scan', () => {
  it('gives every kind of document an icon, each one different', () => {
    const icons = HEALTH_RECORD_CATEGORIES.map((category) => CATEGORY_ICON[category]);
    assert.ok(icons.every((icon) => typeof icon === 'string' && icon.length > 0));
    assert.equal(new Set(icons).size, icons.length);
  });

  it('gives every kind of written record an icon, each one different', () => {
    const icons = ENTRY_KINDS.map((kind) => KIND_ICON[kind]);
    assert.ok(icons.every((icon) => typeof icon === 'string' && icon.length > 0));
    assert.equal(new Set(icons).size, icons.length);
  });

  it('gives both roles an icon, and they differ', () => {
    assert.notEqual(ROLE_ICON.patient, ROLE_ICON.caregiver);
  });
});
