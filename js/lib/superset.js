// Turns one client's raw Superset responses into rows for the database. Pure: no files, no network.
// Anything missing stays missing. Anything that looks wrong is dropped and reported, never corrected.
import { addDays, sydneyDate } from './dates.js';
import { flattenExercises, parseAmount, plainText, resolvePrograms, sessionKind, toKg } from './normalise.js';

const DAY = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const UNIT = { step: 'steps', gram: 'g', hour: 'h', minute: 'min', milliliter: 'mL', liter: 'L', count: '', kilometer: 'km', kilogram: 'kg' };
const APP = { garmin: 'Garmin', apple_health: 'Apple Health', oura: 'Oura' };
const NEEDED = ['get_client_program', 'get_client_schedule', 'get_client_workouts', 'get_client_habits', 'get_client_checkins', 'get_client_profile'];
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d ?? '');
const list = (x, what) => { if (!Array.isArray(x)) throw new Error(`${what} is not a list`); return x; };

// "55:54" is minutes and seconds, "1:23:49" is hours too.
export function minutes(text) {
  const p = String(text ?? '').split(':').map(Number);
  if (p.length < 2 || p.length > 3 || p.some(n => !Number.isFinite(n))) return null;
  const [s, m, h = 0] = p.reverse();
  return Math.round(h * 60 + m + s / 60);
}

function prescription(p = {}) {
  const out = { sets: p.sets == null ? null : Number(p.sets) || null, reps: p.reps ?? null, weight_kg: null };
  const parts = String(p.weight ?? '').match(/^([\d.,\s]+)(kg|lbs?)$/i);
  if (!parts) return out; // bodyweight, or no weight set
  const kgs = parts[1].split(',').map(n => toKg(`${n.trim()} ${parts[2]}`)?.kg ?? null);
  if (new Set(kgs).size === 1) out.weight_kg = kgs[0];
  else out.weights_kg = kgs; // a different weight for each set
  return out;
}

function performedSet(x) {
  const w = toKg(x.weight), amount = x.duration != null ? { value: Number(x.duration), unit: 's' }
    : x.reps_value != null ? { value: x.reps_value, unit: x.reps_unit ?? 'reps' } : parseAmount(x.reps);
  if (!w && !amount?.value) return null; // ticked with nothing recorded, or "0"
  return { weight_kg: w?.kg ?? null, original: x.weight ?? null, reps: amount?.value ?? null, unit: amount?.unit ?? 'reps' };
}

export const exercises = raw => flattenExercises(raw).map(e => ({
  name: plainText(e.name), group: e.group, prescribed: prescription(e.prescribed),
  performed: list(e.performed_sets ?? [], 'performed_sets').map(performedSet).filter(Boolean), comment: e.client_notes ?? null,
}));

function habitRow(h, cid, start) {
  const goal = String(h.goal ?? '').match(/^([\d.]+)\s+(\w+?)s?$/);
  return {
    id: `${cid}-${h.habit_id}`, client_id: cid, title: plainText(h.title), start_on: start,
    goal_value: goal ? +goal[1] : null, goal_unit: goal ? UNIT[goal[2].toLowerCase()] ?? goal[2] : null,
    weekdays: h.scheduled_days?.length ? h.scheduled_days.map(d => DAY.indexOf(d.slice(0, 3).toLowerCase())).sort() : null,
    times_per_week: h.times_per_week ?? null,
  };
}

// Superset also has trialing clients, who train like active ones, and archived ones, who leave the dashboard.
export const statusOf = row => (/archiv|inactive/i.test(row.status) ? 'archived' : row.status === 'trialing' ? 'active' : row.status);
// What the nightly job has to read for one active client.
export const neededFor = row => [...NEEDED, ...(row.shares_wearable ? ['get_client_recovery'] : [])];

