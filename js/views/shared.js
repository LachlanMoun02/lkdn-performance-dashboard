import { addDays, ago, diffDays, fmt, fmtDay, fmtTime, monday } from '../lib/dates.js';
import * as M from '../lib/metrics.js';
import { activityKind, comparedToPlan, plannedKg } from '../lib/normalise.js';
import { inRange, parseRows } from '../lib/paste.js';
import { SOURCE, btn, chip, field, h, icon, modal, segment, select, table, toast } from '../ui.js';

export const pctText = v => (v == null ? '–' : `${Math.round(v)}%`);
export const n1 = v => (v == null ? '–' : (Math.round(v * 10) / 10).toLocaleString('en-AU'));
export const signed = (v, unit = '', dp = 1) => { if (v == null) return '–'; const t = Math.abs(v).toFixed(dp); return Number(t) === 0 ? `0${unit}` : `${v > 0 ? '+' : '−'}${t}${unit}`; };
export const GARMIN = 'Insights derived in part from Garmin device-sourced data.';
export const garminCredit = ctx => ([...ctx.recovery, ...ctx.activities].some(x => x.source === 'garmin') || ctx.activities.some(a => /garmin/i.test(a.device ?? '')) ? h('p', { class: 'small muted' }, GARMIN) : null);

export const FORMULA = {
  overall: s => `Training ${s.w_training}%, nutrition ${s.w_nutrition}%, habits ${s.w_habits}%.\nParts with no data drop out and the rest are re-weighted.\nUses finished days only.`,
  training: 'Planned sessions completed ÷ planned sessions due, up to yesterday.\nA session moved within the same Monday to Sunday week counts.\nExtras never add to the score.',
  nutrition: s => `Share of logged days with calories within ±${s.kcal_tolerance}% of target and protein at ${s.protein_floor}% or more.`,
  habits: 'Days the goal was met ÷ days due. If a habit has a number, the number is compared with the goal, not the tick.\nLogging rate shows how often anything was recorded.',
  e1rm: 'Estimate only. Epley: weight × (1 + reps ÷ 30), from working sets of 1 to 10 reps.',
  rate: 'Average of the latest 7 days against the 7 days before, as % of bodyweight. Needs 3 weigh-ins in each week.',
  baseline: 'Average of the last 7 full days against that client’s own 28 days before. Needs 14 days of data.',
};
export const coverageLabel = o => (o.sources < 3 ? `${o.sources} of 3 sources` : 'All 3 sources');

export const STATUS = {
  done: ['Done', 'check'], moved: ['Moved', 'moved'], confirmed: ['Done, confirmed by you', 'check'], likely: ['Likely done', 'ask'], missed: ['Missed', 'cross'],
  late: ['Done in a later week', 'cross'], today: ['Due today', 'clock'], upcoming: ['Upcoming', 'dash'], extra: ['Extra', 'plus'],
};

const target = p => [p?.sets && `${p.sets} ×`, p?.reps, p?.weights_kg ? `at ${p.weights_kg.map(n1).join(', ')} kg` : p?.weight_kg != null && `at ${n1(p.weight_kg)} kg`].filter(Boolean).join(' ') || '–';
const amount = x => (x.unit === 'm' && x.reps >= 1000 ? `${n1(x.reps / 1000)} km` : x.unit === 'reps' ? `${x.reps} reps` : `${x.reps} ${x.unit}`);

export function sessionDialog(app, ctx, ses) {
  const { done: d, activity: a } = ses;
  const [word] = STATUS[ses.status];
  const confirm = async answer => { if (await app.save(st => st.setKey('confirms', ses.id, answer))) box.close(); };
  const box = modal(ses.title,
    h('p', { class: 'muted' }, `${fmtDay(ses.date)} · ${word}${ses.status === 'moved' || ses.status === 'late' ? ` on ${fmtDay(d.date)}` : ''}`),
    ses.status === 'likely' && h('div', { class: 'banner amber' }, icon('ask'), h('div', { class: 'stack-s' }, h('span', null, `Not ticked off in Superset, but a ${Math.round(a.minutes)} min ${activityKind(a) === 'run' ? 'run' : 'strength session'} was recorded that day.`), h('div', { class: 'row' }, btn('Count it as done', () => confirm('yes'), { kind: 'primary' }), btn('Not this session', () => confirm('no'))))),
    (ses.status === 'confirmed') && btn('Undo your confirmation', () => confirm(null)),
    a && h('div', { class: 'stats' }, [['Watch time', `${Math.round(a.minutes)} min`], a.km && ['Distance', `${n1(a.km)} km`], a.km && ['Pace', M.fmtPace(a.minutes / a.km)], a.avg_hr && ['Average HR', `${a.avg_hr} bpm`]].filter(Boolean).map(([l, v]) => h('div', { class: 'stat' }, h('span', null, l), h('b', null, v)))),
    a && h('p', { class: 'small muted' }, `From ${SOURCE[a.source]}${a.also_from ? `, also received through ${a.also_from.map(x => SOURCE[x]).join(' and ')} and counted once` : ''}. ${a.source === 'garmin' ? GARMIN : ''}`),
    d && h('p', { class: 'row' }, d.duration_min >= 1 && chip(`${d.duration_min} min logged`), d.difficulty && chip(`Rated ${d.difficulty}`), chip(`Finished ${fmtTime(d.completed_at)}`)),
    d?.comment && h('blockquote', { class: 'quote' }, d.comment),
    d && (d.exercises.some(e => e.performed.length) ? table(['Exercise', 'Prescribed', 'Performed'], d.exercises.filter(e => e.performed.length).map(e => [
      h('div', null, e.name, e.group !== 'main' && h('div', { class: 'small muted' }, e.group === 'warmup' ? 'Warm-up' : 'Cool-down'), e.comment && h('div', { class: 'quote' }, e.comment)),
      target(e.prescribed),
      h('ol', null, e.performed.map((x, i) => { const c = comparedToPlan(plannedKg(e.prescribed, i), x.weight_kg, ctx.settings); return h('li', { class: 'num' }, x.weight_kg != null ? `${n1(x.weight_kg)} kg${x.reps == null ? '' : ` × ${x.unit === 'reps' ? x.reps : amount(x)}`}` : amount(x), c && c !== 'on' && h('span', { class: 'small muted' }, ` ${c} plan`)); })),
    ])) : h('p', { class: 'muted' }, 'Ticked off with no sets logged.')),
    !d && !a && h('p', { class: 'serif' }, ses.status === 'missed' ? 'Nothing was logged for this session.' : 'Nothing logged yet.'));
}

