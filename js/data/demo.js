// Obviously fake clients. Each one exists to exercise a rule. Nothing here comes from a real person.
import { addDays, days, monday, weekday } from '../lib/dates.js';

const LIFTS = {
  Lower: [['Barbell Back Squat', 80, 5, 3], ['Romanian Deadlift', 70, 8, 3], ['Bulgarian Split Squat', 14, 8, 3]],
  Upper: [['Barbell Bench Press', 60, 6, 3], ['Barbell Overhead Press', 35, 8, 3], ['Chest-Supported Dumbbell Row', 22.5, 10, 3]],
  'Full Body': [['Trap Bar Deadlift', 90, 5, 3], ['Dumbbell Incline Chest Press', 20, 10, 3], ['Lat Pulldown', 50, 10, 3]],
};
const S = (wd, title, kind = 'gym') => ({ wd, title, kind });
const HYBRID = [S(0, 'Lower'), S(1, 'Easy Run 6 km', 'run'), S(2, 'Upper'), S(4, 'Full Body'), S(5, 'Tempo Run 5 km', 'run')];
const GYM3 = [S(0, 'Lower'), S(2, 'Upper'), S(4, 'Full Body')];

const CLIENTS = [
  { id: 'demo-01', name: 'Wally Wombat', type: 'Online', goal_type: 'cut', goal: 'Lean out for summer', plan: GYM3, hit: 0.97, strength: 0.9, gain: 1.012, weight: [92, -0.45], target: 84, kcal: 2300, protein: 180, food: 0.95, habits: ['protein', 'steps', 'weigh'], sources: ['garmin', 'cronometer'], sleep: 7.4 },
  { id: 'demo-02', name: 'Kiki Kookaburra', type: 'Hybrid', goal_type: 'performance', goal: 'HYROX doubles under 70 min', plan: HYBRID, hit: 0.95, strength: 0.75, gain: 1.01, weight: [61, 0], kcal: 2400, protein: 120, food: 0.85, habits: ['protein', 'sleep'], sources: ['garmin', 'cronometer', 'oura'], sleep: 7.8, event: ['HYROX (demo)', 12], tags: ['Race prep'] },
  { id: 'demo-03', name: 'Quentin Quokka', type: 'Online', goal_type: 'gain', goal: 'Add 4 kg of muscle', plan: GYM3, hit: 0.85, strength: 1, gain: 1.008, weight: [74, 0.15], target: 78, kcal: 3000, protein: 160, food: 0.7, habits: ['protein', 'weigh'], sources: ['apple_health', 'cronometer'], sleep: 7, quiet: 7 },
  { id: 'demo-04', name: 'Penny Platypus', type: 'In-person', goal_type: 'maintain', goal: 'Return to pain-free squats', plan: GYM3, hit: 0.9, strength: 0.55, gain: 1.004, weight: [66, 0], habits: ['walk', 'sleep'], sources: ['apple_health'], sleep: 7.2, injury: 'Left knee, demo note. Keep squats to a box and stop above 3/10.', pain: 'Sharp pain in my left knee on the last set <script>alert("this must show as text")</script>' },
  { id: 'demo-05', name: 'Eddie Echidna', type: 'Online', goal_type: 'cut', goal: 'Drop to 78 kg', plan: GYM3, hit: 0.92, strength: 0.85, gain: 1.002, weight: [89, -0.55], fast: true, target: 78, kcal: 2000, protein: 170, food: 0.9, habits: ['protein', 'steps', 'weigh'], sources: ['garmin', 'cronometer'], sleep: 6.9 },
  { id: 'demo-06', name: 'Tilly Tawny Frogmouth', type: 'Online', goal_type: 'cut', goal: 'Lose 5 kg by autumn', plan: GYM3, hit: 0.8, strength: 0.5, gain: 1.006, weight: [71, -0.2], target: 66, proteinOnly: true, protein: 110, kcal: 1700, logs_nutrition: true, habits: ['protein', 'steps'], sources: [] },
  { id: 'demo-07', name: 'Barry Bilby', type: 'Hybrid', goal_type: 'performance', goal: 'First marathon', plan: [S(0, 'Full Body'), S(1, 'Easy Run 8 km', 'run'), S(3, 'Intervals 6 × 800 m', 'run'), S(6, 'Long Run 16 km', 'run')], hit: 0.88, strength: 0.8, gain: 1.004, weight: [78, 0], habits: ['sleep'], sources: ['garmin'], sleep: 5.4, tired: true, event: ['Marathon (demo)', 60] },
  { id: 'demo-08', name: 'Gina Galah', type: 'Online', goal_type: 'performance', goal: '10 km under 50 min', plan: [S(1, 'Easy Run 6 km', 'run'), S(2, 'Full Body'), S(3, 'Tempo Run 5 km', 'run'), S(6, 'Long Run 10 km', 'run')], hit: 0.9, strength: 0.6, gain: 1.006, weight: [59, 0], habits: ['protein'], sources: ['garmin', 'apple_health'], sleep: 7.1, untickedRuns: true, sleepStops: 5 },
  { id: 'demo-09', name: 'Dougie Dingo', type: 'In-person', goal_type: 'gain', goal: 'Bench 110 kg', plan: GYM3, hit: 0.9, strength: 1.4, gain: 1.01, weight: [84, 0.1], target: 87, kcal: 3200, protein: 180, food: 0.8, habits: ['protein'], sources: ['cronometer'], liftDrop: true, ending: 6 },
  { id: 'demo-10', name: 'Nora Numbat', type: 'Online', goal_type: 'maintain', goal: 'Build a routine', plan: GYM3, hit: 1, strength: 0.4, gain: 1, habits: ['protein'], sources: [], newDays: 4 },
  { id: 'demo-11', name: 'Percy Possum', type: 'Online', status: 'invited' },
  { id: 'demo-12', name: 'Mabel Magpie', type: 'In-person', status: 'manual', goal_type: 'cut', goal: 'Lose 3 kg', weightOnly: [68, -0.1] },
  { id: 'demo-13', name: 'You (demo coach)', type: 'Hybrid', is_self: true, goal_type: 'performance', goal: 'HYROX build', plan: HYBRID, hit: 0.8, strength: 1.2, gain: 1.006, weight: [82, -0.1], habits: ['protein'], sources: ['garmin'], sleep: 7 },
];

