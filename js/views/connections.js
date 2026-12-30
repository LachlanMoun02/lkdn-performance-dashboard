import { diffDays, fmt } from '../lib/dates.js';
import { SOURCE, btn, card, chip, empty, field, h, modal, table, copy } from '../ui.js';
import { GARMIN } from './shared.js';

const APPS = ['cronometer', 'garmin', 'apple_health', 'oura'];
const HELP = 'https://help.supersetapp.com/en/articles/';
// Steps follow Superset's help pages. Garmin has no public guide, so none is made up here.
const STEPS = {
  cronometer: { link: '13382997-how-to-connect-cronometer-to-superset-and-share-macros-with-your-coach', coach: 'Turn on Nutrition for this client in Superset first.', steps: ['Open the Superset app and go to the Nutrition tab.', 'Tap Connect, then Authorize.', 'Open the email from Cronometer and confirm.'] },
  apple_health: { link: '16266389-how-to-enable-apple-health-integration', coach: 'Data arrives only when they open the Superset app. Bodyweight isn’t included.', steps: ['Open the Superset app and go to Account, then Settings.', 'Tap Integrations, then Apple Health.', 'Confirm, and allow the data you’re happy to share.', 'Open the app every day or two so it stays up to date.'] },
  oura: { link: '15023130-how-to-connect-oura-to-superset', coach: 'Updates about 4 times a day and brings in the last 30 days.', steps: ['Open the Superset app and go to the Data tab.', 'Tap Connect next to Oura and log in to Oura.', 'Tap Submit Connection, then Open in Superset.'] },
};

function setup(name, key) {
  const x = STEPS[key];
  if (!x) return modal('Connect Garmin', h('p', { class: 'serif' }, 'Superset has no public help page for Garmin, so there are no confirmed steps to send. Ask Superset support for the current ones.'));
  const text = h('textarea', { class: 'serif', rows: 10, value: `Hi ${name.split(' ')[0]}, could you connect ${SOURCE[key]} to Superset for me? It takes about 2 minutes:\n\n${x.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\nYou never need to send me a password. Let me know if you get stuck.` });
  modal(`Connect ${SOURCE[key]}`, h('p', { class: 'muted' }, x.coach), field('Edit, then copy. Nothing is sent from here.', text), h('div', { class: 'row' }, btn('Copy message', () => copy(text.value), { kind: 'primary' }), h('a', { class: 'btn', href: HELP + x.link, target: '_blank', rel: 'noopener noreferrer' }, 'Superset help page')));
}

export function connections(app) {
  const list = app.clients({ self: true });
  const today = app.db.today, stale = app.db.settings.stale_source_days;
  const cell = (c, key) => {
    const k = app.ctx(c.id).connections.find(x => x.source === key);
    const old = k?.status === 'connected' && k.last_data_on && diffDays(k.last_data_on, today) >= stale;
    const state = !k ? chip('No data seen') : k.status === 'not_connected' ? chip('Not connected') : !k.last_data_on || k.status === 'not_shared' ? chip('Not shared') : k.status === 'workouts_only' ? chip('Workouts only', 'green', 'check') : old ? chip('Stopped', 'amber', 'clock') : chip('Connected', 'green', 'check');
    return h('div', { class: 'stack-s' }, h('div', null, state), k?.last_data_on && h('span', { class: 'small muted' }, `Last data ${fmt(k.last_data_on)}`), (!k?.last_data_on || old) && c.status === 'active' && h('div', null, btn('Setup message', () => setup(c.name, key), { 'aria-label': `Setup message for ${c.name}, ${SOURCE[key]}` })));
  };
  const own = c => (c.status === 'manual' ? chip('Manual') : c.status === 'invited' ? chip('Invited', 'amber', 'clock') : chip('Connected', 'green', 'check'));
  return h('div', { class: 'stack' },
    h('header', { class: 'stack-s' }, h('h1', null, 'Connections'), h('p', { class: 'serif' }, 'Everything arrives through Superset. Clients connect their own apps, so you never need their passwords.')),
    card('Clients and apps', `Stopped means no new data for ${stale} days.\nNo data seen: Superset doesn’t say whether the app isn’t connected or just isn’t shared with you.`,
      list.length ? table(['Client', 'Superset', ...APPS.map(a => SOURCE[a])], list.map(c => [h('a', { href: `#/client/${c.id}` }, c.name), own(c), ...APPS.map(a => (c.status === 'active' ? cell(c, a) : h('span', { class: 'muted' }, '–')))])) : empty('No clients yet.')),
    h('p', { class: 'small muted' }, GARMIN));
}
