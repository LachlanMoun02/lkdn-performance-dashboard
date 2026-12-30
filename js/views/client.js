import { addDays, ago, days, diffDays, fmt, fmtDay, fmtYear, maxDate, monday, WEEKDAYS } from '../lib/dates.js';
import * as M from '../lib/metrics.js';
import { chart } from '../charts.js';
import { SOURCE, bandChip, btn, card, chip, empty, field, h, icon, info, levelChip, select, sourced, stat, table, toast } from '../ui.js';
import { FORMULA, STATUS, addNote, coverageLabel, garminCredit, n1, pctText, quickAdd, rangeControl, resolveRange, sessionDialog, signed, whatChanged } from './shared.js';

const TABS = [['summary', 'Summary'], ['training', 'Training'], ['strength', 'Strength and running'], ['nutrition', 'Nutrition'], ['body', 'Body'], ['habits', 'Habits and recovery'], ['notes', 'Check-ins and notes']];
const VIEW = { summary, training, strength, nutrition, body, habits, notes };

export function clientPage(app, [id, tab = 'summary']) {
  const c = app.db.clients.find(x => x.id === id);
  if (!c) return h('section', { class: 'card state' }, h('h1', null, 'Client not found'), h('a', { class: 'btn', href: '#/overview' }, 'Back to Overview'));
  const ctx = app.ctx(id), o = ctx.opts, range = resolveRange(app, ctx);
  const block = M.currentBlock(ctx);
  return h('div', { class: 'stack' },
    h('div', null, h('a', { class: 'btn quiet', href: '#/overview' }, icon('back'), 'All clients')),
    h('header', { class: 'row between' }, h('div', { class: 'stack-s' }, h('div', { class: 'row' }, h('h1', null, c.name), chip(c.status === 'invited' ? 'Invited' : c.status === 'manual' ? 'Manual' : c.is_self ? 'You, left out of totals' : 'Active'), o.type && chip(o.type), (o.tags ?? []).map(t => chip(t))),
      h('p', { class: 'serif' }, o.goal ?? c.goal_text ?? 'No goal set'),
      h('p', { class: 'muted' }, [block ? `${block.name}, week ${block.week} of ${block.weeks}` : 'No current block', o.event_on && o.event_on >= ctx.today && `${o.event_name || 'Event'} on ${fmt(o.event_on)}, ${diffDays(ctx.today, o.event_on)} days away`].filter(Boolean).join('. '))),
      h('div', { class: 'row' }, c.superset_url && h('a', { class: 'btn', href: c.superset_url, target: '_blank', rel: 'noopener noreferrer' }, 'Open in Superset'), btn('Quick add', () => quickAdd(app, id), { kind: 'primary', ic: 'plus' }))),
    c.injury && h('section', { class: 'pin' }, h('h2', null, 'Injuries and limits'), h('p', null, c.injury)),
    c.status === 'invited' ? h('section', { class: 'card state' }, h('h2', null, 'Waiting for them to accept'), h('p', { class: 'serif' }, 'Data starts once they join Superset. Nothing counts against them until then.')) : [
      h('nav', { class: 'tabs', 'aria-label': 'Client sections' }, TABS.map(([k, l]) => h('a', { href: `#/client/${id}/${k}`, 'aria-current': k === tab ? 'page' : null }, l))),
      rangeControl(app, ctx),
      (VIEW[tab] ?? summary)(app, ctx, range),
      garminCredit(ctx)]);
}

