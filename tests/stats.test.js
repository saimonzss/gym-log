import { test } from 'node:test';
import assert from 'node:assert/strict';
import { epley, weekStart, addDays, weeklyVolume, windowTotals, strengthChange, stalledExercises } from '../src/stats.js';

// session with any number of exercises: { exId: [[weight, reps, done], ...] }
function sess(date, byEx) {
  return {
    id: 's' + date, date, dayIndex: 1, dayName: 'x', finished: true,
    exercises: Object.entries(byEx).map(([id, sets]) => ({
      exerciseId: id, name: 'Name ' + id, targetSets: sets.length, targetReps: 8,
      sets: sets.map(([weight, reps, done = true]) => ({ weight, reps, done })),
    })),
  };
}
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('epley estimates a one-rep max and ignores bodyweight', () => {
  close(epley(60, 10), 80);
  assert.equal(epley(0, 10), 0);
});

test('date helpers: Monday-based week start and day arithmetic in local dates', () => {
  assert.equal(weekStart('2026-12-02'), '2026-11-30'); // Wednesday
  assert.equal(weekStart('2026-12-06'), '2026-11-30'); // Sunday belongs to the week that started Monday
  assert.equal(weekStart('2026-11-30'), '2026-11-30');
  assert.equal(addDays('2026-12-02', -28), '2026-11-04');
  assert.equal(addDays('2026-02-27', 2), '2026-03-01');
});

test('weeklyVolume returns the last N weeks oldest first with done volume and sets', () => {
  const sessions = [
    sess('2026-12-01', { a: [[60, 10], [60, 10], [100, 10, false]] }), // this week: 1200 kg, 2 sets
    sess('2026-11-25', { a: [[50, 8]] }), // previous week: 400 kg
    sess('2026-09-01', { a: [[50, 8]] }), // outside the window
  ];
  const weeks = weeklyVolume(sessions, '2026-12-02', 8);
  assert.equal(weeks.length, 8);
  assert.equal(weeks[7].week, '2026-11-30');
  assert.equal(weeks[0].week, '2026-10-12');
  assert.deepEqual(weeks[7], { week: '2026-11-30', volume: 1200, sets: 2 });
  assert.deepEqual(weeks[6], { week: '2026-11-23', volume: 400, sets: 1 });
  assert.deepEqual(weeks[3], { week: '2026-11-02', volume: 0, sets: 0 });
});

test('windowTotals compares the last 28 days with the 28 before', () => {
  const sessions = [
    sess('2026-12-02', { a: [[60, 10]] }), // recent (today)
    sess('2026-11-05', { a: [[60, 10]] }), // recent (27 days ago)
    sess('2026-11-04', { a: [[50, 10]] }), // previous (28 days ago)
    sess('2026-10-08', { a: [[50, 10]] }), // previous (55 days ago)
    sess('2026-10-07', { a: [[99, 10]] }), // 56 days ago: older than both 28-day windows
  ];
  assert.deepEqual(windowTotals(sessions, '2026-12-02'), {
    recent: { volume: 1200, sets: 2 },
    previous: { volume: 1000, sets: 2 },
  });
});

test('strengthChange compares each exercise latest session with ~4 weeks earlier', () => {
  const sessions = [
    sess('2026-10-20', { a: [[60, 8]], b: [[40, 10]], bw: [[0, 10]] }),
    sess('2026-11-03', { a: [[60, 9]] }), // newest session at least 28 days before a's latest: baseline for a
    sess('2026-11-20', { b: [[40, 8]] }),
    sess('2026-12-01', { a: [[60, 10]], bw: [[0, 12]] }),
  ];
  const r = strengthChange(sessions);
  assert.equal(r.total, 2, 'bodyweight is ignored');
  assert.equal(r.improved, 1);
  const a = r.perExercise.find((x) => x.exerciseId === 'a');
  close(a.pct, (epley(60, 10) - epley(60, 9)) / epley(60, 9) * 100);
  const b = r.perExercise.find((x) => x.exerciseId === 'b'); // only 31 days of b: falls back to b's first session
  close(b.pct, (epley(40, 8) - epley(40, 10)) / epley(40, 10) * 100);
  close(r.avgPct, (a.pct + b.pct) / 2);
});

test('strengthChange needs two sessions of an exercise to compare it', () => {
  assert.deepEqual(strengthChange([sess('2026-12-01', { a: [[60, 10]] })]), { improved: 0, total: 0, avgPct: 0, perExercise: [] });
});

test('stalledExercises: no new best in the last 3 sessions means stalled', () => {
  const stalled = [sess('2026-11-01', { a: [[60, 10]] }), sess('2026-11-08', { a: [[60, 9]] }), sess('2026-11-15', { a: [[60, 10]] }), sess('2026-11-22', { a: [[57.5, 10]] })];
  const progressing = [sess('2026-11-01', { b: [[60, 8]] }), sess('2026-11-08', { b: [[60, 8]] }), sess('2026-11-15', { b: [[60, 8]] }), sess('2026-11-22', { b: [[60, 9]] })];
  const tooFew = [sess('2026-11-08', { c: [[60, 8]] }), sess('2026-11-15', { c: [[60, 8]] }), sess('2026-11-22', { c: [[60, 8]] })];
  const result = stalledExercises([...stalled, ...progressing, ...tooFew]);
  assert.deepEqual(result.map((x) => x.exerciseId), ['a']);
  assert.equal(result[0].name, 'Name a');
  assert.equal(result[0].sessions, 3);
});
