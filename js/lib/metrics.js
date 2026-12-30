// All scores. Pure functions: the browser and the nightly job run exactly this code.
// A result of null means "no data". It never means zero.
import { addDays, days, diffDays, maxDate, minDate, monday, trainingDate, weekday } from './dates.js';
import { DEFAULTS } from './settings.js';
import { activityKind, dedupeActivities, mergeRecovery } from './normalise.js';

export const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const pct = (n, d) => (d ? (n / d) * 100 : null);
const by = (list, id) => (list ?? []).filter(x => x.client_id === id);

// Everything known about one client, cleaned and matched up.
export function clientContext(db, id, settings = DEFAULTS, today) {
  const client = db.clients.find(c => c.id === id);
  const opts = db.clientSettings?.[id] ?? {};
  const programs = by(db.programs, id);
  const good = new Set(programs.filter(p => !p.problem).map(p => p.id));
  const done = by(db.done, id).map(d => ({ ...d, date: trainingDate(d.completed_at, settings.rollover_hour) }));
  const activities = dedupeActivities(by(db.activities, id));
  // Nothing is due before the client joined or was given the program, unless they did it anyway.
  const given = new Map(programs.map(p => [p.id, maxDate(client.joined_on ?? '', p.assigned_on ?? '')])), ticked = new Set(done.map(d => d.planned_id));
  const planned = by(db.planned, id).filter(p => p.kind !== 'onboarding' && good.has(p.program_id) && (p.date >= given.get(p.program_id) || ticked.has(p.id)));
  const ctx = {
    client, opts, settings, today, programs,
    done: done.filter(d => d.kind !== 'onboarding'),
    activities,
    habits: by(db.habits, id), habitDays: by(db.habitDays, id),
    readiness: by(db.readiness, id).sort((a, b) => (a.date < b.date ? -1 : 1)),
    recovery: mergeRecovery(by(db.recovery, id)).sort((a, b) => (a.date < b.date ? -1 : 1)),
    nutrition: by(db.nutrition, id).sort((a, b) => (a.date < b.date ? -1 : 1)),
    targets: by(db.targets, id).sort((a, b) => (a.start_on < b.start_on ? -1 : 1)),
    body: by(db.body, id).sort((a, b) => (a.date < b.date ? -1 : 1)),
    checkins: by(db.checkins, id).sort((a, b) => (a.due_on < b.due_on ? 1 : -1)),
    connections: by(db.connections, id).sort((a, b) => a.source.localeCompare(b.source)),
    confirms: db.confirms ?? {},
  };
  Object.assign(ctx, matchSessions(ctx, planned));
  ctx.first_day = [ctx.sessions[0]?.date, ctx.nutrition[0]?.date, ...ctx.habits.map(h => h.start_on)].filter(Boolean).sort()[0] ?? null;
  return ctx;
}

// Pairs planned sessions with completions and watch recordings.
function matchSessions({ done, activities, confirms, today }, planned) {
  const byPlan = new Map(done.filter(d => d.planned_id).map(d => [d.planned_id, d]));
  const free = [...activities];
  const takeActivity = (date, kind) => {
    const i = free.findIndex(a => a.date === date && activityKind(a) === kind);
    return i < 0 ? null : free.splice(i, 1)[0];
  };
  const doneWithWatch = new Map(done.map(d => [d.id, takeActivity(d.date, d.kind)]));
  const sessions = planned.map(p => {
    const d = byPlan.get(p.id);
    const s = { ...p, done: d ?? null, activity: d ? doneWithWatch.get(d.id) : null };
    if (d) s.status = d.date === p.date ? 'done' : monday(d.date) === monday(p.date) ? 'moved' : 'late';
    else if (p.date > today) s.status = 'upcoming';
    else {
      s.activity = takeActivity(p.date, p.kind);
      const answer = confirms[p.id];
      s.status = s.activity && answer === 'yes' ? 'confirmed'
        : s.activity && answer !== 'no' ? 'likely'
        : p.date === today ? 'today' : 'missed';
    }
    return s;
  }).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const plannedIds = new Set(planned.map(p => p.id));
  const extras = [
    ...done.filter(d => !plannedIds.has(d.planned_id)).map(d => ({ id: d.id, date: d.date, title: d.title, kind: d.kind, done: d, activity: doneWithWatch.get(d.id), status: 'extra' })),
    ...free.filter(a => ['run', 'gym'].includes(activityKind(a)) && a.minutes >= 10)
      .map(a => ({ id: a.id, date: a.date, title: activityKind(a) === 'run' ? 'Run on watch' : 'Strength on watch', kind: activityKind(a), done: null, activity: a, status: 'extra' })),
  ];
  return { sessions, extras };
}

const COUNTS = new Set(['done', 'moved', 'confirmed']);

