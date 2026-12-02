import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState } from '../src/storage.js';
import {
  localDateISO, startOrResumeSession, prefillSets, suggestWeightIncrease, suggestRepIncrease,
  personalRecord, weightSeries, trainedDates,
} from '../src/logic.js';

// helper: session with one exercise; sets = [[weight, reps, done], ...]
function sess(date, sets, { id = 'ex1', name = 'Press banca', targetSets = 3, targetReps = 8 } = {}) {
  return {
    id: 's-' + date, date, dayIndex: 1, dayName: 'Pecho', finished: true,
    exercises: [{
      exerciseId: id, name, targetSets, targetReps,
      sets: sets.map(([weight, reps, done]) => ({ weight, reps, done })),
    }],
  };
}
const full = (w, r = 8) => [[w, r, true], [w, r, true], [w, r, true]];
const settings = { progressionSessions: 3, progressionStepKg: 2.5, lastBackupAt: null };

test('prefillSets without history gives targetSets empty sets at targetReps', () => {
  const sets = prefillSets([], 'ex1', 3, 8);
  assert.deepEqual(sets, [0, 1, 2].map(() => ({ weight: 0, reps: 8, done: false })));
});

test('prefillSets copies weight and reps from the latest session with done sets, all undone', () => {
  const sessions = [
    sess('2026-11-01', full(50)),
    sess('2026-11-08', [[60, 8, true], [60, 7, true], [55, 6, true]]),
    sess('2026-11-10', [[70, 8, false], [70, 8, false], [70, 8, false]]), // nothing done: ignored
  ];
  assert.deepEqual(prefillSets(sessions, 'ex1', 3, 8), [
    { weight: 60, reps: 8, done: false },
    { weight: 60, reps: 7, done: false },
    { weight: 55, reps: 6, done: false },
  ]);
});

test('prefillSets adjusts to targetSets by repeating last or trimming', () => {
  const sessions = [sess('2026-11-08', [[60, 8, true], [55, 6, true]])];
  const more = prefillSets(sessions, 'ex1', 4, 8);
  assert.equal(more.length, 4);
  assert.deepEqual(more[3], { weight: 55, reps: 6, done: false });
  assert.equal(prefillSets(sessions, 'ex1', 1, 8).length, 1);
});

test('prefillSets matches by exerciseId so renaming does not break history', () => {
  const sessions = [sess('2026-11-08', full(60), { name: 'Nombre viejo' })];
  assert.equal(prefillSets(sessions, 'ex1', 3, 8)[0].weight, 60);
  assert.equal(prefillSets(sessions, 'otro', 3, 8)[0].weight, 0);
});

test('startOrResumeSession returns null on rest day (Sunday)', () => {
  const state = defaultState();
  assert.equal(startOrResumeSession(state, '2026-11-15'), null); // 2026-11-15 is a Sunday
});

test('startOrResumeSession builds session from routine with prefill and copies names/targets', () => {
  const state = defaultState();
  state.routine[1] = { name: 'Pecho y tríceps', rest: false, exercises: [{ id: 'ex1', name: 'Press banca', sets: 3, reps: 8 }] };
  state.sessions.push(sess('2026-11-09', full(60)));
  const s = startOrResumeSession(state, '2026-11-16'); // Monday
  assert.equal(s.date, '2026-11-16');
  assert.equal(s.dayIndex, 1);
  assert.equal(s.dayName, 'Pecho y tríceps');
  assert.equal(s.finished, false);
  assert.equal(s.exercises[0].targetSets, 3);
  assert.equal(s.exercises[0].sets[0].weight, 60);
  assert.equal(s.exercises[0].sets[0].done, false);
});

test('startOrResumeSession resumes the existing session of that date', () => {
  const state = defaultState();
  state.routine[1] = { name: 'Pecho', rest: false, exercises: [{ id: 'ex1', name: 'Press banca', sets: 3, reps: 8 }] };
  const first = startOrResumeSession(state, '2026-11-16');
  state.sessions.push(first);
  const second = startOrResumeSession(state, '2026-11-16');
  assert.equal(second.id, first.id);
});

test('localDateISO uses local time, not UTC', () => {
  assert.equal(localDateISO(new Date(2026, 10, 12, 23, 59)), '2026-11-12');
  assert.equal(localDateISO(new Date(2026, 0, 5, 0, 1)), '2026-01-05');
});

test('personalRecord ignores sets not done', () => {
  const sessions = [sess('2026-11-01', [[60, 8, true], [100, 8, false], [65, 5, true]])];
  assert.equal(personalRecord(sessions, 'ex1'), 65);
  assert.equal(personalRecord(sessions, 'otro'), null);
});

test('weightSeries gives max done weight per session in chronological order', () => {
  const sessions = [sess('2026-11-08', full(62.5)), sess('2026-11-01', [[60, 8, true], [57.5, 8, true], [90, 8, false]])];
  assert.deepEqual(weightSeries(sessions, 'ex1'), [
    { date: '2026-11-01', weight: 60 },
    { date: '2026-11-08', weight: 62.5 },
  ]);
});

