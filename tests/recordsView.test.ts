import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  activeFilterCount,
  chooseClient,
  clockTime,
  dayKeyOf,
  dayLabel,
  documentsForClient,
  filterSummary,
  groupByDay,
  initials,
  localDayKey,
} from '../src/application/recordsView';
import type { HealthRecord } from '../src/domain/entities/HealthRecord';

const now = new Date(2026, 10, 29, 14, 30); // Sun 29 Nov 2026, 2:30 PM local

describe('which client the records screen opens on', () => {
  const clients = [{ id: 'ana' }, { id: 'bips' }, { id: 'bob' }];

  it('opens on the last client chosen', () => {
    assert.equal(chooseClient(clients, 'bips'), 'bips');
  });

  it('falls back to the first client when the saved one is gone or unknown', () => {
    assert.equal(chooseClient(clients, 'someone-else'), 'ana');
    assert.equal(chooseClient(clients, null), 'ana');
  });

  it('has no client when there is no one to choose from', () => {
    assert.equal(chooseClient([], 'ana'), null);
  });
});

describe('day headings', () => {
  it('says Today and Yesterday', () => {
    assert.equal(dayLabel(localDayKey(now), now), 'Today');
    assert.equal(dayLabel('2026-11-28', now), 'Yesterday');
  });

  it('names older days, adding the year only for another year', () => {
    assert.equal(dayLabel('2026-11-23', now), 'Mon 23 Nov');
    assert.equal(dayLabel('2025-11-23', now), 'Sun 23 Nov 2025');
  });

  it('handles the first of the month and of the year', () => {
    const newYear = new Date(2027, 0, 1, 9, 0);
    assert.equal(dayLabel('2026-12-31', newYear), 'Yesterday');
  });

  it('reads both stored dates and times', () => {
    assert.equal(dayKeyOf('2026-11-20'), '2026-11-20');
    assert.equal(dayKeyOf(new Date(2026, 10, 20, 23, 15).toISOString()), '2026-11-20');
  });
});

describe('grouping the list by day', () => {
  const at = (day: number, hour: number) => new Date(2026, 10, day, hour, 0).toISOString();

  it('keeps the order and puts each day under one heading', () => {
    const items = [
      { id: 'a', when: at(29, 14) },
      { id: 'b', when: at(29, 9) },
      { id: 'c', when: at(28, 18) },
      { id: 'd', when: at(23, 10) },
    ];
    const groups = groupByDay(items, (item) => item.when, now);
    assert.deepEqual(
      groups.map((group) => [group.label, group.items.map((item) => item.id)]),
      [
        ['Today', ['a', 'b']],
        ['Yesterday', ['c']],
        ['Mon 23 Nov', ['d']],
      ],
    );
  });

  it('puts items without a date last', () => {
    const groups = groupByDay([{ when: null }, { when: '2026-11-29' }], (item) => item.when, now);
    assert.deepEqual(groups.map((group) => group.label), ['Today', 'No date']);
  });

  it('gives no headings for an empty list', () => {
    assert.deepEqual(groupByDay([], () => null, now), []);
  });
});

describe('the filter button and chip', () => {
  it('summarises the active filters, or nothing when none are on', () => {
    assert.equal(filterSummary('Incident', 'Last 7 days'), 'Incident · Last 7 days');
    assert.equal(filterSummary(null, 'Last 30 days'), 'Last 30 days');
    assert.equal(filterSummary(null, null), null);
  });

  it('counts the filters that are on', () => {
    assert.equal(activeFilterCount(true, true), 2);
    assert.equal(activeFilterCount(false, true), 1);
    assert.equal(activeFilterCount(false, false), 0);
  });
});

describe('documents of one client', () => {
  const doc = (id: string, patientId?: string) =>
    ({ id, title: id, category: 'other', recordedOn: null, ...(patientId ? { patientId } : {}) }) as unknown as HealthRecord;

  it('shows only the chosen client’s documents, plus any without a client', () => {
    const records = [doc('1', 'ana'), doc('2', 'bips'), doc('3')];
    assert.deepEqual(documentsForClient(records, 'ana').map((r) => r.id), ['1', '3']);
  });

  it('shows all documents when no client is chosen', () => {
    assert.equal(documentsForClient([doc('1', 'ana'), doc('2', 'bips')], null).length, 2);
  });
});

describe('small labels', () => {
  it('writes times in 12-hour form', () => {
    assert.equal(clockTime(new Date(2026, 10, 29, 14, 5).toISOString()), '2:05 PM');
    assert.equal(clockTime(new Date(2026, 10, 29, 0, 7).toISOString()), '12:07 AM');
  });

  it('makes initials for the client switcher', () => {
    assert.equal(initials('Ana Patient'), 'AP');
    assert.equal(initials('Bips1'), 'BI');
    assert.equal(initials('  '), '?');
  });
});
