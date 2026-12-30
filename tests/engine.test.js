import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/lib/dates.js';
import * as N from '../js/lib/normalise.js';
import * as M from '../js/lib/metrics.js';
import { clientFlags, isOpen, mentionsPain } from '../js/lib/flags.js';
import { DEFAULTS } from '../js/lib/settings.js';

const today = '2026-07-15'; // Wednesday
const id = 'c1';
const base = (over = {}, client = {}) => ({ clients: [{ id, name: 'Test Wombat', status: 'active', joined_on: '2020-01-01', ...client }], programs: [{ id: 'p', client_id: id, name: 'Block', kind: 'gym', start_on: '2026-01-05' }], ...over });
const plan = (n, date, kind = 'gym') => ({ id: n, client_id: id, program_id: 'p', date, kind, title: n });
const did = (n, at, kind = 'gym', extra = {}) => ({ id: `d${n}`, client_id: id, planned_id: n, completed_at: at, kind, title: n, exercises: [], ...extra });
const ctx = (over, client, t = today) => M.clientContext(base(over, client), id, DEFAULTS, t);

test('no data gives nulls, never zeros or NaN', () => {
  const c = ctx({ programs: [] });
  const o = M.last7(c);
  assert.equal(o.score, null);
  assert.equal(o.sources, 0);
  assert.equal(M.weeklyRate([], today), null);
  assert.equal(M.againstBaseline([], today).now, null);
  assert.deepEqual(clientFlags(c), []);
  assert.doesNotMatch(JSON.stringify([o, M.weeklyScores(c), M.weeklyLoad(c, '2026-07-01', today)]), /NaN|Infinity/);
});
test('one day of data shows as baseline', () => {
  const o = M.last7(ctx({ planned: [plan('a', '2026-07-14')], done: [did('a', '2026-07-14T10:00:00+10:00')] }));
  assert.equal(o.score, null);
  assert.equal(o.baseline, true);
});
test('a full block scores done over due', () => {
  const dates = D.days('2026-06-01', '2026-06-28');
  const o = M.overall(ctx({ planned: dates.map(d => plan(d, d)), done: dates.slice(0, 21).map(d => did(d, `${d}T10:00:00+10:00`)) }), '2026-06-01', '2026-06-28');
  assert.equal(o.score, 75);
  assert.equal(o.sources, 1);
});
test('moved in the same week counts, a later week does not', () => {
  const c = ctx({ planned: [plan('a', '2026-07-06'), plan('b', '2026-07-07')], done: [did('a', '2026-07-09T10:00:00+10:00'), did('b', '2026-07-13T10:00:00+10:00')] });
  assert.deepEqual(c.sessions.map(s => s.status), ['moved', 'late']);
  assert.equal(M.trainingAdherence(c, '2026-07-06', '2026-07-12').pct, 50);
});
test('extras never push the score over 100', () => {
  const c = ctx({ planned: [plan('a', '2026-07-13')], done: [did('a', '2026-07-13T10:00:00+10:00'), did('zz', '2026-07-14T10:00:00+10:00')] });
  const t = M.trainingAdherence(c, '2026-07-13', '2026-07-19');
  assert.equal(t.pct, 100); assert.equal(t.extras, 1);
});
test('today is never counted as missed', () => {
  const c = ctx({ planned: [plan('a', today)] });
  assert.equal(c.sessions[0].status, 'today');
  assert.equal(M.trainingAdherence(c, '2026-07-13', '2026-07-19').due, 0);
});
test('a session finished after midnight belongs to the day before', () => {
  assert.equal(D.trainingDate('2026-07-13T00:40:00+10:00'), '2026-07-12');
  assert.equal(D.trainingDate('2026-07-13T05:00:00+10:00'), '2026-07-13');
});
test('daylight saving changes do not shift dates', () => {
  assert.equal(D.sydneyDate('2026-10-03T13:30:00Z'), '2026-10-03');
  assert.equal(D.sydneyDate('2026-10-04T13:30:00Z'), '2026-10-05');
  assert.equal(D.days('2026-10-01', '2026-10-07').length, 7);
  assert.equal(D.diffDays('2026-04-01', '2026-04-08'), 7);
});
test('weeks run cleanly across a year change', () => {
  assert.equal(D.monday('2027-01-01'), '2026-12-28');
  assert.equal(D.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(N.titleDate('MON 4 JAN - Lower', '2026-12-29'), '2027-01-04');
});
test('lb converts to kg and keeps the original', () => {
  assert.deepEqual(N.toKg('100 lb'), { kg: 45.36, original: '100 lb' });
  assert.equal(N.toKg('72.5 kg').kg, 72.5);
  assert.equal(N.toKg('BW'), null);
});
test('rounded weights count as on plan', () => {
  assert.equal(N.comparedToPlan(72.5, 73), 'on');
  assert.equal(N.comparedToPlan(100, 103), 'above');
  assert.equal(N.comparedToPlan(null, 73), null);
});
test('a ticked habit below its goal is not met', () => {
  const h = { id: 'h', client_id: id, title: '10,000 steps', goal_value: 10000, start_on: '2026-07-08' };
  assert.equal(M.habitMet(h, { completed: true, value: 1754 }), false);
  assert.equal(M.habitMet({ ...h, goal_value: null }, { completed: true }), true);
  const r = M.habitAdherence(ctx({ habits: [h], habitDays: [{ client_id: id, habit_id: 'h', date: '2026-07-10', completed: true, value: 1754 }, { client_id: id, habit_id: 'h', date: '2026-07-11', completed: true, value: 11000 }] }), '2026-07-08', '2026-07-14');
  assert.deepEqual([r.due, r.met, r.logged], [7, 1, 2]);
});
test('an invited client has no score and no flags', () => {
  const c = ctx({ planned: [plan('a', '2026-07-01')] }, { status: 'invited' });
  assert.deepEqual(clientFlags(c), []);
});
test('old weeks are judged against the old macro target', () => {
  const c = ctx({
    targets: [{ client_id: id, start_on: '2026-06-01', kcal: 2500, protein: 150 }, { client_id: id, start_on: '2026-07-10', kcal: 2000, protein: 150 }],
    nutrition: [{ client_id: id, date: '2026-07-09', kcal: 2500, protein: 150 }, { client_id: id, date: '2026-07-11', kcal: 2500, protein: 150 }],
  });
  assert.deepEqual(c.nutrition.map(n => M.nutritionDay(c, n).ok), [true, false]);
});
test('the same run from Garmin and Apple Health counts once', () => {
  const run = { client_id: id, date: '2026-07-14', type: 'RUNNING', km: 5.5 };
  const list = N.dedupeActivities([{ ...run, id: 1, minutes: 38, source: 'apple_health' }, { ...run, id: 2, minutes: 38.5, source: 'garmin' }]);
  assert.equal(list.length, 1); assert.equal(list[0].source, 'garmin');
});
test('a watch run with no tick is likely done, and counts only once confirmed', () => {
  const over = { planned: [plan('r', '2026-07-14', 'run')], activities: [{ id: 'a', client_id: id, date: '2026-07-14', type: 'RUNNING', minutes: 30, km: 5, source: 'garmin' }] };
  const before = ctx(over), after = ctx({ ...over, confirms: { r: 'yes' } });
  assert.equal(before.sessions[0].status, 'likely');
  assert.equal(M.trainingAdherence(before, '2026-07-13', '2026-07-19').done, 0);
  assert.equal(M.trainingAdherence(after, '2026-07-13', '2026-07-19').done, 1);
  assert.equal(before.extras.length, 0);
});
test('a ticked run and its watch recording appear once', () => {
  const c = ctx({ planned: [plan('r', '2026-07-14', 'run')], done: [did('r', '2026-07-14T20:00:00+10:00', 'run', { duration_min: 0 })], activities: [{ id: 'a', client_id: id, date: '2026-07-14', type: 'RUNNING', minutes: 38, km: 5.5, source: 'garmin' }] });
  assert.equal(M.runs(c).length, 1);
  assert.equal(M.fmtPace(M.runs(c)[0].pace), '6:55 /km');
});
test('a source that stops syncing raises one flag', () => {
  const at = (n, last) => clientFlags(ctx({ connections: [{ client_id: id, source: 'garmin', label: 'Garmin', status: 'connected', last_data_on: last }] })).filter(f => f.type === 'sync').length;
  assert.equal(at(0, '2026-07-11'), 1); assert.equal(at(0, '2026-07-13'), 0);
});
test('missing sleep is not poor sleep, and scraps are ignored', () => {
  const c = ctx({ recovery: [{ client_id: id, date: '2026-07-14', sleep_h: 0.27, steps: 10 }, { client_id: id, date: '2026-07-13', steps: 9 }] });
  assert.equal(M.recoverySeries(c, 'sleep_h').length, 0);
  assert.equal(clientFlags(c).some(f => f.type === 'sleep'), false);
});
test('disagreeing steps keep the higher reading and remember the other', () => {
  const [r] = N.mergeRecovery([{ client_id: id, date: today, steps: 3657, source: 'garmin' }, { client_id: id, date: today, steps: 10784, source: 'apple_health' }]);
  assert.deepEqual([r.steps, r.steps_other], [10784, 3657]);
});
test('program dates: titles, rival blocks and mid-week starts', () => {
  const wk = (n, o, c) => ({ id: n + o, name: n, day_offset: o, completions: c });
  const [a, b, d, e] = N.resolvePrograms([
    { id: 1, name: 'GYM NOW', assigned_on: '2026-12-23', workouts: [wk('𝗦𝗔𝗧 - A', 5, ['2026-12-26'])] },
    { id: 2, name: 'GYM LATER', assigned_on: '2026-12-23', workouts: [wk('𝗪𝗘𝗗 - A', 2)] },
    { id: 3, name: 'RUNNING', assigned_on: '2026-12-29', workouts: [wk('𝗧𝗛𝗨𝗥 𝟳 𝗝𝗔𝗡 - Tempo', 3)] },
    { id: 4, name: 'Hybrid', assigned_on: '2026-11-03', workouts: [wk('𝗦𝗔𝗧 - Hyrox', 2)] },
  ]);
  assert.equal(a.start_on, '2026-12-21'); assert.equal(a.problem, null);
  assert.match(b.problem, /Start date needed/);
  assert.equal(d.start_on, '2027-01-04'); assert.equal(d.start_source, 'titles');
  assert.equal(e.start_on, '2026-11-05'); assert.equal(e.sessions[0].date, '2026-11-07');
});
test('the day in the title decides the date when offsets are only an order', () => {
  const wk = (name, day_offset) => ({ id: name + day_offset, name, day_offset });
  const [p] = N.resolvePrograms([{ id: 1, name: 'Hybrid', assigned_on: '2026-12-22', workouts: [wk('WED - A', 0), wk('THUR - B', 1), wk('SAT - C', 2), wk('START HERE - Rules', 4), wk('MON - A', 7), wk('TUES - B', 8), wk('SAT - Race', 9)] }]);
  assert.deepEqual(p.sessions.filter(s => s.kind !== 'onboarding').map(s => s.date), ['2026-12-23', '2026-12-24', '2026-12-26', '2026-12-28', '2026-12-29', '2027-01-02']);
  const [q] = N.resolvePrograms([{ id: 2, name: 'Muddled', assigned_on: '2026-12-22', workouts: [wk('SAT - A', 0), wk('MON - B', 1), wk('TUES - C', 3)] }]);
  assert.match(q.problem, /out of order/);
});
test('programs with a date problem stay out of adherence', () => {
  const c = ctx({ programs: [{ id: 'p', client_id: id, name: 'B', kind: 'gym', problem: 'x', assigned_on: '2026-07-01' }], planned: [plan('a', '2026-07-13')] });
  assert.equal(c.sessions.length, 0);
});
test('warm-ups stay out of volume and strength', () => {
  const set = kg => ({ weight_kg: kg, reps: 5, unit: 'reps' });
  const ex = N.flattenExercises([{ name: 'Warm-up', group: 'warmup', exercises: [{ name: 'Goblet Squat', performed: [set(20)] }] }, { name: 'B', group: 'custom', exercises: [{ name: 'Squat', performed: [set(100), { weight_kg: null, reps: 5, unit: 'reps' }] }] }]);
  const c = ctx({ done: [did('a', '2026-07-13T10:00:00+10:00', 'gym', { exercises: ex })] });
  assert.equal(M.weeklyLoad(c, '2026-07-13', today)[0].tonnage, 500);
  assert.deepEqual([...M.strengthSeries(c).keys()], ['Squat']);
});
test('pain words flag, "no pain" does not', () => {
  assert.equal(mentionsPain('Sharp pain in my knee'), true);
  assert.equal(mentionsPain('left shoulder felt a bit sore'), true);
  assert.equal(mentionsPain('No pain today, felt great'), false);
  assert.equal(mentionsPain('Quads are sore from Monday'), false);
});
test('reviewed flags return only when the facts change', () => {
  const f = { key: 'k', sig: '2' };
  assert.equal(isOpen(f, { k: { reviewed_sig: '2' } }, today), false);
  assert.equal(isOpen(f, { k: { reviewed_sig: '1' } }, today), true);
  assert.equal(isOpen(f, { k: { snoozed_until: '2026-07-16' } }, today), false);
  assert.equal(isOpen(f, { k: { snoozed_until: today } }, today), true);
});
test('weekly rate needs three weigh-ins in each week', () => {
  const p = (d, v) => ({ date: d, value: v });
  const good = [p('2026-07-02', 80), p('2026-07-04', 80), p('2026-07-06', 80), p('2026-07-09', 79.2), p('2026-07-11', 79.2), p('2026-07-13', 79.2)];
  assert.equal(M.weeklyRate(good, '2026-07-13').toFixed(1), '-1.0');
  assert.equal(M.weeklyRate(good.slice(1), '2026-07-13'), null);
});
