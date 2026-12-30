import * as store from './data/store.js';
import { clientContext, last7, weeklyScores } from './lib/metrics.js';
import { clientFlags, clientWins, isOpen } from './lib/flags.js';
import { fmtTime } from './lib/dates.js';
import { h, icon, btn, startTips } from './ui.js';
import { overview } from './views/overview.js';
import { clientPage } from './views/client.js';
import { review } from './views/review.js';
import { compare } from './views/compare.js';
import { connections } from './views/connections.js';
import { settings } from './views/settings.js';

const NAV = [['overview', 'Overview', 'home'], ['review', 'Review', 'review'], ['compare', 'Compare', 'compare'], ['connections', 'Connections', 'link'], ['settings', 'Settings', 'settings']];
const VIEWS = { overview, client: clientPage, review, compare, connections, settings };

// What every view receives.
const app = {
  db: null, error: null, preview: 'normal', range: { key: '28d' }, filters: {},
  ctx(id) { return memo(`ctx:${id}`, () => clientContext(app.db, id, app.db.settings, app.db.today)); },
  score(id) { return memo(`score:${id}`, () => last7(app.ctx(id))); },
  weeks(id) { return memo(`weeks:${id}`, () => weeklyScores(app.ctx(id), 12)); },
  flags(id) { return memo(`flags:${id}`, () => clientFlags(app.ctx(id))); },
  openFlags(id) { return app.flags(id).filter(f => isOpen(f, app.db.flagActions, app.db.today)); },
  wins(id) { return memo(`wins:${id}`, () => clientWins(app.ctx(id))); },
  clients({ self = false, invited = true } = {}) { return app.db.clients.filter(c => (self || !c.is_self) && (invited || c.status !== 'invited')); },
  async save(fn) { try { await fn(store); } catch { app.error = 'Your change was not saved. Try again.'; } await reload(); },
  async setPreview(p) { app.preview = p; app.db = null; await reload(); },
  go(path) { location.hash = `#/${path}`; },
  render,
};
let cache = new Map();
function memo(key, make) { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); }

let lastPath = '';
async function reload() {
  if (!app.db) render();
  try { app.db = await store.load(app.preview); app.error = null; } catch (e) { app.error = e.message; }
  cache = new Map();
  render();
}

function syncBanner() {
  const run = app.db.syncRuns[0];
  if (!run) return null;
  const hours = (Date.now() - new Date(run.finished_at)) / 36e5;
  if (hours <= 26) return null;
  const red = hours > 50;
  return h('div', { class: `banner ${red ? 'red' : 'amber'}`, role: 'status' }, icon('warn'), h('div', null, h('strong', null, `Data is ${Math.round(hours)} hours old. `), `The last good refresh finished ${fmtTime(run.finished_at)}. ${red ? 'Don’t rely on today’s flags until it runs again.' : 'Last night’s refresh may have been missed.'}`));
}

function body(route) {
  if (app.error && !app.db) return h('section', { class: 'card state' }, icon('warn'), h('h2', null, 'The dashboard couldn’t load'), h('p', { class: 'serif' }, `${app.error} Your data is safe. Check your connection and try again.`), btn('Try again', () => { app.preview = 'normal'; app.error = null; reload(); }, { kind: 'primary', ic: 'refresh' }));
  if (!app.db) return h('div', { class: 'stack', 'aria-busy': 'true' }, h('span', { class: 'sr', role: 'status' }, 'Loading'), [96, 260, 320].map(x => h('div', { class: 'skel', style: { height: `${x}px` } })), app.preview === 'loading' && btn('Leave the loading preview', () => app.setPreview('normal')));
  return [syncBanner(), app.error && h('div', { class: 'banner red', role: 'alert' }, icon('warn'), app.error), (VIEWS[route[0]] ?? overview)(app, route.slice(1))];
}

function render() {
  const route = (location.hash.replace(/^#\//, '') || 'overview').split('/').map(decodeURIComponent);
  const path = route.slice(0, 2).join('/');
  const y = path === lastPath ? scrollY : 0;
  const tabX = document.querySelector('.tabs')?.scrollLeft ?? 0;
  const on = route[0] === 'client' ? 'overview' : route[0];
  let content;
  try { content = body(route); } catch (e) {
    console.error(e);
    content = h('section', { class: 'card state' }, h('h2', null, 'This screen hit a problem'), h('p', { class: 'serif' }, 'The rest of the dashboard still works.'), h('a', { class: 'btn', href: '#/overview' }, 'Back to Overview'));
  }
  document.getElementById('app').replaceChildren(h('div', { class: 'shell' },
    h('aside', { class: 'side' }, h('div', { class: 'brand' }, 'LKDN', h('small', null, 'Performance')),
      h('nav', { class: 'nav', 'aria-label': 'Main' }, NAV.map(([k, label, ic]) => h('a', { href: `#/${k}`, 'aria-current': k === on ? 'page' : null }, icon(ic), label)))),
    h('main', { id: 'main', tabindex: -1 }, h('p', { class: 'ribbon' }, 'Preview with fake clients. Nothing here is real, and changes stay in this browser.'), content)));
  const tabs = document.querySelector('.tabs');
  if (tabs) { tabs.scrollLeft = tabX; const cur = tabs.querySelector('[aria-current]'); if (cur && (cur.offsetLeft < tabs.scrollLeft || cur.offsetLeft + cur.offsetWidth > tabs.scrollLeft + tabs.clientWidth)) tabs.scrollLeft = cur.offsetLeft - 20; }
  document.querySelectorAll('.latest').forEach(e => { e.scrollLeft = e.scrollWidth; }); // newest days first in view on a phone
  scrollTo(0, y);
  lastPath = path;
}

addEventListener('hashchange', () => { document.querySelectorAll('dialog').forEach(d => d.close()); render(); });
startTips();
reload();