function summary(app, ctx, { from, to }) {
  const o = M.overall(ctx, from, to), s = ctx.settings, flags = app.openFlags(ctx.client.id), g = M.goalProgress(ctx);
  const detail = { Training: `${o.training.done} of ${o.training.due} sessions`, Nutrition: o.nutrition.mode === 'protein' ? `Protein only, ${o.nutrition.hit} of ${o.nutrition.logged} logged days` : o.nutrition.mode ? `${o.nutrition.hit} of ${o.nutrition.judged} logged days` : 'Not logged', Habits: o.habits.due ? `${o.habits.met} of ${o.habits.due}, ${pctText(o.habits.logging)} logged` : 'None set' };
  const tips = { Training: FORMULA.training, Nutrition: FORMULA.nutrition(s), Habits: FORMULA.habits };
  return h('div', { class: 'stack' },
    h('div', { class: 'two' },
      card('Adherence', FORMULA.overall(s), h('div', { class: 'stack' },
        o.score == null ? h('p', { class: 'serif' }, o.baseline ? `Building baseline: day ${o.history} of ${s.baseline_days}. A score shows after that.` : 'No data in this range yet.')
          : h('div', { class: 'row' }, h('div', { class: 'stat' }, h('b', { class: 'num' }, pctText(o.score))), bandChip(M.band(o.score, s)), h('span', { class: 'muted' }, coverageLabel(o))),
        o.parts.map(p => h('div', { class: 'stack-s' }, h('div', { class: 'row between' }, h('span', null, p.name, info(tips[p.name])), h('span', { class: 'num' }, pctText(p.value))), h('div', { class: 'bar' }, p.value != null && h('i', { style: { width: `${Math.min(100, p.value)}%` } })), h('span', { class: 'small muted' }, detail[p.name]))),
        h('p', { class: 'small muted' }, `Gym ${split(ctx, from, to, 'gym')}. Running ${split(ctx, from, to, 'run')}.`))),
      h('div', { class: 'stack' },
        card('Active flags', null, flags.length ? h('ul', { class: 'stack-s' }, flags.map(f => h('li', { class: 'reason' }, levelChip(f.level), h('div', null, h('strong', null, f.title), h('span', { class: 'muted' }, ` ${f.evidence}`), f.quote && h('blockquote', { class: 'quote' }, f.quote))))) : empty('No open flags.')),
        card('What changed this week', 'The last 7 full days against the 7 before.', h('ul', { class: 'stack-s serif' }, whatChanged(app, ctx).map(x => h('li', null, x))), !whatChanged(app, ctx).length && empty('Nothing recorded in the last two weeks.')))),
    g && card('Goal progress', 'Projects the pace so far to the target date.\nAhead: 110% or more of the way by then. On track: 90% or more.', goal(g)));
}
const split = (ctx, from, to, kind) => { const t = M.trainingAdherence(ctx, from, to, kind); return t.due ? `${t.done} of ${t.due}` : 'none due'; };
const goal = g => h('div', { class: 'stack' }, h('div', { class: 'stats' }, stat('Start', `${n1(g.goal_start)} ${g.goal_unit ?? ''}`, fmt(g.goal_start_on)), stat('Current', g.current == null ? '–' : `${n1(g.current)} ${g.goal_unit ?? ''}`, g.as_of && fmt(g.as_of)), stat('Target', `${n1(g.goal_target)} ${g.goal_unit ?? ''}`, fmtYear(g.goal_by)), stat('Pace', g.label)),
  g.fraction != null && h('div', { class: 'bar' }, h('i', { class: 'lead', style: { width: `${Math.max(0, Math.min(100, g.fraction * 100))}%` } })));

