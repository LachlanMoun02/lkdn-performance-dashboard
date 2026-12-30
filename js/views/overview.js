import { addDays, ago, diffDays, fmt, fmtTime, monday } from '../lib/dates.js';
import * as M from '../lib/metrics.js';
import { sparkline } from '../charts.js';
import { SOURCE, bandChip, btn, card, chip, empty, h, icon, levelChip, modal, select, tipped } from '../ui.js';
import { FORMULA, addNote, coverageLabel, pctText, quickAdd, signed } from './shared.js';

const LETTER = { garmin: 'G', apple_health: 'A', oura: 'O', cronometer: 'C' };

export function overview(app) {
  const { db } = app, today = db.today, s = db.settings;
  if (!db.clients.length) return h('section', { class: 'card state' }, h('h1', null, 'No clients yet'), h('p', { class: 'serif' }, 'Clients appear after the first refresh from Superset. You can also add someone by hand.'), h('a', { class: 'btn primary', href: '#/settings' }, 'Add a client in Settings'));
  const active = app.clients({ invited: false });
  const run = db.syncRuns[0];

  const attention = active.map(c => ({ c, flags: app.openFlags(c.id).filter(f => f.level !== 'info') })).filter(x => x.flags.length)
    .sort((a, b) => rank(b.flags) - rank(a.flags) || a.c.name.localeCompare(b.c.name));
  const scores = active.map(c => app.score(c.id).score).filter(x => x != null);
  const before = active.map(c => M.prior7(app.ctx(c.id)).score).filter(x => x != null);
  const avg = M.mean(scores), was = M.mean(before);
  const week = active.map(c => M.trainingAdherence(app.ctx(c.id), monday(today), addDays(monday(today), 6)));
  const due = week.reduce((a, w) => a + w.due, 0), done = week.reduce((a, w) => a + w.done, 0);
  const waiting = active.flatMap(c => app.ctx(c.id).checkins.filter(k => k.status !== 'submitted' && diffDays(k.due_on, today) >= 0 && diffDays(k.due_on, today) < 7).map(() => c.name));
  const kpi = (value, label, tip, hot) => h('div', { class: `kpi ${hot ? 'hot' : ''}` }, h('b', { class: 'num' }, value), h('span', null, tipped(label, tip)));

  return h('div', { class: 'stack' },
    h('header', { class: 'row between' },
      h('div', null, h('h1', null, 'Overview'), h('p', { class: 'muted' }, run ? `Last updated ${fmtTime(run.finished_at)}. ${run.status === 'ok' ? 'All sources read.' : 'Some sources failed.'}` : 'Not refreshed yet.')),
      h('div', { class: 'row' }, btn('How to refresh', refreshHelp, { ic: 'refresh' }), btn('Quick add', () => quickAdd(app), { kind: 'primary', ic: 'plus' }))),
    h('section', { class: 'card kpis', 'aria-label': 'Summary' },
      kpi(attention.length, `of ${active.length} need attention`, null, attention.length > 0),
      kpi(pctText(avg), was != null && avg != null ? `average adherence, ${signed(avg - was, ' points', 0)} on last week` : 'average adherence', `Last 7 full days, averaged across clients with a score.\n${FORMULA.overall(s)}`),
      kpi([done, h('small', null, ` / ${due}`)], 'sessions done this week', 'Monday to yesterday, plus anything already finished today.'),
      kpi(waiting.length, 'check-ins outstanding', waiting.length ? `Due in the last 7 days:\n${waiting.join('\n')}` : null),
      kpi(active.length, 'active clients')),
    attentionCard(app, attention),
    winsCard(app, active),
    gridCard(app),
    heatmap(app, active));
}
const rank = flags => flags.reduce((a, f) => a + (f.type === 'pain' ? 1000 : f.level === 'red' ? 100 : f.level === 'amber' ? 1 : 0), 0);

function refreshHelp() {
  modal('Refresh the data', h('p', { class: 'serif' }, 'Data refreshes itself every night at 11:23 pm. To refresh sooner:'),
    h('ol', { class: 'stack-s serif' }, ['Open claude.ai/code/routines.', 'Choose the LKDN nightly refresh.', 'Press Run now, then wait for it to finish.', 'Reload this page.'].map((x, i) => h('li', null, `${i + 1}. ${x}`))), h('p', { class: 'small muted' }, 'This starts working in Phase 4.'));
}

function attentionCard(app, list) {
  let all = false;
  const holder = h('div');
  const draw = () => {
    const shown = all ? list : list.slice(0, 6);
    holder.replaceChildren(...(shown.length ? shown.map(x => row(app, x)) : [empty('Nobody needs you right now. Reviewed and snoozed flags come back if something changes.')]),
      ...(list.length > shown.length ? [btn(`Show ${list.length - shown.length} more`, () => { all = true; draw(); })] : []));
  };
  draw();
  return card('Needs attention', 'Pain first, then the most serious. Flags prompt you to look. They never diagnose. Change the triggers in Settings.', holder);
}

