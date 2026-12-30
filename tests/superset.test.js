// Every client, ID and number here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { convertClient, exercises, groupByClient, minutes } from '../js/lib/superset.js';
import { withStarts } from '../js/data/combine.js';
import { clientContext } from '../js/lib/metrics.js';
import { clientFlags } from '../js/lib/flags.js';
import { DEFAULTS } from '../js/lib/settings.js';

const today = '2026-07-15', row = { client_id: 1, name: 'Test Wombat', status: 'active', joined_on: '2026-07-06', shares_wearable: true, url: 'https://www.supersetapp.com/coach/clients/1' };
const at = '2026-07-14T18:00:00.123456+10:00';
const raw = (over = {}) => Object.fromEntries(Object.entries({
  get_client_profile: { training_profile: { 'Primary goal': 'Get stronger', 'Injuries or limitations': 'None', 'Limitation detail': 'Likes mornings' } },
  get_client_program: { programs: [{ program_id: 9, name: 'GYM', workouts: [{ workout_id: 5, day_offset: 0, name: 'MON - Lower' }, { workout_id: 6, day_offset: 1, name: 'TUES - Upper' }] }], assignment_history: [{ program_id: 9, status: 'assigned', assigned_on: '2026-07-13' }, { program_id: 8, status: 'unassigned', assigned_on: '2026-07-13' }] },
  get_client_schedule: { programs: [{ program: 'GYM', assigned_at: '2026-07-13', workouts: [{ day_offset: 0, name: 'MON - Lower', last_completed_at: at, recent_completions: ['2026-07-14'] }, { day_offset: 1, name: 'TUES - Upper', last_completed_at: null, recent_completions: [] }] }] },
  get_client_workouts: { workouts: [{ program_workout_id: 777, name: 'Old title', program_name: 'GYM', completed_at: at, duration: '1:23:49', exercises: [] }] },
  get_client_habits: { from: '2026-07-01', to: '2026-07-15', habits: [{ habit_id: 3, title: 'Walk', goal: '8000 step', days: { '2026-07-14': { completed: true, value: 9000 } } }, { habit_id: 4, title: 'Weigh in', scheduled_days: ['mon', 'fri'], days: { '2026-07-13': { completed: true } } }] },
  get_client_recovery: { from: '2026-07-01', to: '2026-07-15', source: 'apple_health', recovery: [{ date: '2026-07-14', steps: 700, sleep_seconds: 27000 }, { date: '2026-07-13', steps: 0 }, { date: '2026-07-12', resting_hr: 900 }], activities: [{ type: 'RUNNING', date: '2026-07-14', minutes: 30, km: 5, source: 'Garmin Test' }] },
  get_client_checkins: { checkins: [{ form: 'Weekly', due_at: '2026-07-14T09:00:00+10:00', submitted_at: '2026-07-14T20:00:00+10:00', answers: [{ question: 'Current bodyweight?', answer: '80.5 kg' }, { question: 'Any pain this week?', answer: 'Mild, trained as normal' }] }], readiness: [{ submitted_at: '2026-07-14T07:00:00+10:00', answers: [{ answer: '4/5' }] }] },
  ...over,
}).map(([k, data]) => [k, data && [{ data, input: { after: '2026-07-01', limit: 25 } }]]));
const db = c => ({ clients: [c.client], programs: c.programs, planned: c.planned, done: c.done, activities: c.activities, habits: c.habits, habitDays: c.habit_days, readiness: c.readiness, recovery: c.recovery, checkins: c.checkins, connections: c.connections, body: c.body });