const HABITS = {
  protein: c => ({ title: `Hit ${c.protein ?? 130} g protein`, goal_value: c.protein ?? 130, goal_unit: 'g' }),
  steps: () => ({ title: 'Walk 10,000 steps', goal_value: 10000, goal_unit: 'steps' }),
  sleep: () => ({ title: 'Sleep 7+ hours', goal_value: 7, goal_unit: 'h' }),
  walk: () => ({ title: 'Mobility before bed' }),
  weigh: () => ({ title: 'Morning weigh-in', times_per_week: 3 }),
};
const LABELS = { garmin: 'Garmin', apple_health: 'Apple Health', oura: 'Oura', cronometer: 'Cronometer' };

function random(seed) { // same fake data every load
  let a = [...seed].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261);
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const round = (x, step) => Math.round(x / step) * step;

export function demoData(today) {
  const db = { clients: [], clientSettings: {}, programs: [], planned: [], done: [], activities: [], habits: [], habitDays: [], readiness: [], recovery: [], nutrition: [], targets: [], body: [], checkins: [], connections: [], syncRuns: [] };
  const horizon = 7 * 13;

  for (const c of CLIENTS) {
    const r = random(c.id), wobble = n => (r() + r() - 1) * n, id = c.id;
    const joined = c.newDays ? addDays(today, -c.newDays) : addDays(monday(today), -horizon);
    db.clients.push({ id, name: c.name, status: c.status ?? 'active', is_self: !!c.is_self, joined_on: joined, superset_url: c.status === 'manual' ? null : 'https://www.supersetapp.com/', injury: c.injury ?? null, experience: 'Demo profile', goal_text: c.goal ?? null });
    const opts = db.clientSettings[id] = { type: c.type, goal_type: c.goal_type ?? null, goal: c.goal ?? null, tags: c.tags ?? [], logs_nutrition: c.logs_nutrition ?? !!c.food };
    if (c.event) Object.assign(opts, { event_name: c.event[0], event_on: addDays(today, c.event[1]) });
    if (c.target) Object.assign(opts, { goal_metric: 'weight', goal_start: c.weight[0], goal_target: c.target, goal_start_on: joined, goal_by: addDays(today, 70), goal_unit: 'kg' });

    const weighDays = (start, rate, list) => list.forEach((d, i) => {
      const weeks = (i / list.length) * (horizon / 7);
      const extra = c.fast ? Math.max(0, weeks - 10) * -0.75 : 0;
      db.body.push({ id: `${id}-b-${d}`, client_id: id, date: d, weight_kg: Math.round((start + rate * weeks + extra + wobble(0.5)) * 10) / 10, source: 'superset' });
    });
    if (c.weightOnly) weighDays(...c.weightOnly, days(joined, today).filter(d => weekday(d) === 0));
    if (!c.plan) continue;

    // Programs: an earlier block, then the current one.
    const lastPlanned = c.ending ? addDays(today, c.ending) : addDays(monday(today), 7 * 5 + 6);
    const split = addDays(monday(today), -7 * 3);
    const blocks = c.newDays ? [[joined, lastPlanned, 'Block 1: Foundations']] : [[joined, addDays(split, -1), 'Block 1: Build'], [split, lastPlanned, 'Block 2: Progress']];
    const stop = c.quiet ? addDays(today, -c.quiet) : today;
    const sources = c.sources ?? [];
    const watch = sources.find(s => s !== 'cronometer');

    blocks.forEach(([from, to, name], b) => {
      const pid = `${id}-p${b}`;
      db.programs.push({ id: pid, client_id: id, name, kind: 'gym', assigned_on: from, start_on: from, start_source: 'assigned week', problem: null });
      for (const d of days(from, to)) {
        const s = c.plan.find(x => x.wd === weekday(d));
        if (!s) continue;
        const sid = `${id}-s-${d}`;
        const week = Math.floor(days(joined < d ? joined : d, d).length / 7);
        const deload = week === 6;
        const title = `${s.title}${deload && s.kind === 'gym' ? ' (Deload)' : ''}`;
        db.planned.push({ id: sid, client_id: id, program_id: pid, date: d, title, kind: s.kind });
        const recentRun = s.kind === 'run' && c.untickedRuns && d < today && d >= addDays(today, -7);
        const perfect = c.newDays || (c.hit > 0.94 && d >= addDays(today, -35));
        if (d > today || d > stop || (d === today && r() < 0.6)) continue;
        const move = !perfect && r() < 0.12 && weekday(d) < 6 && addDays(d, 1) <= today && !recentRun ? 1 : 0;
        const run = s.kind === 'run' ? { km: +(s.title.match(/(\d+) km/)?.[1] ?? 7) } : null;
        const doIt = perfect || r() < c.hit;
        if (run && watch && doIt) {
          const minutes = Math.round(run.km * (/Tempo|Interval/.test(s.title) ? 5.1 : 6.2) * (1 - week * 0.004) + wobble(1.5));
          const rec = { client_id: id, date: addDays(d, move), type: 'RUNNING', minutes, km: Math.round((run.km + wobble(0.2)) * 100) / 100, avg_hr: Math.round(148 + wobble(14)) };
          db.activities.push({ ...rec, id: `${sid}-w`, device: 'Demo watch', source: watch });
          if (sources.includes('garmin') && sources.includes('apple_health')) db.activities.push({ ...rec, id: `${sid}-w2`, minutes: minutes + 1, device: 'Demo watch', source: 'apple_health' });
        }
        if (recentRun || !doIt) continue;
        const exercises = run
          ? [{ name: s.title, group: 'main', prescribed: { reps: `${run.km} km` }, performed: watch ? [] : [{ weight_kg: null, reps: run.km * 1000, unit: 'm' }] }]
          : [{ name: 'World’s Greatest Stretch', group: 'warmup', prescribed: { sets: 1, reps: '5' }, performed: [{ weight_kg: null, reps: 5, unit: 'reps' }] },
            ...LIFTS[s.title].map(([ex, kg, reps, sets]) => {
              const falling = c.liftDrop && ex === 'Barbell Bench Press' && d >= addDays(today, -21) ? 0.95 ** (Math.floor(days(addDays(today, -21), d).length / 7) + 1) : 1;
              const plan = round(kg * c.strength * c.gain ** week * (deload ? 0.8 : 1), 2.5) || 2.5;
              return { name: ex, group: 'main', prescribed: { sets, reps: String(reps), weight_kg: plan }, performed: Array.from({ length: sets }, (_, i) => ({ weight_kg: round(plan * falling, falling < 1 ? 2.5 : 0.5), original: null, reps: reps + (i === sets - 1 ? Math.round(wobble(1.4)) : 0), unit: 'reps' })) };
            }),
            { name: 'Dead Bug', group: 'main', prescribed: { sets: 2, reps: '10' }, performed: [{ weight_kg: null, reps: 10, unit: 'reps' }, { weight_kg: null, reps: 10, unit: 'reps' }] }];
        const day = addDays(d, move);
        db.done.push({ id: `${sid}-d`, client_id: id, planned_id: sid, completed_at: `${day}T0${7 + Math.floor(r() * 2)}:30:00+00:00`, title, kind: s.kind, duration_min: run ? null : Math.round(58 + wobble(14)), difficulty: ['low', 'medium', 'medium', 'high'][Math.floor(r() * 4)], comment: r() < 0.08 ? 'Felt strong today' : null, exercises });
      }
    });
    if (c.pain) { const d = db.done.filter(x => x.client_id === id).at(-1); if (d) d.comment = c.pain; }

    (c.habits ?? []).forEach((h, i) => {
      const habit = { id: `${id}-h${i}`, client_id: id, start_on: c.newDays ? joined : addDays(today, -56), goal_value: null, goal_unit: null, ...HABITS[h](c) };
      db.habits.push(habit);
      for (const d of days(habit.start_on, today)) {
        if (d > stop || (h === 'weigh' && ![0, 2, 4].includes(weekday(d)))) continue;
        const logs = h === 'steps' || r() < (c.proteinOnly && d >= addDays(today, -7) ? 0.35 : 0.88);
        if (!logs) continue;
        const value = habit.goal_value == null ? null : h === 'steps' ? Math.round(9800 + wobble(5200)) : h === 'sleep' ? Math.round((c.sleep + wobble(1.2)) * 10) / 10 : Math.round(habit.goal_value * (1.02 + wobble(0.16)));
        db.habitDays.push({ client_id: id, habit_id: habit.id, date: d, completed: true, value: d === today && h === 'steps' ? 3100 : value, logged_by: h === 'steps' ? 'device' : 'client' });
      }
    });

    const from = c.newDays ? joined : addDays(today, -80);
    for (const d of days(from, today)) {
      if (d > stop) continue;
      if (r() < 0.75) db.readiness.push({ client_id: id, date: d, score: c.tired && d >= addDays(today, -4) ? 2 : Math.min(5, Math.max(1, Math.round(4 + wobble(1.6)))) });
      if (watch && r() < 0.95) {
        const noSleep = c.sleepStops && d > addDays(today, -c.sleepStops);
        const fade = c.tired && d < addDays(today, -7) ? 1.4 : 0;
        db.recovery.push({ client_id: id, date: d, source: watch, steps: d === today ? 3100 : Math.round(9200 + wobble(4200)), active_kcal: Math.round(480 + wobble(260)), sleep_h: noSleep ? null : Math.round((c.sleep + fade + wobble(1)) * 100) / 100, resting_hr: noSleep ? null : Math.round(54 + wobble(6)), hrv: watch === 'garmin' && !noSleep ? Math.round(62 + wobble(18)) : null });
      }
      if (c.food && !c.proteinOnly && r() < c.food) {
        const kcal = Math.round(c.kcal * (1 + wobble(0.13))), protein = Math.round(c.protein * (1.02 + wobble(0.16)));
        const part = d === today ? 0.4 : 1, fat = Math.round(kcal * 0.28 / 9), carbs = Math.max(0, (kcal - protein * 4 - fat * 9) / 4);
        db.nutrition.push({ id: `${id}-n-${d}`, client_id: id, date: d, kcal: Math.round(kcal * part), protein: Math.round(protein * part), fat: Math.round(fat * part), carbs: Math.round(carbs * part), source: 'cronometer' });
      }
    }
    if (c.kcal) {
      const t = (start_on, kcal) => { const fat = Math.round(kcal * 0.28 / 9); db.targets.push({ id: `${id}-t-${start_on}`, client_id: id, start_on, kcal, protein: c.protein, fat, carbs: Math.round((kcal - c.protein * 4 - fat * 9) / 4) }); };
      t(from, c.kcal + (c.goal_type === 'cut' ? 200 : 0)); t(addDays(today, -28), c.kcal);
    }
    if (c.weight) weighDays(...c.weight, days(joined, stop).filter(d => [0, 2, 4, 5].includes(weekday(d)) && r() < 0.95));

    for (let i = 0; i < 4 && !c.newDays; i++) {
      const due = addDays(monday(today), -7 * i - 1);
      const sent = due <= stop && !(i === 0 && c.hit < 0.9);
      db.checkins.push({ id: `${id}-c${i}`, client_id: id, due_on: due, status: sent ? 'submitted' : 'missed', submitted_on: sent ? due : null, answers: sent ? [
        { question: 'How did the week go?', answer: ['Solid week, hit every session.', 'Busy at work but got most of it done.', 'Good energy, sleep was average.', 'Happy with the lifts this week.'][i] },
        { question: 'Anything you want to change?', answer: i === 1 ? 'Could we swap the Friday session?' : 'All good' }] : [] });
    }
    for (const src of ['garmin', 'apple_health', 'oura', 'cronometer']) {
      if (!sources.includes(src)) continue;
      const last = [...db.recovery, ...db.nutrition].filter(x => x.client_id === id && (src === 'cronometer' ? x.kcal != null : x.source === watch && x.kcal == null)).map(x => x.date).sort().at(-1) ?? null;
      db.connections.push({ client_id: id, source: src, label: LABELS[src], status: last ? 'connected' : 'not_shared', last_data_on: last });
    }
  }
  // One program without a start date, to show how it is handled.
  db.programs.push({ id: 'demo-02-px', client_id: 'demo-02', name: 'Block 3: Off-season', kind: 'gym', assigned_on: addDays(today, -10), start_on: null, start_source: null, problem: 'Start date needed: other blocks were assigned the same week' });

  const at = new Date(); at.setHours(at.getHours() - 9);
  db.syncRuns.push({ id: 'demo-run', status: 'ok', finished_at: at.toISOString(), clients: db.clients.length, errors: [] });
  return db;
}