function row(app, { c, flags }) {
  const keep = (value, message) => app.save(async st => { for (const f of flags) await st.setKey('flagActions', f.key, value(f)); }, message);
  return h('article', { class: 'att' },
    h('div', { class: 'stack-s' }, h('h3', null, h('a', { href: `#/client/${c.id}` }, c.name)),
      flags.map(f => h('div', { class: 'reason' }, levelChip(f.level), h('div', null, h('strong', null, f.title), h('span', { class: 'muted' }, ` ${f.evidence}`), f.quote && h('blockquote', { class: 'quote' }, f.quote))))),
    h('div', { class: 'acts' },
      btn('Reviewed', () => keep(f => ({ reviewed_sig: f.sig, on: app.db.today }), `${c.name} reviewed`), { ic: 'check' }),
      btn('Snooze 3 days', () => keep(() => ({ snoozed_until: addDays(app.db.today, 3), on: app.db.today }), `${c.name} snoozed until ${fmt(addDays(app.db.today, 3))}`)),
      btn('Add note', () => addNote(app, c.id)),
      c.superset_url && h('a', { class: 'btn', href: c.superset_url, target: '_blank', rel: 'noopener noreferrer' }, 'Open in Superset')));
}

function winsCard(app, active) {
  const wins = active.flatMap(c => app.wins(c.id).map(w => ({ ...w, name: c.name })));
  return card('Wins', 'New heaviest sets in the last 7 days, streaks of 3 or more weeks, and best weeks.', wins.length
    ? h('ul', { class: 'wins' }, wins.map(w => h('li', null, h('a', { href: `#/client/${w.client_id}/strength` }, w.name), h('span', null, w.title), h('span', { class: 'muted' }, `${w.evidence}, ${fmt(w.date)}`)))) : empty('No new wins this week.'));
}

function gridCard(app) {
  const f = app.filters, holder = h('div', { class: 'grid' }), count = h('span', { class: 'muted small', role: 'status' });
  const types = [...new Set(app.clients().map(c => app.db.clientSettings[c.id]?.type).filter(Boolean))];
  const goals = [...new Set(app.clients().map(c => app.db.clientSettings[c.id]?.goal_type).filter(Boolean))];
  const draw = () => {
    const list = app.clients({ self: true }).filter(c => {
      const o = app.db.clientSettings[c.id] ?? {};
      return (!f.q || c.name.toLowerCase().includes(f.q.toLowerCase())) && (!f.type || o.type === f.type) && (!f.goal || o.goal_type === f.goal)
        && (!f.status || (f.status === 'self' ? c.is_self : c.status === f.status && !c.is_self)) && (!f.flag || app.openFlags(c.id).some(x => x.level === f.flag));
    });
    const event = c => { const d = app.db.clientSettings[c.id]?.event_on; return d && d >= app.db.today ? d : '9999'; };
    const sort = { attention: (a, b) => rank(app.openFlags(b.id)) - rank(app.openFlags(a.id)), adherence: (a, b) => (app.score(a.id).score ?? 999) - (app.score(b.id).score ?? 999), name: (a, b) => a.name.localeCompare(b.name), event: (a, b) => event(a).localeCompare(event(b)) }[f.sort ?? 'attention'];
    const last = c => (c.is_self ? 2 : c.status === 'invited' ? 1 : 0);
    list.sort((a, b) => last(a) - last(b) || sort(a, b) || a.name.localeCompare(b.name));
    count.textContent = `${list.length} shown`;
    holder.replaceChildren(...(list.length ? list.map(c => clientCard(app, c)) : [empty('No clients match these filters.')]));
  };
  const pick = (key, label, options) => { const el = select([['', label], ...options], f[key] ?? '', v => { f[key] = v; draw(); }); el.setAttribute('aria-label', label); return el; };
  const sorter = select([['attention', 'Sort: attention'], ['adherence', 'Sort: adherence'], ['name', 'Sort: name'], ['event', 'Sort: next event']], f.sort ?? 'attention', v => { f.sort = v; draw(); });
  sorter.setAttribute('aria-label', 'Sort clients');
  draw();
  const cap = x => x[0].toUpperCase() + x.slice(1);
  return h('section', { class: 'stack' }, h('header', { class: 'row between' }, h('h2', null, 'Clients'), count),
    h('div', { class: 'filters' }, h('input', { type: 'search', placeholder: 'Search by name', 'aria-label': 'Search by name', value: f.q ?? '', oninput: e => { f.q = e.target.value; draw(); } }),
      pick('type', 'Any type', types.map(t => [t, t])), pick('status', 'Any status', [['active', 'Active'], ['invited', 'Invited'], ['manual', 'Manual'], ['self', 'You']]), pick('goal', 'Any goal', goals.map(g => [g, cap(g)])), pick('flag', 'Any flag', [['red', 'Act now'], ['amber', 'Check'], ['info', 'Note']]), sorter),
    holder);
}