// Sessions due up to yesterday. Early finishes count; extras are listed but never lift the score.
export function trainingAdherence(ctx, from, to, kind) {
  const yesterday = addDays(ctx.today, -1);
  const list = ctx.sessions.filter(s => s.date >= from && s.date <= to && (!kind || s.kind === kind)
    && (s.date <= yesterday || COUNTS.has(s.status)));
  const done = list.filter(s => COUNTS.has(s.status));
  return {
    due: list.length, done: done.length, pct: pct(done.length, list.length),
    moved: list.filter(s => s.status === 'moved').length,
    missed: list.filter(s => s.status === 'missed' || s.status === 'late').length,
    likely: list.filter(s => s.status === 'likely').length,
    extras: ctx.extras.filter(e => e.date >= from && e.date <= to && (!kind || e.kind === kind)).length,
  };
}

// The tick alone can be wrong, so a value is always compared with the goal.
export function habitMet(habit, day) {
  if (!day) return null;
  if (day.value != null && habit.goal_value != null) return day.value >= habit.goal_value;
  return day.completed == null ? null : day.completed === true;
}
const isProtein = h => /protein/i.test(h.title);

export function habitAdherence(ctx, from, to, { skipProtein = false, only } = {}) {
  const end = minDate(to, addDays(ctx.today, -1));
  let due = 0, met = 0, logged = 0;
  const habits = only ? [only] : ctx.habits.filter(h => !(skipProtein && isProtein(h)));
  for (const h of habits) {
    const log = new Map(ctx.habitDays.filter(d => d.habit_id === h.id).map(d => [d.date, d]));
    const stop = h.end_on ? minDate(end, addDays(h.end_on, -1)) : end; // removed in Superset
    const span = days(maxDate(from, h.start_on), stop);
    if (h.times_per_week) {
      for (const sunday of span.filter(d => weekday(d) === 6)) {
        const week = days(maxDate(addDays(sunday, -6), h.start_on), sunday).map(d => habitMet(h, log.get(d)));
        const target = Math.min(h.times_per_week, week.length);
        due += target;
        met += Math.min(target, week.filter(x => x === true).length);
        logged += Math.min(target, week.filter(x => x !== null).length);
      }
      continue;
    }
    for (const d of span) {
      if (h.weekdays && !h.weekdays.includes(weekday(d))) continue;
      due++;
      const m = habitMet(h, log.get(d));
      if (m !== null) logged++;
      if (m) met++;
    }
  }
  return { due, met, logged, pct: pct(met, due), logging: pct(logged, due) };
}

export const targetOn = (ctx, date) => ctx.targets.filter(t => t.start_on <= date).at(-1) ?? null;

export function nutritionDay(ctx, n) {
  const t = targetOn(ctx, n.date);
  if (!t || n.kcal == null) return null;
  const kcalOk = Math.abs(n.kcal - t.kcal) <= t.kcal * ctx.settings.kcal_tolerance / 100;
  const proteinOk = n.protein != null && n.protein >= t.protein * ctx.settings.protein_floor / 100;
  return { kcalOk, proteinOk, ok: kcalOk && proteinOk };
}

export function nutritionAdherence(ctx, from, to) {
  const end = minDate(to, addDays(ctx.today, -1));
  const span = Math.max(0, diffDays(from, end) + 1);
  if (ctx.nutrition.length) {
    const list = ctx.nutrition.filter(n => n.date >= from && n.date <= end && n.kcal != null);
    const judged = list.map(n => nutritionDay(ctx, n)).filter(Boolean);
    return { mode: 'full', days: span, logged: list.length, hit: judged.filter(j => j.ok).length, judged: judged.length, pct: pct(judged.filter(j => j.ok).length, judged.length) };
  }
  const habit = ctx.habits.find(isProtein);
  if (habit) {
    const h = habitAdherence(ctx, from, to, { only: habit });
    if (h.logged) return { mode: 'protein', days: span, logged: h.logged, hit: h.met, judged: h.logged, pct: pct(h.met, h.logged) };
  }
  return { mode: null, days: span, logged: 0, hit: 0, judged: 0, pct: null };
}

// Weighted score. Missing parts drop out and the rest are re-weighted.
export function overall(ctx, from, to) {
  const s = ctx.settings;
  const training = trainingAdherence(ctx, from, to);
  const nutrition = nutritionAdherence(ctx, from, to);
  const habits = habitAdherence(ctx, from, to, { skipProtein: nutrition.mode === 'protein' });
  const parts = [
    ['Training', training.pct, s.w_training],
    ['Nutrition', nutrition.pct, s.w_nutrition],
    ['Habits', habits.logged ? habits.pct : null, s.w_habits],
  ].map(([name, value, weight]) => ({ name, value, weight }));
  const have = parts.filter(p => p.value != null && p.weight > 0);
  const weight = have.reduce((a, p) => a + p.weight, 0);
  const history = ctx.first_day ? diffDays(ctx.first_day, minDate(ctx.today, addDays(to, 1))) : 0;
  const score = weight ? have.reduce((a, p) => a + p.value * p.weight, 0) / weight : null;
  return {
    score: history < s.baseline_days ? null : score,
    baseline: !!ctx.first_day && history < s.baseline_days && ctx.client.status !== 'invited',
    history: Math.max(0, history), parts, sources: have.length, training, nutrition, habits,
  };
}

