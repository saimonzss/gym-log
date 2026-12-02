// General progress across all exercises. Pure functions over sessions; dates are local 'YYYY-MM-DD'.

const pad = (n) => String(n).padStart(2, '0');
const toDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function addDays(iso, n) {
  const d = toDate(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

// Monday of the week the date falls in.
export function weekStart(iso) {
  return addDays(iso, -((toDate(iso).getDay() + 6) % 7));
}

// Epley estimated one-rep max. Accurate up to about 10 reps, which covers the 8–10 range.
export function epley(weight, reps) {
  return weight * (1 + reps / 30);
}

const doneSets = (s) => s.exercises.flatMap((e) => e.sets.filter((x) => x.done));
const totals = (sessions) => sessions.reduce((acc, s) => {
  for (const x of doneSets(s)) { acc.volume += x.weight * x.reps; acc.sets += 1; }
  return acc;
}, { volume: 0, sets: 0 });

export function weeklyVolume(sessions, todayISO, weeks = 8) {
  const first = addDays(weekStart(todayISO), -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, i) => {
    const week = addDays(first, 7 * i);
    return { week, ...totals(sessions.filter((s) => weekStart(s.date) === week)) };
  });
}

// Last 28 days (today included) against the 28 days before them.
export function windowTotals(sessions, todayISO) {
  const recentFrom = addDays(todayISO, -28);
  const previousFrom = addDays(todayISO, -56);
  return {
    recent: totals(sessions.filter((s) => s.date > recentFrom && s.date <= todayISO)),
    previous: totals(sessions.filter((s) => s.date > previousFrom && s.date <= recentFrom)),
  };
}

// Per weighted exercise: [{ date, best (estimated 1RM), name }] oldest first, sessions with done sets only.
function strengthHistory(sessions) {
  const byEx = new Map();
  for (const s of [...sessions].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    for (const e of s.exercises) {
      const best = Math.max(0, ...e.sets.filter((x) => x.done).map((x) => epley(x.weight, x.reps)));
      if (best <= 0) continue; // nothing done, or bodyweight
      if (!byEx.has(e.exerciseId)) byEx.set(e.exerciseId, []);
      byEx.get(e.exerciseId).push({ date: s.date, best, name: e.name });
    }
  }
  return byEx;
}

// Latest session of each exercise against the newest one at least 28 days older (or its first session
// when there is less history than that).
export function strengthChange(sessions) {
  const perExercise = [];
  for (const [exerciseId, hist] of strengthHistory(sessions)) {
    if (hist.length < 2) continue;
    const latest = hist[hist.length - 1];
    const cutoff = addDays(latest.date, -28);
    const base = [...hist].reverse().find((h) => h.date <= cutoff) || hist[0];
    perExercise.push({ exerciseId, name: latest.name, pct: ((latest.best - base.best) / base.best) * 100 });
  }
  const total = perExercise.length;
  return {
    improved: perExercise.filter((x) => x.pct > 0).length,
    total,
    avgPct: total ? perExercise.reduce((sum, x) => sum + x.pct, 0) / total : 0,
    perExercise,
  };
}

// Exercises whose last 3 or more sessions set no new best estimated 1RM.
export function stalledExercises(sessions, minSessions = 3) {
  const result = [];
  for (const [exerciseId, hist] of strengthHistory(sessions)) {
    let lastBest = 0;
    let max = -Infinity;
    hist.forEach((h, i) => { if (h.best > max) { max = h.best; lastBest = i; } });
    const since = hist.length - 1 - lastBest;
    if (since >= minSessions) result.push({ exerciseId, name: hist[hist.length - 1].name, sessions: since });
  }
  return result;
}