function training(app, ctx, { from, to }) {
  const start = monday(from), end = app.range.key === 'block' ? maxDate(ctx.sessions.at(-1)?.date ?? to, to) : addDays(monday(to), 6);
  const items = [...ctx.sessions, ...ctx.extras];
  const t = M.trainingAdherence(ctx, from, to);
  const open = x => sessionDialog(app, ctx, x);
  const cells = [];
  for (let w = start; w <= end; w = addDays(w, 7)) {
    cells.push(h('div', { class: 'wk' }, fmt(w)));
    for (const d of days(w, addDays(w, 6))) cells.push(h('div', { class: `day ${d === ctx.today ? 'now' : ''} ${d < from || d > maxDate(to, end) ? 'out' : ''}` }, h('span', { class: 'dn' }, +d.slice(8)), items.filter(x => x.date === d).map(x => h('button', { type: 'button', class: `ses st-${x.status}`, 'aria-label': `${x.title}, ${fmtDay(d)}, ${STATUS[x.status][0]}`, onclick: () => open(x) }, icon(STATUS[x.status][1]), h('span', null, x.title)))));
  }
  const likely = ctx.sessions.filter(x => x.status === 'likely' && x.date >= from && x.date <= to);
  const recent = items.filter(x => x.date >= from && x.date <= to && !['upcoming', 'today'].includes(x.status)).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 12);
  const problems = ctx.programs.filter(p => p.problem);
  return h('div', { class: 'stack' },
    likely.length > 0 && h('div', { class: 'banner amber' }, icon('ask'), h('div', { class: 'stack-s' }, h('strong', null, `${likely.length} session${likely.length > 1 ? 's look' : ' looks'} done on their watch but not ticked off`), h('div', { class: 'row' }, likely.map(x => btn(`${x.title}, ${fmt(x.date)}`, () => open(x)))))),
    problems.map(p => h('div', { class: 'banner amber' }, icon('warn'), h('div', null, h('strong', null, `${p.name} is left out of adherence. `), `${p.problem}. `, h('a', { href: '#/settings' }, 'Set its start date in Settings')))),
    card('Sessions', FORMULA.training, h('div', { class: 'stack' },
      h('div', { class: 'stats' }, stat('Done', `${t.done} / ${t.due}`, pctText(t.pct)), stat('Gym', split(ctx, from, to, 'gym')), stat('Running', split(ctx, from, to, 'run')), stat('Moved', t.moved), stat('Missed', t.missed), stat('Extra', t.extras)),
      h('div', { class: 'cal' }, h('div', { class: 'hd' }), WEEKDAYS.map(d => h('div', { class: 'hd' }, d)), cells),
      h('div', { class: 'key' }, ['done', 'moved', 'likely', 'missed', 'today', 'upcoming', 'extra'].map(k => h('span', null, icon(STATUS[k][1]), STATUS[k][0]))))),
    card('Recent sessions', null, recent.length ? table(['Date', 'Session', 'Status', 'Difficulty', 'Comment'], recent.map(x => [fmtDay(x.date), h('button', { type: 'button', class: 'btn link', onclick: () => open(x) }, x.title), STATUS[x.status][0], x.done?.difficulty ?? '–', h('span', { class: 'serif' }, x.done?.comment ?? '–')])) : empty('No sessions in this range.')));
}

let lift = null;
function strength(app, ctx, { from, to }) {
  const all = M.strengthSeries(ctx), names = [...all.keys()].sort((a, b) => all.get(b).length - all.get(a).length || a.localeCompare(b));
  if (!names.includes(lift)) lift = names[0];
  const list = (all.get(lift) ?? []).filter(x => x.date >= from && x.date <= to);
  const load = M.weeklyLoad(ctx, from, to), runs = M.runs(ctx).filter(r => r.date >= from && r.date <= to);
  const wk = addDays(monday(to), 6), wf = monday(from);
  const bars = (key, unit, label) => h('div', { class: 'stack-s' }, h('h3', null, label), chart({ label, from: wf, to: wk, unit, zero: true, height: 150, barDays: 7, fmtY: v => Math.round(v).toLocaleString('en-AU'), series: [{ name: label, type: 'bars', points: load.filter(x => x.sessions).map(x => ({ date: x.from, value: x[key], partial: x.from === monday(ctx.today) })) }] }));
  const km = []; for (let w = wf; w <= to; w = addDays(w, 7)) { const r = runs.filter(x => monday(x.date) === w && x.km); if (r.length) km.push({ date: w, value: r.reduce((a, x) => a + x.km, 0), partial: w === monday(ctx.today) }); }
  return h('div', { class: 'stack' },
    card('Strength', FORMULA.e1rm, names.length ? h('div', { class: 'stack' }, h('div', { class: 'form' }, field('Lift', select(names, lift, v => { lift = v; app.render(); }))),
      chart({ label: `${lift} estimated 1RM`, from, to, unit: 'kg', series: [{ name: 'Estimated 1RM', type: 'line', lead: true, gap: 21, marks: true, points: list.map(x => ({ date: x.date, value: x.e1rm, note: `Best set: ${n1(x.best_kg)} kg × ${x.best_reps}${x.deload ? '\nDeload week' : ''}` })) }] }),
      list.length > 0 && table(['Date', 'Best set', 'Estimated 1RM'], [...list].reverse().slice(0, 8).map(x => [fmt(x.date), `${n1(x.best_kg)} kg × ${x.best_reps}`, `${n1(x.e1rm)} kg${x.deload ? ', deload' : ''}`]))) : empty('No weighted sets logged yet.')),
    card('Weekly training load', 'Working sets only: warm-ups and cool-downs are left out.\nTonnage is weight × reps as logged. Dumbbell and single-leg work is counted as the client typed it.\nHollow bars are this week so far.', load.some(x => x.sessions) ? h('div', { class: 'two' }, bars('sets', 'sets', 'Working sets'), bars('tonnage', 'kg', 'Tonnage'), bars('sessions', '', 'Sessions'), bars('minutes', 'min', 'Logged time')) : empty('No sessions in this range.')),
    card('Running', 'Watch data first, then what the client typed. Pace is time ÷ distance.', runs.length ? h('div', { class: 'stack' }, h('div', { class: 'two' },
      h('div', { class: 'stack-s' }, h('h3', null, 'Distance per week'), chart({ label: 'Distance per week', from: wf, to: wk, unit: 'km', zero: true, height: 150, barDays: 7, series: [{ name: 'Distance', type: 'bars', points: km }] })),
      h('div', { class: 'stack-s' }, h('h3', null, 'Pace, lower is faster'), chart({ label: 'Pace', from, to, unit: 'min/km', height: 150, fmtY: v => M.fmtPace(v).replace(' /km', ''), series: [{ name: 'Pace', type: 'dots', lead: true, points: runs.map(r => ({ date: r.date, value: r.pace, note: `${r.title}\n${n1(r.km)} km${r.hr ? `, ${r.hr} bpm` : ''}` })) }] }))),
      table(['Date', 'Run', 'Distance', 'Time', 'Pace', 'Average HR', 'Source'], [...runs].reverse().slice(0, 10).map(r => [fmt(r.date), r.title, r.km ? `${n1(r.km)} km` : '–', r.minutes ? `${Math.round(r.minutes)} min` : '–', M.fmtPace(r.pace), r.hr ? `${r.hr} bpm` : '–', SOURCE[r.source]]))) : empty('No runs in this range.')));
}