export function band(score, s = DEFAULTS) {
  if (score == null) return { key: 'none', word: 'No data' };
  const r = Math.round(score);
  return r >= s.green_from ? { key: 'green', word: 'On track' } : r >= s.amber_from ? { key: 'amber', word: 'Watch' } : { key: 'red', word: 'Slipping' };
}

export const last7 = ctx => overall(ctx, addDays(ctx.today, -7), addDays(ctx.today, -1));
export const prior7 = ctx => overall(ctx, addDays(ctx.today, -14), addDays(ctx.today, -8));

export function weeklyScores(ctx, weeks = 12) {
  const start = addDays(monday(ctx.today), -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, i) => {
    const from = addDays(start, i * 7);
    return { from, to: addDays(from, 6), ...overall(ctx, from, addDays(from, 6)) };
  });
}
// The four full weeks before the last seven days.
export function fourWeekAverage(ctx) {
  const xs = [1, 2, 3, 4].map(i => overall(ctx, addDays(ctx.today, -7 * (i + 1)), addDays(ctx.today, -7 * i - 1)).score).filter(x => x != null);
  return xs.length === 4 ? mean(xs) : null;
}

// ---- Body
export const weights = ctx => ctx.body.filter(b => b.weight_kg != null).map(b => ({ date: b.date, value: b.weight_kg, source: b.source }));

// Trailing average that needs at least `min` readings, so a gap stays a gap.
export function rolling(points, window = 7, min = 3) {
  return points.map(p => {
    const xs = points.filter(q => q.date <= p.date && diffDays(q.date, p.date) < window).map(q => q.value);
    return { date: p.date, value: xs.length >= min ? mean(xs) : null };
  }).filter(p => p.value != null);
}

// % of bodyweight per week. Both weeks need three weigh-ins.
export function weeklyRate(points, end) {
  const a = points.filter(p => p.date <= end && p.date > addDays(end, -7)).map(p => p.value);
  const b = points.filter(p => p.date <= addDays(end, -7) && p.date > addDays(end, -14)).map(p => p.value);
  if (a.length < 3 || b.length < 3) return null;
  return ((mean(a) - mean(b)) / mean(b)) * 100;
}

// ---- Strength
export const e1rm = (kg, reps) => (kg == null || !reps || reps > 10 ? null : reps === 1 ? kg : kg * (1 + reps / 30));

export function strengthSeries(ctx) {
  const lifts = new Map();
  for (const d of [...ctx.done].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    for (const ex of d.exercises ?? []) {
      if (ex.group !== 'main') continue;
      const sets = ex.performed.filter(x => x.weight_kg != null && x.unit === 'reps' && x.reps);
      const est = sets.map(x => e1rm(x.weight_kg, x.reps)).filter(x => x != null);
      if (!est.length) continue;
      const best = sets.reduce((a, b) => (b.weight_kg > a.weight_kg || (b.weight_kg === a.weight_kg && b.reps > a.reps) ? b : a));
      if (!lifts.has(ex.name)) lifts.set(ex.name, []);
      lifts.get(ex.name).push({ date: d.date, e1rm: Math.max(...est), best_kg: best.weight_kg, best_reps: best.reps, deload: /deload|taper/i.test(d.title) });
    }
  }
  return lifts;
}

export function weeklyLoad(ctx, from, to) {
  const out = [];
  for (let w = monday(from); w <= to; w = addDays(w, 7)) {
    const list = ctx.done.filter(d => monday(d.date) === w);
    const main = list.flatMap(d => (d.exercises ?? []).filter(e => e.group === 'main'));
    const sets = main.flatMap(e => e.performed);
    const timed = list.filter(d => d.duration_min >= 1);
    out.push({
      from: w, sessions: list.length, sets: sets.length,
      tonnage: Math.round(sets.filter(s => s.weight_kg != null && s.unit === 'reps').reduce((a, s) => a + s.weight_kg * s.reps, 0)),
      minutes: timed.length ? Math.round(timed.reduce((a, d) => a + d.duration_min, 0)) : null,
    });
  }
  return out;
}