// `raw` is { tool: [{ data, input }] } for one client, oldest response first. `row` is their entry in list_clients.
export function convertClient(row, raw, today, { habitStarts = {} } = {}) {
  const cid = String(row.client_id), warnings = [];
  const out = {
    client: { id: cid, name: plainText(row.name), status: statusOf(row), joined_on: row.joined_on ?? null, superset_url: /^https:\/\/www\.supersetapp\.com\//.test(row.url ?? '') ? row.url : null, injury: null, experience: null, goal_text: null },
  };
  if (!cid || !out.client.name) throw new Error('client entry is incomplete');
  if (out.client.status === 'archived') return { ...out, warnings };
  if (!isDate(row.joined_on)) throw new Error('client entry is incomplete');
  if (out.client.status !== 'active') return { ...out, warnings };
  const need = neededFor(row).filter(t => !raw[t]?.length);
  if (need.length) throw new Error(`missing ${need.join(', ')}`);
  if ([...raw.get_client_habits, ...raw.get_client_recovery ?? []].some(x => x.data.by && x.data.by !== 'day')) throw new Error('daily data came back as weekly');
  const latest = t => raw[t].at(-1).data;
  const within = (v, lo, hi, what) => { // out-of-range readings are dropped, not clipped
    if (v == null) return null;
    if (Number.isFinite(v) && v >= lo && v <= hi) return v;
    warnings.push(`${what} out of range`); return null;
  };

  const profile = latest('get_client_profile').training_profile ?? {}, limits = profile['Injuries or limitations'];
  Object.assign(out.client, {
    injury: limits && !/^none$/i.test(limits.trim()) ? [limits, profile['Limitation detail']].filter(Boolean).join('. ') : null,
    experience: profile.Experience ?? null, goal_text: profile['Primary goal'] ?? null,
  });

  // ---- Programs. IDs come from one read and completions from another, joined by name, date and slot.
  const slot = (name, on, w) => [name, on, w.day_offset, w.name].join('|'), finished = new Map();
  for (const p of list(latest('get_client_schedule').programs, 'schedule'))
    for (const w of p.workouts) finished.set(slot(p.program, p.assigned_at, w), w);
  const { programs, assignment_history: history } = latest('get_client_program');
  const assigned = new Map(list(history, 'assignment_history').filter(a => a.status === 'assigned').map(a => [a.program_id, a.assigned_on]));
  const planOf = new Map(); // completion time -> planned session
  const resolved = resolvePrograms(list(programs, 'programs').map(p => {
    const on = assigned.get(p.program_id);
    if (!isDate(on)) throw new Error('a program has no assigned date');
    return { id: `${cid}-${p.program_id}`, name: p.name, assigned_on: on, workouts: p.workouts.map(w => {
      const id = `${cid}-w${w.workout_id}`, seen = finished.get(slot(p.name, on, w));
      if (!seen) warnings.push('a planned session is missing from the schedule');
      if (seen?.last_completed_at) planOf.set(Date.parse(seen.last_completed_at), id);
      return { id, name: w.name, day_offset: w.day_offset, completions: seen?.recent_completions ?? [] };
    }) };
  }));
  out.programs = resolved.map(({ sessions, ...p }) => ({ ...p, client_id: cid }));
  out.planned = resolved.flatMap(p => p.sessions.map(s => ({ ...s, client_id: cid, program_id: p.id })));

  // ---- Completed sessions. If the list hit its limit, only the span it covers is replaced.
  const done = new Map();
  let doneFrom = today;
  for (const { data, input } of raw.get_client_workouts) {
    const ws = list(data.workouts, 'workouts'), oldest = ws.map(w => w.completed_at).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
    const from = ws.length >= (input.limit ?? 10) ? addDays(sydneyDate(oldest), 1) : input.after ?? today;
    if (from < doneFrom) doneFrom = from;
    for (const w of ws) {
      const at = Date.parse(w.completed_at);
      if (!at) throw new Error('a workout has no completion time');
      done.set(at, { id: `${cid}-d${at}`, client_id: cid, planned_id: planOf.get(at) ?? null, completed_at: new Date(at).toISOString(), title: plainText(w.name),
        kind: sessionKind(w.name, w.program_name), duration_min: minutes(w.duration), difficulty: w.client_rated_difficulty ?? null, comment: w.client_notes ?? null, exercises: exercises(w.exercises) });
    }
  }
  out.done = [...done.values()];
  out.done_from = doneFrom;

  // ---- Watch and phone
  const recovery = raw.get_client_recovery ?? [], days = new Map(), activities = [], apps = new Map();
  const saw = (source, date, status) => { const a = apps.get(source); if (!a || date > a.last_data_on) apps.set(source, { client_id: cid, source, label: APP[source] ?? source, status, last_data_on: date }); };
  for (const { data } of recovery) {
    for (const d of list(data.recovery, 'recovery')) {
      const r = { client_id: cid, date: d.date, source: data.source,
        steps: within(d.steps || null, 1, 150000, 'steps'), sleep_h: within(d.sleep_seconds ? Math.round(d.sleep_seconds / 36) / 100 : null, 0, 24, 'sleep'),
        resting_hr: within(d.resting_hr ?? null, 25, 150, 'resting heart rate'), hrv: within(d.hrv ?? null, 1, 400, 'HRV'), active_kcal: within(d.active_calories ?? null, 0, 15000, 'active calories') };
      if ([r.steps, r.sleep_h, r.resting_hr, r.hrv, r.active_kcal].every(v => v == null)) continue;
      days.set(d.date, r);
      saw(data.source, d.date, 'connected');
    }
    const count = {};
    for (const a of list(data.activities ?? [], 'activities')) { // no IDs are given, so the whole window is replaced each time
      const key = `${cid}-${a.date}-${a.type}`, source = /garmin/i.test(a.source ?? '') ? 'garmin' : data.source;
      const id = `${key}-${count[key] = (count[key] ?? 0) + 1}`;
      if (activities.some(x => x.id === id)) continue;
      activities.push({ id, client_id: cid, date: a.date, type: a.type, minutes: a.minutes ?? null, km: a.km ?? null, avg_hr: within(a.avg_hr ?? null, 25, 240, 'heart rate'), device: a.source ?? null, source });
      if (source !== data.source) saw(source, a.date, 'workouts_only'); // only sends workouts, so a quiet week isn't a broken link
    }
  }
  out.recovery = [...days.values()];
  out.activities = activities;
  out.connections = [...apps.values()];
  const window = xs => (xs.length ? { from: xs.map(x => x.data.from).sort()[0], to: xs.map(x => x.data.to).sort().at(-1) } : null);
  out.recovery_window = window(recovery);

  // ---- Habits. Superset doesn't say when one began, so it counts from joining, or from the day it was first seen.
  out.habits = list(latest('get_client_habits').habits, 'habits').map(h => habitRow(h, cid, habitStarts[h.habit_id] ?? row.joined_on));
  const ticks = new Map();
  for (const { data } of raw.get_client_habits) for (const h of data.habits) {
    const auto = h.goal?.endsWith('step') && recovery.length > 0; // step counts fill themselves in, so they don't show the client was here
    for (const [date, d] of Object.entries(h.days ?? {})) {
      if (!isDate(date)) throw new Error('a habit day has no date');
      ticks.set(`${h.habit_id}|${date}`, { client_id: cid, habit_id: `${cid}-${h.habit_id}`, date, completed: d.completed ?? null, value: d.value ?? null, logged_by: auto ? 'device' : 'client' });
      if (auto && d.value) out.recovery.push({ client_id: cid, date, source: 'superset', steps: within(d.value, 1, 150000, 'steps'), sleep_h: null, resting_hr: null, hrv: null, active_kcal: null });
    }
  }
  const known = new Set(out.habits.map(h => h.id));
  out.habit_days = [...ticks.values()].filter(t => known.has(t.habit_id));
  out.habit_window = window(raw.get_client_habits);

  // ---- Check-ins, and the bodyweight and waist typed into them
  const forms = latest('get_client_checkins'), body = new Map();
  out.checkins = list(forms.checkins, 'checkins').map(c => {
    if (!c.due_at) throw new Error('a check-in has no due date');
    const due = sydneyDate(c.due_at), sent = c.submitted_at ? sydneyDate(c.submitted_at) : null;
    for (const a of sent ? c.answers ?? [] : []) {
      const about = /body\s?weight|weigh[- ]?in/i.test(a.question) ? 'weight_kg' : /\bwaist\b/i.test(a.question) ? 'waist_cm' : null;
      const n = String(a.answer ?? '').trim().match(about === 'waist_cm' ? /^(\d+(?:\.\d+)?)\s*(cm)?$/i : /^(\d+(?:\.\d+)?)\s*(kg|lbs?)?$/i);
      if (!about || !n) continue;
      const v = about === 'waist_cm' ? within(+n[1], 40, 200, 'waist') : within(toKg(`${n[1]} ${n[2] ?? 'kg'}`).kg, 30, 250, 'bodyweight');
      if (v != null) body.set(sent, { client_id: cid, date: sent, source: 'superset', weight_kg: null, waist_cm: null, ...body.get(sent), [about]: v });
    }
    return { id: `${cid}-${plainText(c.form).toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${due}`, client_id: cid, due_on: due, submitted_on: sent,
      status: sent ? 'submitted' : due < today ? 'missed' : 'waiting', answers: (c.answers ?? []).map(({ question, answer }) => ({ question, answer })) };
  });
  out.body = [...body.values()];
  const scores = new Map();
  for (const r of [...list(forms.readiness, 'readiness')].sort((a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at))) {
    const m = String(r.answers?.[0]?.answer ?? '').match(/^([1-5])\/5$/), date = sydneyDate(r.submitted_at);
    if (m) scores.set(date, { client_id: cid, date, score: +m[1] }); else warnings.push('a readiness answer was not out of 5');
  }
  out.readiness = [...scores.values()];
  return { ...out, warnings };
}

// Groups saved responses by client. One read can cover one client or several.
export function groupByClient(responses) {
  const clients = new Map(), unread = new Set();
  let roster = null;
  for (const { tool, tool_input: input, data } of responses) {
    if (tool === 'list_clients') {
      if (data.truncated) throw new Error('the client list was cut short');
      roster = list(data.clients, 'client list');
      continue;
    }
    for (const id of data.unread_client_ids ?? []) unread.add(`${id}|${tool}`);
    for (const d of data.client ? [data] : Array.isArray(data.clients) && data.clients[0]?.client ? data.clients : []) {
      const id = String(d.client.client_id), mine = clients.get(id) ?? clients.set(id, {}).get(id);
      (mine[tool] ??= []).push({ data: d, input: input ?? {} });
      unread.delete(`${id}|${tool}`); // read on a later try
    }
  }
  if (!roster) throw new Error('the client list was not read');
  return { roster, clients, unread: [...unread] };
}
