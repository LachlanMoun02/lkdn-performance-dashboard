import { addDays, fmt, monday } from '../lib/dates.js';
import * as M from '../lib/metrics.js';
import { chart } from '../charts.js';
import { btn, card, chip, empty, field, h, segment, select, table } from '../ui.js';
import { FORMULA, n1, pctText, signed } from './shared.js';

const st = { mode: 'clients', ids: null, weeks: 12, client: null, a: null, b: null };

const row = (ctx, from, to) => {
  const o = M.overall(ctx, from, to), load = M.weeklyLoad(ctx, from, to).filter(w => w.sessions && w.from < monday(ctx.today));
  const avg = k => { const xs = load.map(w => w[k]).filter(x => x != null); return xs.length ? Math.round(M.mean(xs)).toLocaleString('en-AU') : '–'; };
  return [pctText(o.score), o.training.due ? `${o.training.done} of ${o.training.due}` : '–', pctText(o.training.pct), pctText(o.nutrition.pct), pctText(o.parts[2].value), avg('sets'), avg('tonnage')];
};
const HEADS = ['Adherence', 'Sessions', 'Training', 'Nutrition', 'Habits', 'Sets a week', 'Tonnage a week (kg)'];

function plots(ctx, from, to) {
  const end = addDays(monday(to), 6), scores = [];
  for (let w = monday(from); w <= to; w = addDays(w, 7)) scores.push({ date: w, value: M.overall(ctx, w, addDays(w, 6)).score, partial: addDays(w, 6) >= ctx.today });
  return [chart({ label: 'Adherence by week', from: monday(from), to: end, unit: '%', zero: true, max: 100, height: 150, barDays: 7, fmtY: v => String(Math.round(v)), series: [{ name: 'Adherence', type: 'bars', lead: true, points: scores }] }),
    chart({ label: 'Working sets by week', from: monday(from), to: end, unit: 'sets', zero: true, height: 130, barDays: 7, series: [{ name: 'Working sets', type: 'bars', points: M.weeklyLoad(ctx, from, to).filter(w => w.sessions).map(w => ({ date: w.from, value: w.sets, partial: addDays(w.from, 6) >= ctx.today })) }] })];
}

export function compare(app) {
  const people = app.clients({ self: true, invited: false }).filter(c => app.ctx(c.id).sessions.length);
  const head = h('header', { class: 'stack-s' }, h('h1', null, 'Compare'), h('p', { class: 'serif' }, 'Adherence and training only. Bodyweight is never compared between people.'));
  if (!people.length) return h('div', { class: 'stack' }, head, h('section', { class: 'card' }, empty('Nobody has a training plan to compare yet.')));
  return h('div', { class: 'stack' }, head, h('div', null, segment([['clients', 'Clients'], ['blocks', 'Two blocks, one client']], st.mode, v => { st.mode = v; app.render(); }, 'Compare what')), st.mode === 'clients' ? clients(app, people) : blocks(app, people));
}

function clients(app, people) {
  st.ids = (st.ids ?? people.slice(0, 2).map(c => c.id)).filter(id => people.some(c => c.id === id));
  const to = app.db.today, from = addDays(monday(to), -7 * (st.weeks - 1)), picked = st.ids.map(id => people.find(c => c.id === id));
  const rest = people.filter(c => !st.ids.includes(c.id));
  return h('div', { class: 'stack' },
    h('div', { class: 'row' }, picked.map(c => btn(`Remove ${c.name}`, () => { st.ids = st.ids.filter(x => x !== c.id); app.render(); }, { ic: 'cross' }))),
    h('div', { class: 'form' }, st.ids.length < 4 && rest.length > 0 && field('Add a client, up to 4', select([['', 'Choose'], ...rest.map(c => [c.id, c.name])], '', v => { if (v) { st.ids.push(v); app.render(); } })),
      field('Period', select([['4', 'Last 4 weeks'], ['12', 'Last 12 weeks']], String(st.weeks), v => { st.weeks = +v; app.render(); }))),
    picked.length < 2 ? h('section', { class: 'card' }, empty('Choose at least 2 clients.')) : [
      card('Side by side', FORMULA.overall(app.db.settings), table(['Client', ...HEADS], picked.map(c => [h('a', { href: `#/client/${c.id}` }, c.name), ...row(app.ctx(c.id), from, to)]))),
      h('div', { class: 'two' }, picked.map(c => card(c.name, null, h('div', { class: 'stack' }, plots(app.ctx(c.id), from, to)))))]);
}

function blocks(app, people) {
  if (!people.some(c => c.id === st.client)) st.client = people[0].id;
  const ctx = app.ctx(st.client), today = app.db.today;
  const list = ctx.programs.filter(p => p.start_on && !p.problem && p.start_on <= today).map(p => ({ ...p, end: ctx.sessions.filter(s => s.program_id === p.id).at(-1)?.date })).filter(p => p.end).sort((a, b) => (a.start_on < b.start_on ? -1 : 1));
  const pick = field('Client', select(people.map(c => [c.id, c.name]), st.client, v => { st.client = v; st.a = st.b = null; app.render(); }));
  if (list.length < 2) return h('div', { class: 'stack' }, h('div', { class: 'form' }, pick), h('section', { class: 'card' }, empty('This client has only one block so far.')));
  if (!list.some(p => p.id === st.a)) st.a = list.at(-2).id;
  if (!list.some(p => p.id === st.b)) st.b = list.at(-1).id;
  const two = [st.a, st.b].map(id => { const p = list.find(x => x.id === id); return { ...p, to: p.end < today ? p.end : today }; });
  const opts = list.map(p => [p.id, `${p.name}, ${fmt(p.start_on)}`]);
  const best = p => new Map([...M.strengthSeries(ctx)].map(([n, xs]) => [n, xs.filter(x => x.date >= p.start_on && x.date <= p.to && !x.deload).map(x => x.e1rm)]).filter(([, xs]) => xs.length).map(([n, xs]) => [n, Math.max(...xs)]));
  const [x, y] = two.map(best), lifts = [...x.keys()].filter(n => y.has(n));
  return h('div', { class: 'stack' },
    h('div', { class: 'form' }, pick, field('First block', select(opts, st.a, v => { st.a = v; app.render(); })), field('Second block', select(opts, st.b, v => { st.b = v; app.render(); }))),
    st.a === st.b ? h('section', { class: 'card' }, empty('Choose two different blocks.')) : [
      card('Side by side', FORMULA.overall(app.db.settings), table(['Block', ...HEADS], two.map(p => [h('div', null, p.name, h('div', { class: 'small muted' }, `${fmt(p.start_on)} to ${fmt(p.to)}`), p.end >= today && chip('Still running')), ...row(ctx, p.start_on, p.to)]))),
      card('Best estimated 1RM in each block', `${FORMULA.e1rm}\nDeload weeks are left out.`, lifts.length ? table(['Lift', two[0].name, two[1].name, 'Change'], lifts.map(n => [n, `${n1(x.get(n))} kg`, `${n1(y.get(n))} kg`, signed((y.get(n) / x.get(n) - 1) * 100, '%')])) : empty('No lift appears in both blocks.')),
      h('div', { class: 'two' }, two.map(p => card(p.name, null, h('div', { class: 'stack' }, plots(ctx, p.start_on, p.to)))))]);
}