// Watch data first, then what the client typed. Pace always comes from distance and time.
export function runs(ctx) {
  const rows = [];
  const add = (date, title, km, minutes, hr, source) => rows.push({ date, title, km, minutes, hr, source, pace: km && minutes ? minutes / km : null });
  const used = new Set();
  for (const s of [...ctx.sessions, ...ctx.extras]) {
    if (s.kind !== 'run' || (!s.done && !s.activity) || s.status === 'missed') continue;
    if (s.done && used.has(s.done.id)) continue;
    if (s.done) used.add(s.done.id);
    if (s.activity) add(s.activity.date, s.title, s.activity.km ?? null, s.activity.minutes, s.activity.avg_hr ?? null, s.activity.source);
    else {
      const metres = (s.done.exercises ?? []).filter(e => e.group === 'main').flatMap(e => e.performed).filter(x => x.unit === 'm' || x.unit === 'km');
      const km = metres.length ? metres.reduce((a, x) => a + (x.unit === 'km' ? x.reps : x.reps / 1000), 0) : null;
      add(s.done.date, s.title, km, null, null, 'superset');
    }
  }
  return rows.sort((a, b) => (a.date < b.date ? -1 : 1));
}
export const fmtPace = p => { if (p == null) return '–'; const s = Math.round(p * 60); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} /km`; };

// ---- Recovery
export function recoverySeries(ctx, field) {
  return ctx.recovery.filter(r => r[field] != null && (field !== 'sleep_h' || r.sleep_h >= ctx.settings.min_sleep_record))
    .map(r => ({ date: r.date, value: r[field], source: (field === 'steps' && r.steps_source) || r.source, other: field === 'steps' ? r.steps_other : undefined }));
}
// Last 7 full days against the 28 before them.
export function againstBaseline(points, today, need = 14) {
  const recent = points.filter(p => p.date < today && p.date >= addDays(today, -7)).map(p => p.value);
  const base = points.filter(p => p.date < addDays(today, -7) && p.date >= addDays(today, -35)).map(p => p.value);
  const enough = recent.length + base.length >= need && base.length > 0;
  return { now: mean(recent), n: recent.length, base: enough ? mean(base) : null, change: enough && recent.length ? mean(recent) - mean(base) : null };
}
export const readinessPoints = ctx => ctx.readiness.map(r => ({ date: r.date, value: r.score, source: 'superset' }));

// ---- Goals. Projects the pace so far to the target date.
export function goalProgress(ctx) {
  const g = ctx.opts;
  if (g.goal_start == null || g.goal_target == null || !g.goal_start_on || !g.goal_by) return null;
  let current = g.goal_current ?? null, as_of = g.goal_current_on ?? null;
  if (g.goal_metric === 'weight') {
    const avg = rolling(weights(ctx)).at(-1) ?? weights(ctx).at(-1);
    current = avg?.value ?? null; as_of = avg?.date ?? null;
  } else if (g.goal_metric?.startsWith('lift:')) {
    const last = strengthSeries(ctx).get(g.goal_metric.slice(5))?.at(-1);
    current = last?.e1rm ?? null; as_of = last?.date ?? null;
  }
  if (current == null || as_of == null) return { ...g, current: null, label: 'No data yet' };
  const total = g.goal_target - g.goal_start;
  const span = diffDays(g.goal_start_on, g.goal_by);
  const elapsed = diffDays(g.goal_start_on, as_of);
  const fraction = total ? (current - g.goal_start) / total : 1;
  if (fraction >= 1) return { ...g, current, as_of, fraction, label: 'Reached' };
  if (elapsed < 14) return { ...g, current, as_of, fraction, label: 'Too early to say' };
  const projected = fraction * span / elapsed;
  return { ...g, current, as_of, fraction, projected, label: projected >= 1.1 ? 'Ahead' : projected >= 0.9 ? 'On track' : 'Behind' };
}

export function currentBlock(ctx) {
  const live = ctx.programs.filter(p => p.kind !== 'onboarding' && p.start_on && p.start_on <= ctx.today);
  const running = live.map(p => ({ ...p, last: ctx.sessions.filter(s => s.program_id === p.id).at(-1)?.date })).filter(p => p.last && p.last >= monday(ctx.today));
  const p = running.sort((a, b) => (a.kind === 'gym' ? -1 : 1) - (b.kind === 'gym' ? -1 : 1))[0];
  if (!p) return null;
  return { name: p.name, start_on: p.start_on, week: Math.floor(diffDays(p.start_on, ctx.today) / 7) + 1, weeks: Math.floor(diffDays(p.start_on, p.last) / 7) + 1 };
}

export const lastTrained = ctx => [...ctx.done.map(d => d.date), ...ctx.activities.filter(a => ['run', 'gym'].includes(activityKind(a))).map(a => a.date)].sort().at(-1) ?? null;
