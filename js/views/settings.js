import { fmt, fmtTime } from '../lib/dates.js';
import { DEFAULTS, SETTINGS } from '../lib/settings.js';
import { btn, card, chip, empty, field, h, modal, select, table, toast } from '../ui.js';

let who = null;
const TYPES = ['Online', 'In-person', 'Hybrid'], GOALS = [['', 'Not set'], ['cut', 'Cut'], ['gain', 'Gain'], ['maintain', 'Maintain'], ['performance', 'Performance']];
const STATES = [['normal', 'Normal'], ['loading', 'Loading'], ['empty', 'No clients'], ['error', 'Can’t connect'], ['stale', 'Data 30 hours old'], ['very-stale', 'Data 60 hours old']];

export function settings(app) {
  return h('div', { class: 'stack' }, h('h1', null, 'Settings'), details(app), manual(app), thresholds(app), coverage(app), exports(app), app.demo ? preview(app) : account(app));
}

function details(app) {
  const people = app.clients({ self: true });
  if (!people.length) return null;
  if (!people.some(c => c.id === who)) who = people[0].id;
  const o = app.db.clientSettings[who] ?? {}, ctx = app.ctx(who), inputs = {};
  const text = (k, label, type = 'text') => field(label, inputs[k] = h('input', { type: type === 'number' ? 'text' : type, inputmode: type === 'number' ? 'decimal' : null, 'data-kind': type, value: o[k] ?? '' }));
  const pick = (k, label, options) => field(label, inputs[k] = select(options, o[k] ?? ''));
  const lifts = [...new Set(ctx.done.flatMap(d => d.exercises.filter(e => e.group === 'main' && e.performed.some(p => p.weight_kg != null)).map(e => e.name)))].sort();
  const logs = h('input', { type: 'checkbox', checked: !!o.logs_nutrition });
  const starts = {}, programs = ctx.programs;
  const save = () => {
    const patch = { logs_nutrition: logs.checked };
    for (const [k, el] of Object.entries(inputs)) {
      const v = el.value.trim();
      if (el.dataset.kind === 'number' && v) {
        const n = Number(v.replace(',', '.'));
        if (!Number.isFinite(n)) { el.focus(); return toast('Goal values must be numbers'); }
        patch[k] = n;
      } else patch[k] = k === 'tags' ? v.split(',').map(x => x.trim()).filter(Boolean) : v || null;
    }
    patch.goal_unit = patch.goal_metric === 'weight' || patch.goal_metric?.startsWith('lift:') ? 'kg' : null;
    patch.starts = { ...o.starts };
    for (const [id, el] of Object.entries(starts)) { const p = programs.find(x => x.id === id); if (el.value && (p.problem || el.value !== p.start_on)) patch.starts[id] = el.value; }
    app.save(st => st.patchClient(who, patch), 'Client details saved');
  };
  return card('Client details', 'Superset doesn’t supply these, so you keep them here. The nightly refresh never changes them.', h('form', { class: 'stack', onsubmit: e => { e.preventDefault(); save(); } },
    h('div', { class: 'form' }, field('Client', select(people.map(c => [c.id, c.name]), who, v => { who = v; app.render(); }))),
    h('div', { class: 'form' }, pick('type', 'Client type', [['', 'Not set'], ...TYPES.map(t => [t, t])]), pick('goal_type', 'Goal type', GOALS), text('goal', 'Goal in words'), text('tags', 'Tags, separated by commas')),
    h('div', { class: 'form' }, pick('goal_metric', 'Measured by', [['', 'Words only'], ['weight', 'Bodyweight'], ...lifts.map(l => [`lift:${l}`, `${l}, estimated 1RM`])]), text('goal_start', 'Start value', 'number'), text('goal_target', 'Target value', 'number'), text('goal_start_on', 'Started on', 'date'), text('goal_by', 'Target date', 'date')),
    h('div', { class: 'form' }, text('event_name', 'Next event'), text('event_on', 'Event date', 'date')),
    h('label', { class: 'row', style: { 'min-height': '44px' } }, logs, 'Meant to log food'),
    programs.length > 0 && h('div', { class: 'stack-s' }, h('h3', null, 'Program start dates'), h('p', { class: 'small muted' }, 'Superset gives the date a program was assigned, not when it starts. Correct any that look wrong.'),
      h('div', { class: 'form' }, programs.map(p => field(`${p.name}${p.problem ? ' (needed)' : ''}`, starts[p.id] = h('input', { type: 'date', value: p.problem ? '' : p.start_on ?? '' }))))),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'submit' }, 'Save details'), btn('Delete all data for this client', () => remove(app, who), { kind: 'danger' }))));
}

function remove(app, id) {
  const c = app.db.clients.find(x => x.id === id), check = h('input', { autocomplete: 'off' });
  const go = btn('Delete permanently', async () => { if (await app.save(st => st.deleteClient(id), `${c.name} deleted from the dashboard`)) box.close(); }, { kind: 'danger', disabled: true });
  check.addEventListener('input', () => { go.disabled = check.value.trim() !== c.name; });
  const box = modal(`Delete ${c.name}?`, h('p', { class: 'serif' }, 'This removes their synced data, your notes, actions, targets and entries from this dashboard. It can’t be undone. Superset isn’t touched.'), field(`Type ${c.name} to confirm`, check), h('div', { class: 'row' }, btn('Keep client', () => box.close()), go));
}

