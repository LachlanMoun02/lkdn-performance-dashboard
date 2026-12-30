// Hand-rolled SVG charts. Gaps stay gaps. One y-axis per chart, always.
import { addDays, diffDays, fmt } from './lib/dates.js';
import { h, s } from './ui.js';

export function ticks(min, max, n = 4) {
  const span = max - min || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, ...(mag >= 10 ? [2.5] : []), 5, 10].map(m => m * mag).find(x => x >= raw);
  const out = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 0.999; v += step) out.push(+v.toFixed(6));
  if (out.length < 2) out.push(+(out[0] + step).toFixed(6)); // every value the same: still needs some height
  return out;
}

/* series: { name, type: 'line'|'dots'|'bars', lead, points: [{date, value, note, partial}], gap (days a line may span) }
   refs:   { name, points: [{date, value}] } a target that holds from each date */
export function chart({ label, from, to, series, refs = [], unit = '', fmtY = v => String(Math.round(v * 10) / 10), zero = false, max, height = 190, barDays = 1 }) {
  const live = series.map(x => ({ ...x, points: x.points.filter(p => p.value != null && p.date >= from && p.date <= to) }));
  const all = live.flatMap(x => x.points.map(p => p.value));
  if (!all.length) return h('p', { class: 'empty' }, 'No data in this range.');
  const steps = refs.map(r => ({ ...r, points: r.points.filter(p => p.date <= to) })).filter(r => r.points.length);
  const refVals = steps.flatMap(r => r.points.filter((p, i) => (r.points[i + 1]?.date ?? '9') > from).map(p => p.value));
  const ys = max ? Array.from({ length: (max <= 5 ? max : 4) + 1 }, (_, i) => i * (max <= 5 ? 1 : max / 4)) : ticks(zero ? 0 : Math.min(...all, ...refVals), Math.max(...all, ...refVals));
  const [y0, y1] = [ys[0], ys.at(-1)];
  const n = diffDays(from, to) + 1;
  const wrap = h('div', { class: 'chart' });
  const many = series.length + steps.length > 1;
  const legend = many && h('div', { class: 'legend' }, live.map(x => h('span', null, h('i', { class: `${x.lead && x.type !== 'bars' ? 'lead' : ''} ${x.type === 'dots' ? 'd' : x.type === 'bars' ? 'b' : ''}` }), x.name)), steps.map(r => h('span', null, h('i', { class: 'ref' }), r.name)));

  function draw() {
    const W = wrap.clientWidth;
    if (!W) return;
    const L = Math.max(...ys.map(v => fmtY(v).length)) * 7 + 10, T = 18, B = 24, R = 8, H = height;
    const slot = (W - L - R) / n;
    const X = d => L + (diffDays(from, d) + 0.5) * slot, Y = v => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', tabindex: 0, 'aria-label': `${label}. ${live.map(x => (x.points.length ? `${x.name}: latest ${fmtY(x.points.at(-1).value)} ${unit}` : '')).filter(Boolean).join('. ')}. Use arrow keys to read values.` });
    ys.forEach(v => svg.append(s('line', { class: 'gridl', x1: L, x2: W - R, y1: Y(v), y2: Y(v) }), s('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end' }, fmtY(v))));
    if (unit) svg.append(s('text', { x: 0, y: 8 }, unit));
    // Weekly charts label week starts; daily charts label days.
    const every = barDays * Math.max(1, Math.ceil(n / barDays / Math.max(2, Math.floor((W - L) / 64))));
    for (let i = 0; i < n; i += every) {
      const x = L + (i + barDays / 2) * slot;
      if (x < W - 18) svg.append(s('text', { x, y: H - 6, 'text-anchor': 'middle' }, fmt(addDays(from, i))));
    }
    for (const x of live) {
      if (x.type === 'bars') {
        const bw = Math.max(1.5, Math.min(28, slot * barDays - 2));
        const latest = x.points.findLast(p => !p.partial); // the accent marks only the latest finished bar
        for (const p of x.points) {
          const cx = barDays > 1 ? L + (diffDays(from, p.date) + barDays / 2) * slot : X(p.date), y = Y(p.value), r = Math.min(4, bw / 2, Y(y0) - y);
          svg.append(s('path', { class: `brr ${x.lead && p === latest ? 'lead' : ''} ${p.partial ? 'part' : ''}`, d: `M${cx - bw / 2} ${Y(y0)}V${y + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${Y(y0)}z` }));
        }
      } else if (x.type === 'line') {
        let d = '';
        x.points.forEach((p, i) => { const prev = x.points[i - 1]; d += `${prev && diffDays(prev.date, p.date) <= (x.gap ?? 1) ? 'L' : 'M'}${X(p.date)} ${Y(p.value)}`; });
        svg.append(s('path', { class: `ln ${x.lead ? 'lead' : ''}`, d }));
        x.points.forEach((p, i) => { // a lone point between gaps would vanish as a line
          const a = x.points[i - 1], b = x.points[i + 1], g = x.gap ?? 1;
          if (x.marks || ((!a || diffDays(a.date, p.date) > g) && (!b || diffDays(p.date, b.date) > g))) svg.append(s('circle', { class: `dot ${x.lead ? 'lead' : ''}`, cx: X(p.date), cy: Y(p.value), r: 4 }));
        });
      } else x.points.forEach(p => svg.append(s('circle', { class: `dot ${x.lead ? 'lead' : ''}`, cx: X(p.date), cy: Y(p.value), r: slot < 5 ? 3 : 4 })));
    }
    for (const r of steps) {
      let d = '';
      r.points.forEach((p, i) => {
        const a = p.date < from ? from : p.date, b = r.points[i + 1]?.date ?? addDays(to, 1);
        if (b <= from) return;
        d += `${d ? 'L' : 'M'}${X(a) - slot / 2} ${Y(p.value)}H${X(b > to ? to : b) + (b > to ? slot / 2 : -slot / 2)}`;
      });
      svg.append(s('path', { class: 'ln ref', d }));
    }
    const dates = [...new Set(live.flatMap(x => x.points.map(p => p.date)))].sort();
    const centre = d => (barDays > 1 ? L + (diffDays(from, d) + barDays / 2) * slot : X(d));
    const cross = s('line', { class: 'cross', y1: T, y2: H - B, visibility: 'hidden' }), tip = h('div', { class: 'ctip', hidden: true });
    svg.append(cross);
    let at = -1;
    const show = i => {
      at = i;
      const d = dates[i], x = centre(d);
      cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.setAttribute('visibility', 'visible');
      const lines = live.map(z => { const p = z.points.find(q => q.date === d); return p && `${z.name}: ${fmtY(p.value)} ${unit}${p.partial ? ' (so far)' : ''}${p.note ? `\n${p.note}` : ''}`; });
      const goals = steps.map(r => { const p = r.points.filter(q => q.date <= d).at(-1); return p && `${r.name}: ${fmtY(p.value)} ${unit}`; });
      tip.textContent = [barDays > 1 ? `Week of ${fmt(d)}` : fmt(d), ...lines, ...goals].filter(Boolean).join('\n');
      tip.hidden = false;
      tip.style.left = `${Math.max(0, Math.min(W - tip.offsetWidth, x > W / 2 ? x - tip.offsetWidth - 10 : x + 10))}px`;
    };
    const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
    const nearest = e => { const x = e.clientX - svg.getBoundingClientRect().left; return dates.reduce((b, d, i) => (Math.abs(centre(d) - x) < Math.abs(centre(dates[b]) - x) ? i : b), 0); };
    svg.addEventListener('pointermove', e => show(nearest(e)));
    svg.addEventListener('pointerdown', e => show(nearest(e)));
    svg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', e => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (step) { e.preventDefault(); show(Math.max(0, Math.min(dates.length - 1, at < 0 ? dates.length - 1 : at + step))); }
    });
    wrap.replaceChildren(...[legend, svg, tip].filter(Boolean));
  }
  new ResizeObserver(draw).observe(wrap);

  const dates = [...new Set(live.flatMap(x => x.points.map(p => p.date)))].sort().reverse();
  const cell = (x, d) => { const p = x.points.find(q => q.date === d); return p ? `${fmtY(p.value)}${p.partial ? ' so far' : ''}` : '–'; };
  return h('div', null, wrap, h('details', { class: 'data' }, h('summary', null, 'View as table'), h('div', { class: 'scroll' }, h('table', null,
    h('thead', null, h('tr', null, h('th', null, barDays > 1 ? 'Week of' : 'Date'), live.map(x => h('th', null, `${x.name}${unit ? ` (${unit})` : ''}`)))),
    h('tbody', null, dates.map(d => h('tr', null, h('td', null, fmt(d)), live.map(x => h('td', null, cell(x, d))))))))));
}

// Four weekly points, 0 to 100. A missing week leaves a gap.
export function sparkline(values, label) {
  const W = 92, H = 34, x = i => 5 + i * ((W - 10) / (values.length - 1)), y = v => H - 5 - (v / 100) * (H - 10);
  let d = '', pen = false;
  values.forEach((v, i) => { if (v == null) pen = false; else { d += `${pen ? 'L' : 'M'}${x(i)} ${y(v)}`; pen = true; } });
  const last = values.findLastIndex(v => v != null);
  return s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label },
    s('line', { class: 'gridl', x1: 0, x2: W, y1: y(0), y2: y(0) }), d && s('path', { class: 'ln', d }), last >= 0 && s('circle', { class: 'dot lead', cx: x(last), cy: y(values[last]), r: 4 }));
}
