// The only place that loads or saves. Phase 1: fake clients plus this browser's storage.
// Phase 2 replaces the two marked functions with Supabase calls; nothing else changes.
import { sydneyToday } from '../lib/dates.js';
import { DEFAULTS } from '../lib/settings.js';
import { demoData } from './demo.js';

const KEY = 'lkdnpd.demo.v1'; // unique prefix, so other dashboards on the same address are never touched
const EMPTY = { settings: {}, clientSettings: {}, clients: [], body: [], nutrition: [], nutritionWeeks: [], targets: [], notes: [], actions: [], flagActions: {}, confirms: {}, reviews: {}, prefer: {}, removed: [] };
let mine = null;

function readMine() { // Phase 2: select from the coach-entered tables
  try { return { ...structuredClone(EMPTY), ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return structuredClone(EMPTY); }
}
function writeMine() { // Phase 2: upsert one row
  localStorage.setItem(KEY, JSON.stringify(mine));
}

// A synced value and the coach's own for one day: synced shows, unless switched.
function combine(synced, entered, prefer, kind) {
  const out = new Map(synced.map(x => [`${x.client_id}|${x.date}`, x]));
  for (const e of entered) {
    const k = `${e.client_id}|${e.date}`, s = out.get(k);
    if (!s) out.set(k, e);
    else if (kind === 'body') {
      const useMine = prefer[`${kind}|${k}`] === 'mine';
      const [top, under] = useMine ? [e, s] : [s, e];
      out.set(k, { ...under, ...Object.fromEntries(Object.entries(top).filter(([, v]) => v != null)), other: under });
    } else out.set(k, prefer[`${kind}|${k}`] === 'mine' ? { ...e, other: s } : { ...s, other: e });
  }
  return [...out.values()];
}

export async function load(preview = 'normal') {
  if (preview === 'loading') return new Promise(() => {});
  await new Promise(r => setTimeout(r, 120));
  if (preview === 'error') throw new Error('Could not reach the database.');
  const today = sydneyToday();
  mine = readMine();
  const s = demoData(today);
  if (preview === 'empty') for (const k of Object.keys(s)) if (Array.isArray(s[k])) s[k] = [];
  if (preview === 'stale' || preview === 'very-stale') s.syncRuns[0].finished_at = new Date(Date.now() - (preview === 'stale' ? 30 : 60) * 36e5).toISOString();
  const keep = x => !mine.removed.includes(x.client_id ?? x.id);
  const db = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Array.isArray(v) ? v.filter(keep) : v]));
  const clientSettings = { ...db.clientSettings };
  for (const [id, v] of Object.entries(mine.clientSettings)) clientSettings[id] = { ...clientSettings[id], ...v };
  return {
    ...db, today, clientSettings,
    clients: [...db.clients, ...mine.clients].filter(keep),
    body: combine(db.body, mine.body, mine.prefer, 'body'),
    nutrition: combine(db.nutrition, mine.nutrition, mine.prefer, 'nutrition'),
    nutritionWeeks: mine.nutritionWeeks,
    targets: [...db.targets, ...mine.targets],
    programs: db.programs.map(p => { const start = clientSettings[p.client_id]?.starts?.[p.id]; return start ? { ...p, start_on: start, start_source: 'coach', problem: null } : p; }),
    notes: mine.notes, actions: mine.actions, flagActions: mine.flagActions, confirms: mine.confirms, reviews: mine.reviews, prefer: mine.prefer,
    settings: { ...DEFAULTS, ...mine.settings },
  };
}

const uid = () => crypto.randomUUID();
export async function addRow(table, row) {
  if (['body', 'nutrition', 'nutritionWeeks'].includes(table)) { // one entry per client and day; later entries fill in or replace
    const old = mine[table].find(x => x.client_id === row.client_id && x.date === row.date);
    if (old) { Object.assign(old, Object.fromEntries(Object.entries(row).filter(([, v]) => v != null))); return writeMine(); }
  }
  mine[table].push({ id: uid(), created_at: new Date().toISOString(), source: 'coach', ...row });
  writeMine();
}
export async function updateRow(table, id, patch) { Object.assign(mine[table].find(x => x.id === id) ?? {}, patch); writeMine(); }
export async function removeRow(table, id) { mine[table] = mine[table].filter(x => x.id !== id); writeMine(); }
export async function setKey(table, key, value) { if (value == null) delete mine[table][key]; else mine[table][key] = value; writeMine(); }
export async function patchClient(id, patch) { mine.clientSettings[id] = { ...mine.clientSettings[id], ...patch }; writeMine(); }
export async function deleteClient(id) {
  for (const t of ['clients', 'body', 'nutrition', 'nutritionWeeks', 'targets', 'notes', 'actions']) mine[t] = mine[t].filter(x => (x.client_id ?? x.id) !== id);
  for (const t of ['clientSettings', 'reviews']) delete mine[t][id];
  for (const k of Object.keys(mine.flagActions)) if (k.startsWith(`${id}:`)) delete mine.flagActions[k];
  mine.removed.push(id);
  writeMine();
}
export async function resetDemo() { localStorage.removeItem(KEY); }