function nutrition(app, ctx, { from, to }) {
  const id = ctx.client.id, s = ctx.settings, a = M.nutritionAdherence(ctx, from, to);
  const list = ctx.nutrition.filter(n => n.date >= from && n.date <= to), full = list.filter(n => n.date < ctx.today && n.kcal != null);
  const t = M.targetOn(ctx, to), weeks = (app.db.nutritionWeeks ?? []).filter(w => w.client_id === id).sort((x, y) => (x.date < y.date ? 1 : -1));
  const plot = (key, name, unit, lead) => h('div', { class: 'stack-s' }, h('h3', null, name), chart({ label: name, from, to, unit, zero: true, height: key === 'kcal' ? 210 : 150, fmtY: v => Math.round(v).toLocaleString('en-AU'), refs: ctx.targets.length ? [{ name: 'Target', points: ctx.targets.filter(x => x[key] != null).map(x => ({ date: x.start_on, value: x[key] })) }] : [], series: [{ name: 'Eaten', type: 'bars', lead, points: list.map(n => ({ date: n.date, value: n[key], partial: n.date === ctx.today, note: SOURCE[n.source] })) }] }));
  const w = M.weights(ctx);
  const avg = k => { const xs = full.map(n => n[k]).filter(x => x != null); return xs.length ? Math.round(M.mean(xs)).toLocaleString('en-AU') : '–'; };
  return h('div', { class: 'stack' },
    card('Nutrition', FORMULA.nutrition(s), h('div', { class: 'stack' },
      h('div', { class: 'stats' }, stat(a.mode === 'protein' ? 'Protein only' : 'On target', pctText(a.pct), a.mode ? `${a.hit} of ${a.judged} logged days` : 'Nothing logged'), stat('Days logged', `${a.logged} / ${a.days}`), stat('Average calories', avg('kcal'), t ? `Target ${t.kcal.toLocaleString('en-AU')} kcal` : 'No target set'), stat('Average protein', avg('protein'), t ? `Target ${t.protein} g` : 'No target set')),
      h('div', { class: 'row' }, btn('Add food', () => quickAdd(app, id, 'nutrition'), { ic: 'plus' }), btn('Set targets', () => quickAdd(app, id, 'targets'))),
      list.length ? [plot('kcal', 'Calories', 'kcal', true), h('div', { class: 'three' }, plot('protein', 'Protein', 'g'), plot('carbs', 'Carbs', 'g'), plot('fat', 'Fat', 'g'))] : empty(a.mode === 'protein' ? 'No food log connected. Only their protein habit is tracked, on the Habits tab.' : 'No food logged in this range. Connect Cronometer, or add days by hand.'))),
    w.length > 0 && card('Bodyweight over the same dates', 'Kept on its own scale so the two charts can’t mislead each other.', weightChart(ctx, from, to)),
    weeks.length > 0 && card('Weekly averages you entered', 'Shown for reference. They don’t count towards days logged.', table(['Week of', 'Calories', 'Protein', 'Carbs', 'Fat', ''], weeks.map(x => [fmt(x.date), x.kcal ?? '–', x.protein ?? '–', x.carbs ?? '–', x.fat ?? '–', btn('Delete', () => app.save(st => st.removeRow('nutritionWeeks', x.id)), { kind: 'quiet' })]))),
    ctx.targets.length > 0 && card('Target history', 'Each day is judged against the target in place on that day.', table(['From', 'Calories', 'Protein', 'Carbs', 'Fat', 'Source'], [...ctx.targets].reverse().map(x => [fmtYear(x.start_on), x.kcal, x.protein, x.carbs ?? '–', x.fat ?? '–', SOURCE[x.source ?? 'superset']]))),
    entries(app, ctx, 'nutrition', list, n => `${n.kcal ?? '–'} kcal, ${n.protein ?? '–'} g protein`));
}