export function appIcons(ctx) {
  return h('div', { class: 'apps' }, ctx.connections.map(k => {
    const old = k.status === 'connected' && k.last_data_on && diffDays(k.last_data_on, ctx.today) >= ctx.settings.stale_source_days;
    return h('span', { class: `app ${old ? 'old' : ''}`, tabindex: 0, role: 'img', 'aria-label': `${k.label}, last data ${fmt(k.last_data_on)}`, 'data-tip': `${SOURCE[k.source]}\n${k.last_data_on ? `Last data ${fmt(k.last_data_on)}${old ? ', looks stopped' : ''}` : 'No data shared'}` }, LETTER[k.source]);
  }));
}

function clientCard(app, c) {
  const ctx = app.ctx(c.id), o = app.score(c.id), opt = ctx.opts;
  const head = h('div', { class: 'row between' }, h('h3', null, c.name), c.status === 'invited' ? chip('Invited') : c.status === 'manual' ? chip('Manual') : c.is_self ? chip('You') : opt.type && chip(opt.type));
  if (c.status === 'invited') return h('a', { class: 'card cc', href: `#/client/${c.id}` }, head, h('p', { class: 'goal' }, 'Hasn’t accepted the invite yet.'));
  const block = M.currentBlock(ctx), last = M.lastTrained(ctx), ready = ctx.readiness.at(-1), flags = app.openFlags(c.id);
  const spark = app.weeks(c.id).slice(-5, -1).map(w => w.score);
  const lines = [['Last trained', last ? ago(last, ctx.today) : 'No data'], ['Readiness', ready ? `${ready.score}/5, ${fmt(ready.date)}` : 'No data'], opt.event_on && opt.event_on >= ctx.today && ['Next event', `${opt.event_name}, ${diffDays(ctx.today, opt.event_on)} days`]].filter(Boolean);
  return h('a', { class: 'card cc', href: `#/client/${c.id}` }, head,
    h('div', { class: 'stack-s' }, h('p', { class: 'goal' }, opt.goal ?? c.goal_text ?? 'No goal set'), h('p', { class: 'small muted' }, block ? `${block.name}, week ${block.week} of ${block.weeks}` : 'No current block')),
    h('div', { class: 'row between' },
      o.score == null ? h('span', { class: 'score words' }, o.baseline ? `Building baseline, day ${o.history} of ${ctx.settings.baseline_days}` : 'No adherence data')
        : h('div', { class: 'row' }, h('span', { class: 'score num' }, pctText(o.score)), h('div', { class: 'stack-s' }, h('div', null, bandChip(M.band(o.score, ctx.settings))), h('span', { class: 'small muted' }, coverageLabel(o)))),
      spark.some(x => x != null) && h('div', null, sparkline(spark, `Last 4 full weeks: ${spark.map(pctText).join(', ')}`))),
    h('dl', null, lines.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)])),
    h('div', { class: 'row between' }, h('div', { class: 'row' }, flags.filter(f => f.level !== 'info').slice(0, 3).map(f => chip(f.title, f.level, f.level === 'red' ? 'warn' : 'clock'))), appIcons(ctx)));
}

function heatmap(app, active) {
  const list = active.filter(c => app.weeks(c.id).some(w => w.score != null)).sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) return null;
  const weeks = app.weeks(list[0].id);
  return card('Adherence by week', `Each cell is one Monday to Sunday week. The last column is this week so far.\n${FORMULA.overall(app.db.settings)}`,
    h('div', { class: 'scroll latest' }, h('table', { class: 'heat' }, h('thead', null, h('tr', null, h('td', null, h('span', { class: 'sr' }, 'Client')), weeks.map(w => h('th', { scope: 'col' }, fmt(w.from))))),
      h('tbody', null, list.map(c => h('tr', null, h('th', { scope: 'row' }, c.name), app.weeks(c.id).map(w => h('td', null, h('button', { type: 'button', class: M.band(w.score, app.db.settings).key, 'aria-label': `${c.name}, week of ${fmt(w.from)}: ${w.score == null ? 'no score' : pctText(w.score)}`, onclick: () => { app.range = { key: 'custom', from: w.from, to: w.to < app.db.today ? w.to : app.db.today }; app.go(`client/${c.id}/training`); } }, w.score == null ? '–' : Math.round(w.score))))))))),
    h('div', { class: 'key' }, ['green', 'amber', 'red'].map(k => bandChip(M.band({ green: 100, amber: app.db.settings.amber_from, red: 0 }[k], app.db.settings)))));
}