test('trainedDates returns dates with at least one done set in the month', () => {
  const sessions = [
    sess('2026-11-01', full(60)),
    sess('2026-11-04', [[60, 8, false]]),
    sess('2026-10-30', full(60)),
    sess('2026-11-08', [[60, 8, true], [60, 8, false]]),
  ];
  assert.deepEqual([...trainedDates(sessions, '2026-11')].sort(), ['2026-11-01', '2026-11-08']);
});

test('sessionStats counts done sets, total sets and volume of done sets only', async () => {
  const { sessionStats } = await import('../src/logic.js');
  const s = sess('2026-11-01', [[60, 8, true], [62.5, 6, true], [100, 8, false]]);
  s.exercises.push({ exerciseId: 'b', name: 'Fondos', targetSets: 2, targetReps: 10, sets: [{ weight: 0, reps: 10, done: true }, { weight: 0, reps: 10, done: false }] });
  assert.deepEqual(sessionStats(s), { done: 3, total: 5, volume: 60 * 8 + 62.5 * 6 });
  assert.deepEqual(sessionStats({ exercises: [] }), { done: 0, total: 0, volume: 0 });
});

// --- today's saved session follows later routine edits ---
function savedToday(state, date) {
  const s = startOrResumeSession(state, date);
  state.sessions.push(s);
  return s;
}
function chestState() {
  const state = defaultState();
  state.routine[1] = { name: 'Pecho', rest: false, exercises: [{ id: 'ex1', name: 'Pres banca', sets: 3, reps: 8 }] };
  state.sessions.push(sess('2026-11-09', full(60)));
  return state;
}

test('resuming today picks up a renamed exercise and day name, keeping sets and id', () => {
  const state = chestState();
  const first = savedToday(state, '2026-11-16');
  first.exercises[0].sets[0].done = true;
  state.routine[1].name = 'Pecho y tríceps';
  state.routine[1].exercises[0].name = 'Press banca';
  const again = startOrResumeSession(state, '2026-11-16');
  assert.equal(again.id, first.id);
  assert.equal(again.dayName, 'Pecho y tríceps');
  assert.equal(again.exercises[0].name, 'Press banca');
  assert.equal(again.exercises[0].sets[0].done, true);
  assert.equal(first.exercises[0].name, 'Pres banca', 'stored session must not be mutated');
});

test('resuming today adds an exercise added to the routine, prefilled, in routine order', () => {
  const state = chestState();
  state.sessions.push({ ...sess('2026-11-02', full(20), { id: 'ex0', name: 'Aperturas' }), id: 'old' });
  savedToday(state, '2026-11-16');
  state.routine[1].exercises.unshift({ id: 'ex0', name: 'Aperturas', sets: 2, reps: 12 });
  const again = startOrResumeSession(state, '2026-11-16');
  assert.deepEqual(again.exercises.map((e) => e.exerciseId), ['ex0', 'ex1']);
  assert.equal(again.exercises[0].sets.length, 2);
  assert.equal(again.exercises[0].sets[0].weight, 20);
  assert.equal(again.exercises[0].sets[0].done, false);
});

test('resuming today drops a removed exercise unless it has done sets', () => {
  const state = chestState();
  state.routine[1].exercises.push({ id: 'ex2', name: 'Fondos', sets: 3, reps: 10 });
  const first = savedToday(state, '2026-11-16');
  first.exercises[0].sets[1].done = true; // ex1 has work done
  state.routine[1].exercises = [];
  const again = startOrResumeSession(state, '2026-11-16');
  assert.deepEqual(again.exercises.map((e) => e.exerciseId), ['ex1']);
});

test('resuming today follows target changes without ever removing a done set', () => {
  const state = chestState();
  const first = savedToday(state, '2026-11-16');
  first.exercises[0].sets[2].done = true;
  first.exercises[0].sets[2].weight = 65;
  state.routine[1].exercises[0].sets = 5;
  state.routine[1].exercises[0].reps = 10;
  let again = startOrResumeSession(state, '2026-11-16');
  assert.equal(again.exercises[0].targetSets, 5);
  assert.equal(again.exercises[0].targetReps, 10);
  assert.equal(again.exercises[0].sets.length, 5);
  assert.deepEqual(again.exercises[0].sets[4], { weight: 65, reps: 8, done: false });

  state.routine[1].exercises[0].sets = 1;
  again = startOrResumeSession(state, '2026-11-16');
  assert.equal(again.exercises[0].sets.length, 3, 'the done third set must survive');
  assert.equal(again.exercises[0].sets[2].done, true);
});

test('resuming a day that became a rest day returns the saved session unchanged', () => {
  const state = chestState();
  const first = savedToday(state, '2026-11-16');
  state.routine[1].rest = true;
  assert.deepEqual(startOrResumeSession(state, '2026-11-16'), first);
});