function manual(app) {
  const name = h('input', { required: true, autocomplete: 'off' }), type = select(TYPES, 'In-person');
  return card('Add a manual client', 'For people who aren’t in Superset. They’re labelled Manual and never merged automatically.', h('form', { class: 'form', onsubmit: e => {
    e.preventDefault();
    const id = `manual-${crypto.randomUUID()}`, label = name.value.trim();
    if (!label) return;
    who = id;
    app.save(async st => { await st.addRow('clients', { id, name: label, status: 'manual', is_self: false, joined_on: app.db.today }); await st.patchClient(id, { type: type.value }); }, `${label} added`);
  } }, field('Name', name), field('Client type', type), h('button', { class: 'btn', type: 'submit' }, 'Add client')));
}

function thresholds(app) {
  const inputs = {}, s = app.db.settings;
  const save = () => {
    const next = {};
    for (const [k, el] of Object.entries(inputs)) {
      const n = Number(el.value.replace(',', '.'));
      if (!el.value.trim() || !Number.isFinite(n) || n < 0) { el.focus(); return toast('Use a number of 0 or more'); }
      next[k] = n;
    }
    if (next.w_training + next.w_nutrition + next.w_habits <= 0) return toast('At least one weight must be above 0');
    if (next.green_from <= next.amber_from) return toast('On track must start higher than Watch');
    app.save(async st => { for (const [k, v] of Object.entries(next)) if (v !== s[k]) await st.setKey('settings', k, v === DEFAULTS[k] ? null : v); }, 'Thresholds saved');
  };
  return card('Thresholds', 'Starting points based on coaching judgement, not published cut-offs. Changes apply to past weeks too.', h('form', { class: 'stack', onsubmit: e => { e.preventDefault(); save(); } },
    SETTINGS.map(([group, rows]) => h('fieldset', { class: 'stack-s' }, h('legend', null, h('h3', null, group)), h('div', { class: 'form' }, rows.map(([k, , unit, label]) => field(`${label} (${unit})`, inputs[k] = h('input', { type: 'text', inputmode: 'decimal', value: s[k] })))))),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'submit' }, 'Save thresholds'), btn('Restore defaults', () => app.save(async st => { for (const k of Object.keys(DEFAULTS)) if (s[k] !== DEFAULTS[k]) await st.setKey('settings', k, null); }, 'Defaults restored')))));
}

function coverage(app) {
  const people = app.clients({ self: true, invited: false }), run = app.db.syncRuns[0];
  const span = (list, key = 'date') => { const d = list.map(x => x[key]).filter(Boolean).sort(); return d.length ? h('div', null, `${d.length}`, h('div', { class: 'small muted' }, `to ${fmt(d.at(-1))}`)) : h('span', { class: 'muted' }, 'None'); };
  return card('Data coverage', 'How many records exist for each client, and the date of the latest.', run && h('p', { class: 'muted' }, `Last refresh: ${run.status === 'ok' ? 'all good' : run.status}, ${fmtTime(run.finished_at)}`),
    people.length ? table(['Client', 'Sessions', 'Habit logs', 'Readiness', 'Recovery', 'Food', 'Weigh-ins', 'Check-ins'], people.map(c => { const x = app.ctx(c.id); return [c.name, span(x.done), span(x.habitDays), span(x.readiness), span(x.recovery), span(x.nutrition), span(x.body.filter(b => b.weight_kg != null)), span(x.checkins.filter(k => k.submitted_on), 'submitted_on')]; })) : empty('No clients yet.'));
}

function save(name, type, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// Text starting with = + - @ could run as a formula in a spreadsheet, so it gets a leading quote.
export const csvCell = v => { if (v == null) return ''; const t = typeof v === 'object' ? JSON.stringify(v) : String(v); const safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(t) ? `'${t}` : t; return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe; };

function exports(app) {
  const names = ['body', 'nutrition', 'targets', 'done', 'habitDays', 'readiness', 'recovery', 'activities', 'checkins', 'notes', 'actions'];
  const label = { body: 'Weight and waist', nutrition: 'Food', targets: 'Targets', done: 'Completed sessions', habitDays: 'Habit logs', readiness: 'Readiness', recovery: 'Recovery', activities: 'Watch activities', checkins: 'Check-ins', notes: 'Notes', actions: 'Actions' };
  const what = select(names.map(n => [n, label[n]]), 'body');
  return card('Export', 'Files contain client information. Keep them off shared drives and GitHub.', h('div', { class: 'form' }, field('CSV table', what),
    btn('Download CSV', () => {
      const rows = app.db[what.value], byId = Object.fromEntries(app.db.clients.map(c => [c.id, c.name]));
      if (!rows.length) return toast('Nothing to export yet');
      const cols = [...new Set(rows.flatMap(r => Object.keys(r)))].filter(k => k !== 'other');
      save(`lkdn-${what.value}-${app.db.today}.csv`, 'text/csv', `\ufeff${['client', ...cols].join(',')}\n${rows.map(r => [byId[r.client_id], ...cols.map(k => r[k])].map(csvCell).join(',')).join('\n')}`);
    }),
    btn('Download everything (JSON)', () => save(`lkdn-everything-${app.db.today}.json`, 'application/json', JSON.stringify(app.db, null, 2)))));
}

function account(app) {
  return card('This device', null, h('div', null, btn('Sign out', () => app.signOut())));
}

function preview(app) {
  return card('Preview controls', 'Only in the fake-data version.', h('div', { class: 'form' }, field('Show the dashboard as', select(STATES, app.preview, v => { app.setPreview(v); if (v !== 'normal') app.go('overview'); })),
    btn('Reset the fake data', () => app.save(st => st.resetDemo()), { kind: 'danger' })), app.preview !== 'normal' && h('p', null, chip('A preview state is on', 'amber', 'clock')));
}
