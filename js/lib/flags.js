// Flags prompt a look. They never diagnose or recommend treatment.
import { addDays, diffDays, fmt, monday } from './dates.js';
import * as M from './metrics.js';

const RANK = { red: 0, amber: 1, info: 2 };
const PAIN = /\b(pain\w*|injur\w*|tweak\w*|sharp|niggl\w*|hurt\w*|strain\w*|twing\w*|numb\w*|tingl\w*|sore (?:knee|hip|ankle|shoulder|elbow|wrist|back|neck|joint|achilles)s?|(?:knee|hip|ankle|shoulder|elbow|wrist|back|neck|achilles) (?:is |was |feels |felt )?(?:\w+ ){0,3}(?:sore|ach\w*))\b/i;
export const mentionsPain = text => PAIN.test(String(text ?? '').replace(/\b(no|zero|without( any)?)\s+(more\s+)?(pain|injur\w*|niggles?)\b|\bpain[- ]?free\b/gi, ''));

// A pain question counts on any answer except a clear no: "Mild, trained as normal" has no pain word in it.
const ASKS = /\b(pain|niggles?|injur\w*)\b/i, CLEAR_NO = /^\s*(?:(?:no|none|nope|nil|nothing|never|n\/?a|zero|0)(?![\w/.])|[-–]*\s*$)/i;
const answeredPain = a => { const t = String(a.answer ?? ''); return mentionsPain(t) || (ASKS.test(a.question) && !CLEAR_NO.test(t)); };

export function clientFlags(ctx) {
  const { today, settings: s, client, opts } = ctx;
  if (client.status === 'invited') return [];
  const out = [];
  // sig changes when the facts change, so a reviewed flag only returns with something new.
  const add = (type, level, title, evidence, date, sig = date, extra = {}) =>
    out.push({ key: `${client.id}:${type}`, type, level, title, evidence, date, sig: String(sig), client_id: client.id, ...extra });

  const comments = [
    ...ctx.done.flatMap(d => [[d.comment, d.date, d.title], ...(d.exercises ?? []).map(e => [e.comment, d.date, e.name])]),
    ...ctx.checkins.map(c => [(c.answers ?? []).filter(answeredPain).map(a => a.answer).join('. '), c.submitted_on, 'Check-in', true]),
  ].filter(([t, d, , asked]) => t && d && d > addDays(today, -14) && (asked || mentionsPain(t))).sort((a, b) => (a[1] < b[1] ? 1 : -1));
  if (comments[0]) add('pain', 'red', 'Pain or injury mentioned', `${comments[0][2]}, ${fmt(comments[0][1])}`, comments[0][1], comments[0][0] + comments[0][1], { quote: comments[0][0] });

  const lastSeen = [M.lastTrained(ctx), ctx.readiness.at(-1)?.date, ctx.nutrition.at(-1)?.date, ...ctx.habitDays.filter(d => d.logged_by !== 'device').map(d => d.date)].filter(d => d && d >= (client.joined_on ?? d)).sort().at(-1);
  const since = lastSeen ?? client.joined_on; // someone who has never logged anything counts from the day they joined
  const sinceSeen = since ? diffDays(since, today) : null;
  const dueSince = since ? ctx.sessions.filter(x => (lastSeen ? x.date > since : x.date >= since) && x.date < today).length : 0;
  const quiet = sinceSeen >= s.quiet_days && dueSince > 0;
  if (quiet) add('quiet', 'red', 'Gone quiet', `Nothing logged ${lastSeen ? `for ${sinceSeen} days` : `since joining on ${fmt(since)}`}, ${dueSince} session${dueSince > 1 ? 's' : ''} due since`, since);

  const now = M.last7(ctx), usual = M.fourWeekAverage(ctx);
  if (!quiet && now.score != null && usual != null && usual - now.score >= s.drop_points)
    add('drop', 'red', 'Adherence drop', `${Math.round(now.score)}% over 7 days, usually ${Math.round(usual)}%${now.training.likely ? `. ${now.training.likely} likely done, waiting for you to confirm` : ''}`, addDays(today, -1), monday(today));

  const week = M.trainingAdherence(ctx, monday(today), addDays(monday(today), 6));
  if (!quiet && week.missed >= s.missed_sessions) add('missed', 'amber', 'Missed sessions', `${week.missed} missed this week, ${week.done} of ${week.due} done`, addDays(today, -1), `${monday(today)}:${week.missed}`);

  const two = ctx.readiness.slice(-2);
  if (two.length === 2 && two.every(r => r.score <= s.low_readiness) && diffDays(two[1].date, today) <= 7)
    add('readiness', 'amber', 'Low readiness', `${two[0].score}/5 on ${fmt(two[0].date)}, ${two[1].score}/5 on ${fmt(two[1].date)}`, two[1].date);

  const w = M.weights(ctx);
  if (w.length) {
    const end = w.at(-1).date, r1 = M.weeklyRate(w, end), r0 = M.weeklyRate(w, addDays(end, -7));
    if (diffDays(end, today) <= 7 && r1 != null && r0 != null && r1 < -s.loss_rate && r0 < -s.loss_rate)
      add('loss', 'amber', 'Losing too fast', `${Math.abs(r0).toFixed(1)}% then ${Math.abs(r1).toFixed(1)}% of bodyweight a week`, end, monday(end));
  }

  if (!quiet && opts.logs_nutrition && now.history >= s.baseline_days && now.nutrition.logged < s.nutrition_min_days)
    add('nutrition', 'amber', 'Nutrition not logged', `${now.nutrition.logged} of 7 days logged`, addDays(today, -1), monday(today));

  for (const [name, list] of M.strengthSeries(ctx)) {
    const three = list.filter(x => !x.deload).slice(-3);
    if (three.length < 3 || diffDays(three[2].date, today) > 21) continue;
    const change = ((three[2].e1rm - three[0].e1rm) / three[0].e1rm) * 100;
    if (change <= -s.lift_drop) {
      add('lift', 'amber', 'Lift dropping', `${name} estimated 1RM ${three[0].e1rm.toFixed(0)} to ${three[2].e1rm.toFixed(0)} kg over 3 sessions`, three[2].date);
      break;
    }
  }

  const stopped = ctx.connections.filter(c => c.status === 'connected' && c.last_data_on && diffDays(c.last_data_on, today) >= s.stale_source_days)
    .map(c => [c.label, c.last_data_on]);
  const sleep = M.recoverySeries(ctx, 'sleep_h');
  if (!stopped.length && sleep.length >= 7 && diffDays(sleep.at(-1).date, today) >= s.stale_source_days) stopped.push(['Sleep', sleep.at(-1).date]);
  if (stopped[0]) add('sync', 'amber', 'Connected app stopped syncing', `${stopped[0][0]}: no new data since ${fmt(stopped[0][1])}`, stopped[0][1]);

  const nights = sleep.filter(p => p.date > addDays(today, -7)).map(p => p.value);
  if (nights.length >= 4 && M.mean(nights) < s.short_sleep) add('sleep', 'amber', 'Short sleep', `${M.mean(nights).toFixed(1)} h average over ${nights.length} nights`, sleep.at(-1).date, monday(today));

  const last = ctx.sessions.at(-1)?.date;
  if (last && last >= today && diffDays(today, last) < s.program_ending_days) add('ending', 'amber', 'Program ending', `Last planned session is ${fmt(last)}`, last);

  if (opts.event_on && opts.event_on >= today && diffDays(today, opts.event_on) <= s.event_days) {
    const n = diffDays(today, opts.event_on);
    add('event', 'info', 'Event close', `${opts.event_name || 'Event'} ${n === 0 ? 'is today' : n === 1 ? 'is tomorrow' : `in ${n} days`}`, opts.event_on);
  }
  for (const p of ctx.programs.filter(p => p.problem)) add(`program-${p.id}`, 'info', 'Program left out of adherence', `${p.name}: ${p.problem}`, p.assigned_on, p.problem);

  return out.sort((a, b) => RANK[a.level] - RANK[b.level]);
}

