// Small interface kit. h() only ever creates text nodes, so client text can never run as code.
const SVG = 'http://www.w3.org/2000/svg';
function build(el, props, kids) {
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k === 'value' || k === 'checked' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false && x !== '').map(x => (x instanceof Node ? x : document.createTextNode(String(x)))));
  return el;
}
export const h = (tag, props, ...kids) => build(document.createElement(tag), props, kids);
export const s = (tag, props, ...kids) => build(document.createElementNS(SVG, tag), props, kids);

const PATHS = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', review: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3', compare: 'M6 20V10M12 20V4M18 20v-7',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1', settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
  check: 'M5 12l5 5 9-10', cross: 'M6 6l12 12M18 6L6 18', moved: 'M4 12h14M13 7l5 5-5 5', clock: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  ask: 'M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2M12 18v.01', plus: 'M12 5v14M5 12h14', warn: 'M12 4l9 16H3zM12 10v4M12 17v.01', info: 'M12 11v6M12 7v.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  dash: 'M7 12h10', back: 'M15 5l-7 7 7 7', refresh: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6',
};
export const icon = name => s('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, s('path', { d: PATHS[name] }));

export const btn = (label, onclick, { kind = '', ic, ...rest } = {}) => h('button', { type: 'button', class: `btn ${kind}`, onclick, ...rest }, ic && icon(ic), label);
export const chip = (label, kind = '', ic) => h('span', { class: `chip ${kind}` }, ic && icon(ic), label);
export const LEVEL = { red: ['Act now', 'warn'], amber: ['Check', 'clock'], info: ['Note', 'info'] };
export const levelChip = l => chip(LEVEL[l][0], l === 'info' ? '' : l, LEVEL[l][1]);
export const BAND_ICON = { green: 'check', amber: 'clock', red: 'warn', none: 'dash' };
export const bandChip = b => chip(b.word, b.key === 'none' ? '' : b.key, BAND_ICON[b.key]);
export const info = text => h('button', { type: 'button', class: 'info', 'data-tip': text, 'aria-label': `How this works: ${text}` }, icon('info'));
// Keeps the info button on the same line as the last word.
export const tipped = (label, tip) => { if (!tip) return label; const words = label.split(' '), last = words.pop(); return [words.length ? `${words.join(' ')} ` : '', h('span', { class: 'keep' }, last, info(tip))]; };
export const card = (title, tip, ...kids) => h('section', { class: 'card' }, title && h('header', null, h('h2', null, tipped(title, tip))), ...kids);
export const brand = () => h('div', { class: 'brand' }, h('img', { src: 'assets/logo.svg', alt: '', width: 44, height: 44 }), h('div', null, 'LKDN', h('small', null, 'Performance')));
export const empty = text => h('p', { class: 'empty' }, text);
export const field = (label, control) => h('label', { class: 'field' }, label, control);
export const select = (options, value, onchange) => h('select', { onchange: e => onchange?.(e.target.value) }, options.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v, selected: v === value }, l); }));
export const segment = (options, value, onpick, label) => h('div', { class: 'seg', role: 'group', 'aria-label': label }, options.map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: () => onpick(v) }, l)));
export const table = (heads, rows) => h('div', { class: 'scroll' }, h('table', null, h('thead', null, h('tr', null, heads.map(x => h('th', { scope: 'col' }, x)))), h('tbody', null, rows.map(r => h('tr', null, r.map(c => h('td', null, c)))))));

export const SOURCE = { superset: 'Superset', cronometer: 'Cronometer', garmin: 'Garmin', apple_health: 'Apple Health', oura: 'Oura', coach: 'Entered by you' };
export const sourced = (text, source, detail) => h('span', { class: 'src num', tabindex: 0, 'data-tip': `${SOURCE[source] ?? source}${detail ? `\n${detail}` : ''}` }, text);
export const stat = (label, value, note, tip) => h('div', { class: 'stat' }, h('span', null, tipped(label, tip)), h('b', { class: 'num' }, value), note && h('span', null, note));

// Tooltips: hover, keyboard focus, or tap.
export function startTips() {
  let box = null;
  const hide = () => { box?.remove(); box = null; };
  const show = el => {
    hide();
    box = h('div', { id: 'tip', role: 'tooltip' }, el.dataset.tip);
    (el.closest('dialog') ?? document.body).append(box);
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    const top = r.top - b.height - 8;
    box.style.left = `${Math.max(8, Math.min(innerWidth - b.width - 8, r.left + r.width / 2 - b.width / 2))}px`;
    box.style.top = `${top < 8 ? r.bottom + 8 : top}px`;
  };
  const find = e => e.target.closest?.('[data-tip]');
  document.addEventListener('pointerover', e => { if (e.pointerType === 'mouse') { const el = find(e); el ? show(el) : hide(); } });
  document.addEventListener('focusin', e => { const el = find(e); el?.matches(':focus-visible') ? show(el) : hide(); });
  document.addEventListener('click', e => { const el = find(e); el ? show(el) : hide(); });
  document.addEventListener('scroll', hide, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
}
export function toast(text) {
  document.getElementById('toast')?.remove();
  const t = h('div', { id: 'toast', role: 'status' }, text);
  (document.querySelector('dialog[open]') ?? document.body).append(t); // an open dialog covers everything else
  setTimeout(() => t.remove(), 2600);
}
export function modal(title, ...kids) {
  const d = h('dialog', { 'aria-label': title }, h('div', { class: 'dlg' }, h('header', null, h('h2', null, title), btn('Close', () => d.close(), { kind: 'quiet' })), ...kids));
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  document.body.append(d);
  d.showModal();
  return d;
}
export async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Copy was blocked. Select the text and copy it by hand.'); }
}