function weightChart(ctx, from, to) {
  const w = M.weights(ctx), g = ctx.opts;
  return chart({ label: 'Bodyweight', from, to, unit: 'kg', refs: g.goal_metric === 'weight' && g.goal_target ? [{ name: 'Goal', points: [{ date: '2000-01-01', value: g.goal_target }] }] : [],
    series: [{ name: 'Weigh-in', type: 'dots', points: w.map(p => ({ ...p, note: SOURCE[p.source] })) }, { name: '7-day average', type: 'line', lead: true, gap: 4, points: M.rolling(w) }] });
}

// Days where both a synced value and yours exist can be switched here.
function entries(app, ctx, kind, list, text) {
  const mineOrBoth = list.filter(x => x.other || x.source === 'coach').sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!mineOrBoth.length) return null;
  const key = x => `${kind}|${x.client_id}|${x.date}`;
  return card('Your entries', 'Synced values show first. Switch a day to use yours instead.', table(['Date', 'Showing', 'Also recorded', ''], mineOrBoth.map(x => [fmt(x.date), h('span', null, sourced(text(x), x.source), ` ${SOURCE[x.source]}`), x.other ? `${text(x.other)}, ${SOURCE[x.other.source]}` : '–',
    x.other ? btn(x.source === 'coach' ? 'Use synced' : 'Use mine', () => app.save(st => st.setKey('prefer', key(x), x.source === 'coach' ? null : 'mine'))) : btn('Delete', () => app.save(st => st.removeRow(kind, x.id)), { kind: 'quiet' })])));
}

function body(app, ctx, { from, to }) {
  const w = M.weights(ctx), waist = ctx.body.filter(b => b.waist_cm != null).map(b => ({ date: b.date, value: b.waist_cm, note: SOURCE[b.source] }));
  const last = w.filter(p => p.date <= to).at(-1), rate = last ? M.weeklyRate(w, last.date) : null, g = M.goalProgress(ctx);
  const verdict = rate == null ? 'Needs 3 weigh-ins in each week' : { cut: rate < -ctx.settings.loss_rate ? `Faster than your ${ctx.settings.loss_rate}% limit` : rate < 0 ? 'Heading down, as planned' : 'Not dropping yet', gain: rate > 0 ? 'Heading up, as planned' : 'Not climbing yet', maintain: Math.abs(rate) <= 0.5 ? 'Holding steady' : 'Drifting', performance: Math.abs(rate) <= 0.5 ? 'Holding steady' : 'Shifting' }[ctx.opts.goal_type] ?? 'No goal type set';
  return h('div', { class: 'stack' },
    card('Bodyweight', FORMULA.rate, h('div', { class: 'stack' }, h('div', { class: 'stats' },
      stat('Latest', last ? sourced(`${n1(last.value)} kg`, last.source, fmtYear(last.date)) : '–', last && ago(last.date, ctx.today)), stat('7-day average', M.rolling(w).at(-1) ? `${n1(M.rolling(w).at(-1).value)} kg` : '–'), stat('Weekly rate', signed(rate, '%'), verdict)),
      w.length ? weightChart(ctx, from, to) : empty('No weigh-ins yet.'), h('div', null, btn('Add weigh-in', () => quickAdd(app, ctx.client.id), { ic: 'plus' })))),
    g && card('Goal', null, goal(g)),
    card('Waist', null, waist.length ? chart({ label: 'Waist', from, to, unit: 'cm', height: 160, series: [{ name: 'Waist', type: 'line', lead: true, gap: 40, marks: true, points: waist }] }) : empty('No waist measurements yet. Add one with Quick add.')),
    entries(app, ctx, 'body', ctx.body.filter(b => b.date >= from && b.date <= to), b => [b.weight_kg != null && `${n1(b.weight_kg)} kg`, b.waist_cm != null && `${n1(b.waist_cm)} cm waist`].filter(Boolean).join(', ')));
}

