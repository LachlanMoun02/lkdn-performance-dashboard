// Reads pasted rows such as "30 Dec, 81.4" or "2026-12-30  2200  160". Bad rows are reported, never guessed.
import { addDays, sydneyToday } from './dates.js';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const LIMITS = { weight_kg: [30, 250], waist_cm: [40, 200], kcal: [300, 8000], protein: [0, 500], carbs: [0, 1200], fat: [0, 400] };
export const inRange = (key, v) => v == null || (Number.isFinite(v) && v >= LIMITS[key][0] && v <= LIMITS[key][1]);

export function parseDate(text, today = sydneyToday()) {
  const t = text.trim().toLowerCase();
  let y, m, d, x;
  if ((x = t.match(/^(\d{4})-(\d{2})-(\d{2})$/))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = t.match(/^(\d{1,2})[\s/-]([a-z]{3})[a-z]*(?:[\s/-](\d{4}))?$/)) && MONTHS.includes(x[2])) [d, m, y] = [+x[1], MONTHS.indexOf(x[2]) + 1, x[3] && +x[3]];
  else if ((x = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/))) [d, m, y] = [+x[1], +x[2], x[3] && +x[3]];
  else return null;
  const make = yr => `${yr}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  let out = make(y ?? +today.slice(0, 4));
  if (m < 1 || m > 12 || d < 1 || Number.isNaN(Date.parse(`${out}T00:00Z`)) || addDays(out, 0) !== out) return null;
  if (!y && out > today) out = make(+today.slice(0, 4) - 1); // no year given: the most recent one
  return out;
}

export function parseRows(text, fields, today = sydneyToday()) {
  return text.split(/\r?\n/).filter(l => l.trim()).map(line => {
    const x = line.trim().match(/^(\d{4}-\d{2}-\d{2}|\d{1,2}[\s/-][A-Za-z]{3,}(?:[\s/-]\d{4})?|\d{1,2}\/\d{1,2}(?:\/\d{4})?)\s*[,\t:; ]\s*(.+)$/);
    const date = x && parseDate(x[1], today);
    if (!date) return { line, error: 'Date not recognised' };
    if (date > today) return { line, error: 'Date is in the future' };
    const nums = x[2].replace(/\b(kg|cm|kcal|g)\b/gi, '').split(/[,\t; ]+/).filter(Boolean).map(Number);
    if (!nums.length || nums.length > fields.length || nums.some(n => !Number.isFinite(n))) return { line, error: 'Numbers not recognised' };
    const row = Object.fromEntries(nums.map((n, i) => [fields[i], n]));
    const bad = Object.keys(row).find(k => !inRange(k, row[k]));
    return bad ? { line, error: `${row[bad]} looks wrong` } : { line, date, row };
  });
}
