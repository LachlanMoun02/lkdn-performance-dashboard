import { addDays, fmt, fmtDay, monday } from '../lib/dates.js';
import * as M from '../lib/metrics.js';
import { sparkline } from '../charts.js';
import { bandChip, btn, card, chip, copy, empty, field, h, levelChip, select, stat, toast } from '../ui.js';
import { coverageLabel, n1, pctText, signed, whatChanged } from './shared.js';

let at = null;
const drafts = {}; // keeps half-written notes when moving between clients

export function review(app) {
  const list = app.clients({ invited: false }), today = app.db.today, week = monday(today);
  if (!list.length) return h('section', { class: 'card state' }, h('h1', null, 'Nobody to review yet'), h('p', { class: 'serif' }, 'Active clients show up here.'));
  const done = c => app.db.reviews[c.id]?.week === week;
  if (!list.some(c => c.id === at)) at = (list.find(c => !done(c)) ?? list[0]).id;
  const i = list.findIndex(c => c.id === at), c = list[i], ctx = app.ctx(c.id), o = app.score(c.id), before = M.prior7(ctx);
  const go = n => { at = list[(n + list.length) % list.length].id; app.render(); scrollTo(0, 0); };
  const slipped = ctx.sessions.filter(s => ['missed', 'late'].includes(s.status) && s.date >= addDays(today, -7));
  const flags = app.openFlags(c.id).filter(f => f.level !== 'info'), wins = app.wins(c.id);
  const actions = app.db.actions.filter(a => a.client_id === c.id && !a.done);
  const d = drafts[c.id] ??= { note: '', action: '', due: addDays(today, 7) };
  const note = h('textarea', { class: 'serif', value: d.note, oninput: e => { d.note = e.target.value; } });
  const action = h('input', { value: d.action, oninput: e => { d.action = e.target.value; } });
  const due = h('input', { type: 'date', value: d.due, oninput: e => { d.due = e.target.value; } });

  const text = () => [`${c.name}, 7 days to ${fmt(addDays(today, -1))}`, `Adherence: ${o.score == null ? (o.baseline ? 'building baseline' : 'no data') : `${pctText(o.score)} (${coverageLabel(o).toLowerCase()})`}`,
    '', ...whatChanged(app, ctx).map(x => `- ${x}`), ...(slipped.length ? ['', 'Slipped:', ...slipped.map(s => `- ${s.title}, ${fmtDay(s.date)}`)] : []),
    ...(flags.length ? ['', 'To check:', ...flags.map(f => `- ${f.title}: ${f.evidence}`)] : []), ...(d.note.trim() ? ['', `Notes: ${d.note.trim()}`] : []), ...(d.action.trim() ? ['', `Next: ${d.action.trim()} by ${fmt(d.due)}`] : [])].join('\n');
  const finish = async () => {
    if (d.action.trim() && !d.due) return toast('Give the next action a due date');
    const row = { ...d }, next = list.find((x, n) => n > i && !done(x)) ?? list.find(x => x.id !== c.id && !done(x));
    const ok = await app.save(async st => {
      if (row.note.trim()) await st.addRow('notes', { client_id: c.id, date: today, text: row.note.trim() });
      if (row.action.trim()) await st.addRow('actions', { client_id: c.id, text: row.action.trim(), due_on: row.due, done: false });
      await st.setKey('reviews', c.id, { week, on: today });
    }, next ? `${c.name} reviewed` : 'Everyone is reviewed this week');
    if (!ok) return;
    delete drafts[c.id];
    if (next) at = next.id;
    app.render();
    scrollTo(0, 0);
  };
  const spark = app.weeks(c.id).slice(-5, -1).map(w => w.score);
  const lines = xs => (xs.length ? h('ul', { class: 'stack-s serif' }, xs.map(x => h('li', null, x))) : null);
  const reviewed = list.filter(done).length;

  return h('div', { class: 'stack' },
    h('header', { class: 'row between' }, h('div', null, h('h1', null, 'Weekly review'), h('p', { class: 'muted' }, `${reviewed} of ${list.length} reviewed this week`)),
      h('div', { class: 'row' }, btn('Previous', () => go(i - 1)), btn('Next', () => go(i + 1)))),
    h('div', { class: 'form' }, field('Client', select(list.map(x => [x.id, `${x.name}${done(x) ? ' (reviewed)' : ''}`]), c.id, v => { at = v; app.render(); }))),
    h('section', { class: 'card stack' }, h('div', { class: 'row between' }, h('div', { class: 'row' }, h('h2', null, h('a', { href: `#/client/${c.id}` }, c.name)), done(c) && chip('Reviewed', 'green', 'check'), o.score != null && bandChip(M.band(o.score, ctx.settings))), h('span', { class: 'muted small' }, ctx.opts.goal ?? 'No goal set')),
      h('div', { class: 'stats' }, stat('Adherence', o.score == null ? '–' : pctText(o.score), o.score == null ? (o.baseline ? 'Building baseline' : 'No data') : before.score != null ? `${signed(o.score - before.score, ' points', 0)} on last week` : coverageLabel(o)),
        stat('Sessions', o.training.due ? `${o.training.done} / ${o.training.due}` : '–'), stat('Food logged', o.nutrition.mode ? `${o.nutrition.logged} / 7` : '–', o.nutrition.mode === 'protein' ? 'Protein only' : null),
        spark.some(x => x != null) && h('div', { class: 'stat' }, h('span', null, 'Last 4 full weeks'), h('div', null, sparkline(spark, `Last 4 full weeks: ${spark.map(pctText).join(', ')}`))))),
    h('div', { class: 'two' },
      card('What they did', 'The last 7 full days.', lines(whatChanged(app, ctx, false)) ?? empty('Nothing recorded.')),
      card('What slipped', null, slipped.length || flags.length ? h('div', { class: 'stack' }, lines(slipped.map(s => `${s.title}, ${fmtDay(s.date)}`)), flags.length > 0 && h('ul', { class: 'stack-s' }, flags.map(f => h('li', { class: 'reason' }, levelChip(f.level), h('div', null, h('strong', null, f.title), h('span', { class: 'muted' }, ` ${f.evidence}`), f.quote && h('blockquote', { class: 'quote' }, f.quote)))))) : empty('Nothing slipped.')),
      card('Wins', null, lines(wins.map(w => `${w.title}: ${w.evidence}`)) ?? empty('No new wins this week.')),
      card('Open actions', null, lines(actions.map(a => `${a.text}, due ${fmt(a.due_on)}`)) ?? empty('None open.'))),
    card('Your notes', 'Private. Saved when you mark the review done.', h('div', { class: 'stack' }, field('Notes', note), h('div', { class: 'form' }, field('Next action', action), field('Due', due)),
      h('div', { class: 'row' }, btn('Mark reviewed', finish, { kind: 'primary', ic: 'check' }), btn('Copy summary', () => copy(text()))))));
}