function habits(app, ctx, { from, to }) {
  const a = M.habitAdherence(ctx, from, to), span = days(maxDate(from, addDays(to, -27)), to);
  const grid = ctx.habits.length ? h('div', { class: 'scroll latest' }, h('table', { class: 'hab' }, h('thead', null, h('tr', null, h('td', null, h('span', { class: 'sr' }, 'Habit')), span.map(d => h('th', { scope: 'col' }, +d.slice(8))))),
    h('tbody', null, ctx.habits.map(x => { const log = new Map(ctx.habitDays.filter(d => d.habit_id === x.id).map(d => [d.date, d])); return h('tr', null, h('th', { scope: 'row' }, x.title), span.map(d => { const r = log.get(d), met = M.habitMet(x, r), late = d === ctx.today && !met;
      const text = `${x.title}\n${fmtDay(d)}: ${r ? `${r.value != null ? `${r.value.toLocaleString('en-AU')} ${x.goal_unit ?? ''}, ` : ''}${late ? 'so far today' : met ? 'met' : 'goal not met'}${r.completed && met === false && !late ? '. Ticked in Superset, but below the goal' : ''}` : 'not logged'}`;
      return h('td', null, h('i', { class: r && !late ? (met ? 'y' : 'n') : '', 'data-tip': text, role: 'img', 'aria-label': text }, r ? (late ? '·' : icon(met ? 'check' : 'cross')) : '')); })); })))) : empty('No habits set.');
  const metric = (field, name, unit, dp, zero) => {
    const pts = M.recoverySeries(ctx, field), b = M.againstBaseline(pts, ctx.today);
    const show = v => (v == null ? '–' : dp ? v.toFixed(dp) : Math.round(v).toLocaleString('en-AU'));
    const odd = field === 'steps' ? pts.filter(p => p.other != null && p.date >= from && p.date <= to).length : 0;
    return card(name, FORMULA.baseline, pts.length ? h('div', { class: 'stack' }, h('div', { class: 'stats' }, stat('7-day average', `${show(b.now)} ${unit}`), stat('Their usual', b.base == null ? '–' : `${show(b.base)} ${unit}`, b.base == null ? 'Needs 14 days' : b.change != null && Math.abs(b.change) < 0.5 / 10 ** dp ? 'No change now' : `${signed(b.change, ` ${unit}`, dp)} now`)),
      chart({ label: name, from, to, unit, zero, height: 150, fmtY: v => (dp ? v.toFixed(dp) : Math.round(v).toLocaleString('en-AU')), refs: b.base != null ? [{ name: 'Usual', points: [{ date: '2000-01-01', value: b.base }] }] : [], series: [{ name, type: zero ? 'bars' : 'line', lead: true, points: pts.map(p => ({ date: p.date, value: p.value, partial: p.date === ctx.today && field === 'steps', note: SOURCE[p.source] + (p.other != null ? `\nAnother source says ${p.other.toLocaleString('en-AU')}` : '') })) }] }),
      odd > 0 && h('p', { class: 'small muted' }, `${odd} day${odd > 1 ? 's' : ''} had two different readings. The higher one is shown.`)) : empty(ctx.connections.length ? 'Not provided by their connected app.' : 'No data shared.'));
  };
  const ready = M.readinessPoints(ctx), rb = M.againstBaseline(ready, ctx.today);
  return h('div', { class: 'stack' },
    card('Habits', FORMULA.habits, h('div', { class: 'stack' }, h('div', { class: 'stats' }, stat('Goal met', pctText(a.pct), `${a.met} of ${a.due} due`), stat('Logging rate', pctText(a.logging), `${a.logged} of ${a.due} due`)), grid, h('div', { class: 'key' }, h('span', null, icon('check'), 'Met'), h('span', null, icon('cross'), 'Logged, goal not met'), h('span', null, 'Blank: not logged')))),
    card('Readiness', FORMULA.baseline, ready.length ? h('div', { class: 'stack' }, h('div', { class: 'stats' }, stat('Latest', `${ready.at(-1).value}/5`, fmt(ready.at(-1).date)), stat('7-day average', n1(rb.now)), stat('Their usual', n1(rb.base), rb.change == null ? 'Needs 14 days' : `${signed(rb.change)} now`)), chart({ label: 'Readiness', from, to, unit: 'out of 5', zero: true, max: 5, height: 150, series: [{ name: 'Score', type: 'dots', points: ready }, { name: '7-day average', type: 'line', lead: true, gap: 4, points: M.rolling(ready) }] })) : empty('No readiness scores yet.')),
    h('div', { class: 'two' }, metric('sleep_h', 'Sleep', 'h', 1, true), metric('steps', 'Steps', 'steps', 0, true), metric('resting_hr', 'Resting heart rate', 'bpm', 0), metric('hrv', 'HRV', 'ms', 0)),
    ctx.recovery.some(r => r.active_kcal != null) && metric('active_kcal', 'Active calories, estimated by their device', 'kcal', 0, true));
}