// Facts only: the last 7 full days against the 7 before.
export function whatChanged(app, ctx, withWins = true) {
  const today = ctx.today, a = M.last7(ctx), b = M.prior7(ctx), out = [];
  if (a.training.due) out.push(`${a.training.done} of ${a.training.due} planned sessions done${b.training.due ? `, ${b.training.done} of ${b.training.due} the week before` : ''}.`);
  if (a.training.likely) out.push(`${a.training.likely} more look done on their watch but aren’t confirmed.`);
  if (a.training.extras) out.push(`${a.training.extras} extra session${a.training.extras > 1 ? 's' : ''} outside the plan.`);
  if (a.nutrition.mode === 'full') out.push(`Food logged on ${a.nutrition.logged} of 7 days. ${a.nutrition.hit} on target.`);
  if (a.nutrition.mode === 'protein') out.push(`Protein habit logged on ${a.nutrition.logged} of 7 days, met on ${a.nutrition.hit}.`);
  const w = M.weights(ctx), rate = w.length ? M.weeklyRate(w, w.at(-1).date) : null;
  if (rate != null && diffDays(w.at(-1).date, today) <= 7) out.push(`Average weight moved ${signed(rate, '%')} on the week before.`);
  const sl = M.againstBaseline(M.recoverySeries(ctx, 'sleep_h'), today);
  if (sl.n >= 4) out.push(`Slept ${n1(sl.now)} h a night on average${sl.change == null ? '' : Math.abs(sl.change) < 0.05 ? ', same as usual' : `, ${signed(sl.change, ' h')} on their usual`}.`);
  const re = M.againstBaseline(M.readinessPoints(ctx), today);
  if (re.n) out.push(`Readiness averaged ${n1(re.now)} out of 5${re.change != null ? `, usually ${n1(re.base)}` : ''}.`);
  if (withWins) for (const x of app.wins(ctx.client.id)) out.push(`${x.title}: ${x.evidence}.`);
  return out;
}

export function addNote(app, id) {
  const text = h('textarea', { class: 'serif', required: true });
  const box = modal('Add a private note', field('Only you can see this', text), h('div', { class: 'row' }, btn('Save note', async () => {
    if (!text.value.trim()) return text.focus();
    if (await app.save(st => st.addRow('notes', { client_id: id, date: app.db.today, text: text.value.trim() }), 'Note saved')) box.close();
  }, { kind: 'primary' })));
  text.focus();
}

