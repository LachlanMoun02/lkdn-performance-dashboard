import { moveSessions } from '../lib/normalise.js';

// A synced value and the coach's own for one day: synced shows, unless switched.
export function combine(synced, entered, prefer, kind) {
  const out = new Map(synced.map(x => [`${x.client_id}|${x.date}`, x]));
  for (const e of entered) {
    const k = `${e.client_id}|${e.date}`, s = out.get(k), useMine = prefer[`${kind}|${k}`] === 'mine';
    if (!s) out.set(k, e);
    else if (kind === 'body') { // weight can be synced while waist is typed, so fill gaps from the other
      const [top, under] = useMine ? [e, s] : [s, e];
      out.set(k, { ...under, ...Object.fromEntries(Object.entries(top).filter(([, v]) => v != null)), other: under });
    } else out.set(k, useMine ? { ...e, other: s } : { ...s, other: e });
  }
  return [...out.values()];
}
// A start date the coach set replaces the one worked out from Superset, and the sessions move with it.
export function withStarts(programs, planned, settings) {
  const moved = new Map();
  const list = programs.map(p => {
    const start = settings[p.client_id]?.starts?.[p.id];
    if (!start) return p;
    if (p.start_on) moved.set(p.id, [p.start_on, start]);
    return { ...p, start_on: start, start_source: 'coach', problem: null };
  });
  if (!moved.size) return { programs: list, planned };
  const mine = [...moved].flatMap(([id, [from, to]]) => moveSessions(planned.filter(s => s.program_id === id), from, to));
  return { programs: list, planned: [...planned.filter(s => !moved.has(s.program_id)), ...mine] };
}