function notes(app, ctx, { from, to }) {
  const id = ctx.client.id, own = (list, k = 'date') => list.filter(n => n.client_id === id).sort((a, b) => (a[k] < b[k] ? 1 : -1));
  const list = ctx.checkins.filter(c => c.due_on >= from && c.due_on <= to), actions = own(app.db.actions, 'due_on').reverse();
  const what = h('input', { placeholder: 'Call about their knee' }), when = h('input', { type: 'date', value: addDays(ctx.today, 2) });
  return h('div', { class: 'stack' },
    h('div', { class: 'two' },
      card('Next actions', null, h('div', { class: 'stack' }, h('form', { class: 'form', onsubmit: e => { e.preventDefault(); if (what.value.trim() && when.value) app.save(st => st.addRow('actions', { client_id: id, text: what.value.trim(), due_on: when.value, done: false })); else toast('Add what to do and a due date'); } }, field('What to do', what), field('Due', when), h('button', { class: 'btn', type: 'submit' }, 'Add')),
        actions.length ? h('ul', { class: 'stack-s' }, actions.map(a => h('li', { class: 'row between' }, h('label', { class: 'row grow', style: { 'min-height': '44px' } }, h('input', { type: 'checkbox', checked: a.done, onchange: () => app.save(st => st.updateRow('actions', a.id, { done: !a.done })) }), h('span', { class: 'grow' }, a.text)), !a.done && a.due_on < ctx.today ? chip(`Overdue, ${fmt(a.due_on)}`, 'red') : chip(fmt(a.due_on)), btn('Delete', () => app.save(st => st.removeRow('actions', a.id)), { kind: 'quiet' })))) : empty('No actions yet.'))),
      card('Private notes', 'Only you can see these. Clients never do.', h('div', { class: 'stack' }, h('div', null, btn('Add note', () => addNote(app, id), { ic: 'plus' })), own(app.db.notes).length ? h('ul', { class: 'stack' }, own(app.db.notes).map(n => h('li', { class: 'stack-s' }, h('div', { class: 'row between' }, h('span', { class: 'muted small' }, fmtYear(n.date)), btn('Delete', () => app.save(st => st.removeRow('notes', n.id)), { kind: 'quiet' })), h('p', { class: 'serif' }, n.text)))) : empty('No notes yet.')))),
    card('Check-ins', null, list.length ? h('ul', { class: 'stack' }, list.map(c => h('li', { class: 'stack-s' }, h('div', { class: 'row' }, h('h3', null, `Due ${fmtDay(c.due_on)}`), c.status === 'submitted' ? chip('Submitted', 'green', 'check') : chip(c.status === 'missed' ? 'Not submitted' : 'Waiting', 'amber', 'clock')), (c.answers ?? []).map(a => h('div', null, h('p', { class: 'small muted' }, a.question), h('p', { class: 'serif' }, a.answer)))))) : empty('No check-ins in this range.')));
}