const NUM = { weight_kg: 'Weight (kg)', waist_cm: 'Waist (cm)', kcal: 'Calories (kcal)', protein: 'Protein (g)', carbs: 'Carbs (g)', fat: 'Fat (g)' };
const MODES = [['body', 'Weigh-in'], ['nutrition', 'Food'], ['targets', 'Targets'], ['paste', 'Paste rows']];
export function quickAdd(app, id, mode = 'body') {
  const people = app.clients({ self: true, invited: false });
  let client = id ?? people[0]?.id;
  if (!client) return toast('Add a client first');
  let period = 'day', pasteKind = 'body';
  const holder = h('div', { class: 'stack' });
  const box = modal('Quick add', holder);
  const finish = async (text, fn) => { if (await app.save(fn, text)) box.close(); };

  function draw() {
    const warn = h('p', { class: 'small', role: 'alert' });
    const date = h('input', { type: 'date', value: app.db.today, max: mode === 'targets' ? null : app.db.today });
    const inputs = {};
    const num = k => field(NUM[k], inputs[k] = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off' }));
    const read = () => {
      const row = {};
      for (const [k, el] of Object.entries(inputs)) {
        if (!el.value.trim()) continue;
        const v = Number(el.value.replace(',', '.'));
        if (!inRange(k, v)) { warn.textContent = `${NUM[k]} looks wrong. Check it and try again.`; el.focus(); return null; }
        row[k] = v;
      }
      if (!Object.keys(row).length || !date.value) { warn.textContent = 'Enter at least one number and a date.'; return null; }
      return row;
    };
    const save = () => {
      const row = read();
      if (!row) return;
      if (mode === 'targets') {
        if (row.kcal == null || row.protein == null) { warn.textContent = 'Targets need calories and protein.'; return; }
        return finish('Targets saved. Earlier weeks keep the old ones.', st => st.addRow('targets', { client_id: client, start_on: date.value, ...row }));
      }
      const table = mode === 'nutrition' && period === 'week' ? 'nutritionWeeks' : mode;
      const when = table === 'nutritionWeeks' ? monday(date.value) : date.value;
      finish('Saved', st => st.addRow(table, { client_id: client, date: when, ...row }));
    };
    let form;
    if (mode === 'paste') {
      const fields = pasteKind === 'body' ? ['weight_kg', 'waist_cm'] : ['kcal', 'protein', 'carbs', 'fat'];
      const area = h('textarea', { placeholder: pasteKind === 'body' ? '28 Dec, 81.4\n30 Dec, 81.1, 84' : '28 Dec, 2200, 160\n29 Dec, 2150, 158, 210, 70' });
      const preview = h('div'), go = btn('Save rows', () => { const ok = parseRows(area.value, fields, app.db.today).filter(r => r.row); finish(`${ok.length} rows saved`, async st => { for (const r of ok) await st.addRow(pasteKind, { client_id: client, date: r.date, ...r.row }); }); }, { kind: 'primary', disabled: true });
      area.addEventListener('input', () => {
        const rows = parseRows(area.value, fields, app.db.today), ok = rows.filter(r => r.row).length;
        go.disabled = !ok; go.textContent = ok ? `Save ${ok} row${ok > 1 ? 's' : ''}` : 'Save rows';
        preview.replaceChildren(rows.length ? table(['Row', 'Reads as'], rows.map(r => [r.line, r.error ? chip(`Skipped: ${r.error}`, 'red') : `${fmt(r.date)}: ${Object.entries(r.row).map(([k, v]) => `${NUM[k]} ${v}`).join(', ')}`])) : '');
      });
      form = [segment([['body', 'Weight, waist'], ['nutrition', 'Calories, macros']], pasteKind, v => { pasteKind = v; draw(); }, 'What to paste'), field(`One row a day: date, ${fields.map(f => NUM[f].toLowerCase()).join(', ')}`, area), preview, h('div', { class: 'row' }, go)];
    } else {
      const keys = mode === 'body' ? ['weight_kg', 'waist_cm'] : ['kcal', 'protein', 'carbs', 'fat'];
      form = [mode === 'nutrition' && segment([['day', 'One day'], ['week', 'Weekly average']], period, v => { period = v; draw(); }, 'Period'),
        h('form', { class: 'stack', onsubmit: e => { e.preventDefault(); save(); } }, h('div', { class: 'form' }, keys.map(num), field(mode === 'targets' ? 'Starts on' : period === 'week' && mode === 'nutrition' ? 'Any day in that week' : 'Date', date)), warn, h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'submit' }, 'Save')))];
    }
    holder.replaceChildren(...[segment(MODES, mode, v => { mode = v; draw(); }, 'What to add'), field('Client', select(people.map(c => [c.id, c.name]), client, v => { client = v; })), ...form].filter(Boolean));
    Object.values(inputs)[0]?.focus();
  }
  draw();
}

const RANGES = [['7d', '7 days'], ['28d', '28 days'], ['12w', '12 weeks'], ['block', 'Block'], ['custom', 'Custom']];
export function resolveRange(app, ctx) {
  const t = ctx.today, r = app.range;
  if (r.key === 'custom' && r.from && r.to && r.from <= r.to) return { from: r.from, to: r.to };
  if (r.key === 'block') { const b = M.currentBlock(ctx); return { from: b?.start_on ?? addDays(t, -27), to: t }; }
  return { from: addDays(t, r.key === '7d' ? -6 : r.key === '12w' ? -83 : -27), to: t };
}
export function rangeControl(app, ctx) {
  const { from, to } = resolveRange(app, ctx);
  const set = v => { app.range = v; app.render(); };
  const a = h('input', { type: 'date', value: from, max: ctx.today }), b = h('input', { type: 'date', value: to, max: ctx.today });
  const apply = () => { if (a.value && b.value && a.value <= b.value) set({ key: 'custom', from: a.value, to: b.value }); else toast('The start date must come before the end date'); };
  return h('div', { class: 'row' }, segment(RANGES, app.range.key, k => set(k === 'custom' ? { key: 'custom', from, to } : { key: k }), 'Date range'),
    app.range.key === 'custom' && h('div', { class: 'row' }, h('div', null, a), h('span', null, 'to'), h('div', null, b), btn('Apply', apply)));
}
export { ago };