// Hidden while snoozed, or once reviewed until the facts change.
export function isOpen(flag, actions, today) {
  const a = actions?.[flag.key];
  if (!a) return true;
  if (a.snoozed_until) return a.snoozed_until <= today;
  return a.reviewed_sig !== flag.sig;
}

export function clientWins(ctx) {
  const { today, client } = ctx;
  const out = [];
  const add = (type, title, evidence, date) => out.push({ type, title, evidence, date, client_id: client.id });
  for (const [name, list] of M.strengthSeries(ctx)) {
    const last = list.at(-1), before = list.slice(0, -1);
    if (before.length >= 3 && diffDays(last.date, today) < 7 && last.best_kg > Math.max(...before.map(x => x.best_kg)))
      add('pr', 'Heaviest set yet', `${name} ${last.best_kg} kg × ${last.best_reps}`, last.date);
  }
  const weeks = M.weeklyScores(ctx, 12).slice(0, -1);
  let streak = 0;
  for (const w of [...weeks].reverse()) { if (w.training.due && w.training.pct === 100) streak++; else break; }
  if (streak >= 3) add('streak', 'Streak', `${streak} weeks without a missed session`, weeks.at(-1).to);
  const scored = weeks.filter(w => w.score != null);
  const top = scored.at(-1);
  if (streak < 3 && scored.length >= 4 && top === weeks.at(-1) && top.score > Math.max(...scored.slice(0, -1).map(w => w.score)))
    add('best', 'Best week', `${Math.round(top.score)}% adherence, week of ${fmt(top.from)}`, top.to);
  const prs = out.filter(x => x.type === 'pr');
  return [...prs.slice(0, 1), ...out.filter(x => x.type !== 'pr')];
}