test('a completion finds its planned session even after a rename', () => {
  const c = convertClient(row, raw(), today);
  assert.equal(c.done[0].planned_id, '1-w5'); assert.equal(c.done[0].duration_min, 84);
  assert.deepEqual(clientContext(db(c), '1', DEFAULTS, today).sessions.map(s => s.status), ['moved', 'missed']);
  assert.equal(c.programs.length, 1);
});
test('missing readings stay missing and impossible ones are dropped', () => {
  const c = convertClient(row, raw(), today);
  assert.deepEqual(c.recovery.filter(r => r.source === 'apple_health').map(r => [r.date, r.steps, r.sleep_h, r.resting_hr]), [['2026-07-14', 700, 7.5, null]]);
  assert.match(c.warnings.join(), /resting heart rate out of range/);
  assert.equal(c.client.injury, null);
  const [day] = clientContext(db(c), '1', DEFAULTS, today).recovery;
  assert.deepEqual([day.steps, day.steps_other, day.steps_source], [9000, 700, 'superset']);
});
test('bodyweight comes from the check-in, and a mild pain answer still flags', () => {
  const c = convertClient(row, raw(), today);
  assert.deepEqual(c.body.map(b => [b.date, b.weight_kg]), [['2026-07-14', 80.5]]);
  const pain = clientFlags(clientContext(db(c), '1', DEFAULTS, today)).find(f => f.type === 'pain');
  assert.equal(pain.quote, 'Mild, trained as normal');
  for (const no of ['None', 'No', 'N/A', 'nil', '-', 'No pain, all good']) {
    c.checkins[0].answers[1].answer = no;
    assert.equal(clientFlags(clientContext(db(c), '1', DEFAULTS, today)).some(f => f.type === 'pain'), false, no);
  }
});
test('automatic steps do not count as the client logging something', () => {
  const c = convertClient(row, raw(), today);
  assert.deepEqual(c.habit_days.map(d => d.logged_by), ['device', 'client']);
  assert.deepEqual(c.habits.map(h => [h.goal_value, h.goal_unit, h.weekdays]), [[8000, 'steps', null], [null, null, [0, 4]]]);
});
test('a client who never logs anything is flagged from the day they joined', () => {
  const d = { ...db(convertClient(row, raw(), today)), done: [], activities: [], habitDays: [], readiness: [], checkins: [] };
  const f = clientFlags(clientContext(d, '1', DEFAULTS, today)).find(x => x.type === 'quiet');
  assert.match(f.evidence, /since joining on 06 Jul, 2 sessions/);
});
test('one unread section fails the client instead of saving half', () => {
  assert.throws(() => convertClient(row, raw({ get_client_habits: undefined }), today), /missing get_client_habits/);
  assert.throws(() => convertClient(row, raw({ get_client_workouts: { error: 'x' } }), today), /not a list/);
});
test('each set keeps its own planned weight, and empty ticks are not performed', () => {
  const [a, b] = exercises([{ name: 'Squat', prescribed: { sets: '2', reps: '5', weight: '40, 45 kg' }, performed_sets: [{ weight: '45 kg', reps: '5' }, {}] }, { name: 'Ski', prescribed: { weight: 'BW' }, performed_sets: [{ duration: '120' }, { reps: '20m', reps_value: 20, reps_unit: 'm' }, { reps: '0' }] }]);
  assert.deepEqual(a.prescribed.weights_kg, [40, 45]); assert.equal(a.prescribed.weight_kg, null); assert.equal(a.performed.length, 1);
  assert.deepEqual(b.performed.map(p => [p.reps, p.unit]), [[120, 's'], [20, 'm']]); assert.equal(b.prescribed.weight_kg, null);
  assert.equal(minutes('0:02'), 0); assert.equal(minutes('55:54'), 56); assert.equal(minutes(undefined), null);
});
test('a full page of workouts only replaces the days it covers', () => {
  const c = convertClient(row, { ...raw(), get_client_workouts: [{ data: raw().get_client_workouts[0].data, input: { after: '2026-07-01', limit: 1 } }] }, today);
  assert.equal(c.done_from, '2026-07-15');
  assert.equal(convertClient(row, raw(), today).done_from, '2026-07-01');
});
test('batch reads split by client, and cut-short ones are noticed', () => {
  const g = groupByClient([{ tool: 'list_clients', data: { clients: [row] } }, { tool: 'get_client_habits', data: { clients: [{ client: { client_id: 1 }, habits: [] }], unread_client_ids: [2] } }]);
  assert.equal(g.clients.get('1').get_client_habits.length, 1); assert.deepEqual(g.unread, ['2|get_client_habits']);
});
test('setting a start date moves the sessions and brings the program back in', () => {
  const programs = [{ id: 'p', client_id: '1', start_on: '2026-07-13', problem: 'x' }], planned = [{ id: 'a', program_id: 'p', title: 'WED - A', date: '2026-07-15' }, { id: 'b', program_id: 'q', title: 'B', date: '2026-07-15' }];
  const r = withStarts(programs, planned, { 1: { starts: { p: '2026-08-05' } } });
  assert.equal(r.programs[0].problem, null);
  assert.deepEqual(r.planned.map(s => [s.id, s.date]).sort(), [['a', '2026-08-05'], ['b', '2026-07-15']]);
});