// --- double progression: reps first, then weight ---
const reps = (w, r) => [[w, r, true], [w, r, true], [w, r, true]]; // 3 done sets, target 3x8 in sess()

test('weight hint after ONE session with every set 2 reps over target', () => {
  assert.deepEqual(suggestWeightIncrease([sess('2026-11-08', reps(60, 10))], 'ex1', settings), { suggest: true, newWeight: 62.5, fromWeight: 60 });
});

test('no weight hint when a set is only 1 rep over target', () => {
  const s = sess('2026-11-08', [[60, 10, true], [60, 10, true], [60, 9, true]]);
  assert.equal(suggestWeightIncrease([s], 'ex1', settings).suggest, false);
});

test('only the latest session counts for the weight hint', () => {
  const sessions = [sess('2026-11-01', reps(60, 10)), sess('2026-11-08', reps(60, 8))];
  assert.equal(suggestWeightIncrease(sessions, 'ex1', settings).suggest, false);
});

test('no weight hint with an unfinished set, mixed weights, or weight 0', () => {
  assert.equal(suggestWeightIncrease([sess('2026-11-08', [[60, 10, true], [60, 10, true], [60, 10, false]])], 'ex1', settings).suggest, false);
  assert.equal(suggestWeightIncrease([sess('2026-11-08', [[60, 10, true], [57.5, 10, true], [60, 10, true]])], 'ex1', settings).suggest, false);
  assert.equal(suggestWeightIncrease([sess('2026-11-08', reps(0, 12))], 'ex1', settings).suggest, false);
});

test('weight hint ignores an untouched current session', () => {
  const sessions = [sess('2026-11-08', reps(60, 10)), sess('2026-11-10', [[60, 8, false], [60, 8, false], [60, 8, false]])];
  assert.equal(suggestWeightIncrease(sessions, 'ex1', settings).suggest, true);
});

test('weight hint step: 2.5 kg from 20 kg up, 2 kg from 10 kg, 1 kg below', () => {
  const step = (w) => suggestWeightIncrease([sess('2026-11-08', reps(w, 10))], 'ex1', settings).newWeight;
  assert.equal(step(20), 22.5);
  assert.equal(step(12), 14);
  assert.equal(step(8), 9);
});

test('rep hint: all sets at target or more but not +2 suggests one more rep than the weakest set', () => {
  const s = sess('2026-11-08', [[60, 9, true], [60, 8, true], [60, 9, true]]);
  assert.deepEqual(suggestRepIncrease([s], 'ex1'), { suggest: true, reps: 9, weight: 60 });
});

test('no rep hint below target, with an unfinished set, or when the weight hint applies', () => {
  assert.equal(suggestRepIncrease([sess('2026-11-08', [[60, 8, true], [60, 7, true], [60, 8, true]])], 'ex1').suggest, false);
  assert.equal(suggestRepIncrease([sess('2026-11-08', [[60, 8, true], [60, 8, true], [60, 8, false]])], 'ex1').suggest, false);
  assert.equal(suggestRepIncrease([sess('2026-11-08', reps(60, 10))], 'ex1').suggest, false);
  assert.equal(suggestRepIncrease([], 'ex1').suggest, false);
});

test('the rep range is always 8 to 10, whatever the routine target says', () => {
  const at12 = (r) => sess('2026-11-08', reps(60, r), { targetReps: 12 });
  assert.equal(suggestWeightIncrease([at12(10)], 'ex1', settings).suggest, true, '10 reps is the top even if the routine says 12');
  assert.deepEqual(suggestRepIncrease([at12(9)], 'ex1'), { suggest: true, reps: 10, weight: 60 });
  assert.equal(suggestRepIncrease([at12(10)], 'ex1').suggest, false);
});

test('rep hints never go above 10 and start only from 8', () => {
  assert.equal(suggestRepIncrease([sess('2026-11-08', reps(60, 7), { targetReps: 6 })], 'ex1').suggest, false);
  assert.deepEqual(suggestRepIncrease([sess('2026-11-08', reps(60, 9))], 'ex1'), { suggest: true, reps: 10, weight: 60 });
});

test('bodyweight (0 kg) stops suggesting reps at 10', () => {
  assert.deepEqual(suggestRepIncrease([sess('2026-11-08', reps(0, 9))], 'ex1'), { suggest: true, reps: 10, weight: 0 });
  assert.equal(suggestRepIncrease([sess('2026-11-08', reps(0, 10))], 'ex1').suggest, false);
});

test('a session with mixed weights (moving up on your own) gives no hint; a clean session at the new weight restarts at 8', () => {
  const mixed = sess('2026-11-08', [[55, 8, true], [50, 8, true], [50, 8, true]]);
  assert.equal(suggestRepIncrease([mixed], 'ex1').suggest, false);
  assert.equal(suggestWeightIncrease([mixed], 'ex1', settings).suggest, false);
  const clean = sess('2026-11-15', reps(55, 8));
  assert.deepEqual(suggestRepIncrease([mixed, clean], 'ex1'), { suggest: true, reps: 9, weight: 55 });
});
