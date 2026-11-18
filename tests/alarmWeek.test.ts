import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_PLANNED_RINGS, PLAN_DAYS_AHEAD, daysToPlan, planRings } from '../src/application/alarmPlan';
import type { Reminder } from '../src/domain/entities/Reminder';

// Monday 12 October 2026, local time.
const at = (hour: number, day = 12) => new Date(2026, 9, day, hour, 0);
const dose = (id: string, time: Date): Reminder => ({
  id, medicineName: `Medicine ${id}`, scheduledAt: time.toISOString(), acknowledged: false,
});

describe('alarms a week ahead', () => {
  it('loads the 7 days after today', () => {
    assert.deepEqual(daysToPlan(at(9)), [
      '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19',
    ]);
    assert.equal(PLAN_DAYS_AHEAD, 7);
  });

  it('crosses month and year ends', () => {
    assert.deepEqual(daysToPlan(new Date(2026, 11, 30, 9), 3), ['2026-12-31', '2027-01-01', '2027-01-02']);
  });

  it('plans a dose six days from now, so alarms keep ringing if the app is not opened', () => {
    const rings = planRings([dose('later', at(8, 18))], at(9, 12));
    assert.equal(rings.length, 1);
  });

  it('does not plan beyond a week', () => {
    assert.deepEqual(planRings([dose('far', at(10, 19))], at(9, 12)), []);
  });

  it('keeps to the phone limit with many doses a day, soonest first', () => {
    const many: Reminder[] = [];
    for (let day = 12; day < 19; day += 1) for (let hour = 10; hour < 22; hour += 1) many.push(dose(`${day}-${hour}`, at(hour, day)));
    const rings = planRings(many, at(9, 12));
    assert.equal(rings.length, MAX_PLANNED_RINGS);
    assert.equal(rings[0].reminderId, '12-10');
    for (let i = 1; i < rings.length; i += 1) assert.ok(rings[i].fireAt >= rings[i - 1].fireAt);
  });
});