// ---- The nightly job
import { redFlags } from '../ops/load.mjs';
import { todo } from '../ops/nightly.mjs';
import { READ_ONLY, supersetTool } from '../ops/superset-tools.mjs';

const read = (tool, tool_input, data) => ({ tool, tool_input, data }), mine = d => ({ client: { client_id: 1 }, ...d });
test('the job asks for the client list, then exactly what is missing', () => {
  assert.deepEqual(todo([], today), [{ tool: 'list_clients', input: { limit: 200, include_archived: true } }]);
  const roster = read('list_clients', {}, { clients: [row, { client_id: 2, name: 'Invited Emu', status: 'invited' }, { client_id: 3, name: 'Old Quokka', status: 'archived_client' }] });
  const first = todo([roster], today);
  assert.equal(first.length, 7); assert.ok(first.every(r => r.input.client_id === 1 && READ_ONLY.has(r.tool)));
  const got = first.map(r => read(r.tool, r.input, mine(r.tool === 'get_client_workouts' ? { workouts: [], next_before: '2026-07-01' } : {})));
  assert.deepEqual(todo([roster, ...got], today).map(r => [r.tool, r.input.before]), [['get_client_workouts', '2026-07-01']]);
  got.push(read('get_client_workouts', { client_id: 1, before: '2026-07-01' }, mine({ workouts: [] })));
  assert.deepEqual(todo([roster, ...got], today), []);
  assert.equal(todo([roster, ...got.slice(1)], today).length, 1);
});
test('red flags use your settings, and never carry the client’s words', () => {
  const c = convertClient(row, raw(), today), f = redFlags(c, {}, today);
  assert.deepEqual(f.map(x => [x.type, x.level]), [['pain', 'red']]);
  assert.ok(!JSON.stringify(f).includes('trained as normal'));
  assert.deepEqual(redFlags(c, {}, today), f);
  c.checkins[0].answers[1].answer = 'Sharp this time';
  assert.notEqual(redFlags(c, {}, today)[0].key, f[0].key);
  const silent = { ...c, done: [], activities: [], habit_days: [], readiness: [], checkins: [] };
  assert.deepEqual(redFlags(silent, {}, today).map(x => x.type), ['quiet']);
  assert.deepEqual(redFlags(silent, { settings: { quiet_days: 30 } }, today), []);
});
test('archived clients leave and trialing clients count as active', () => {
  assert.equal(convertClient({ client_id: 3, name: 'Old Quokka', status: 'archived_client' }, {}, today).client.status, 'archived');
  assert.equal(convertClient({ ...row, status: 'trialing' }, raw(), today).client.status, 'active');
});
test('in the cloud every connector tool must be on the read-only list', () => {
  assert.equal(supersetTool('mcp__claude_ai_Superset__add_client', null, false), 'add_client');
  assert.equal(supersetTool('mcp__1234__add_client', { name: 'Superset' }, false), 'add_client');
  assert.equal(supersetTool('mcp__other__send', null, false), null);
  assert.equal(supersetTool('mcp__other__send', null, true), 'send');
  assert.equal(supersetTool('Bash', null, true), null);
});
