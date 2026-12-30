// Sign-in, two-factor setup and two-factor code. Nothing typed here is stored by the dashboard.
import { btn, field, h } from '../ui.js';

const plain = e => {
  const m = String(e?.message ?? e);
  if (/invalid login credentials/i.test(m)) return 'That email and password don’t match.';
  if (/invalid totp|code|expired/i.test(m)) return 'That code didn’t work. Wait for the next one and try again.';
  if (/rate limit|too many/i.test(m) || e?.status === 429) return 'Too many tries. Wait a few minutes, then try again.';
  if (/fetch|network/i.test(m)) return 'Couldn’t reach the database. Check your connection.';
  return `Sign-in failed: ${m}`;
};

export function signInView(auth, store, next) {
  const alert = h('p', { class: 'small error', role: 'alert' });
  const submit = (label, run) => {
    const go = h('button', { class: 'btn primary', type: 'submit' }, label);
    return [go, async e => {
      e.preventDefault();
      go.disabled = true; alert.textContent = '';
      try { await run(); await next(); } catch (err) { alert.textContent = plain(err); go.disabled = false; }
    }];
  };
  const frame = (title, ...kids) => h('main', { id: 'main', class: 'signin' }, h('section', { class: 'card stack' }, h('div', { class: 'brand' }, 'LKDN', h('small', null, 'Performance')), h('h1', null, title), ...kids));

  if (auth.step === 'password') {
    const email = h('input', { type: 'email', autocomplete: 'username', required: true }), pass = h('input', { type: 'password', autocomplete: 'current-password', required: true });
    const [go, run] = submit('Continue', () => store.signIn(email.value.trim(), pass.value));
    return frame('Sign in', h('form', { class: 'stack', onsubmit: run }, field('Email', email), field('Password', pass), alert, go));
  }
  const code = h('input', { inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9 ]{6,7}', maxlength: 7, required: true });
  const [go, run] = submit(auth.step === 'enrol' ? 'Finish setup' : 'Sign in', () => store.verify(auth.factor, code.value.replace(/\s/g, '')));
  const form = h('form', { class: 'stack', onsubmit: run }, field('6-digit code', code), alert, h('div', { class: 'row' }, go, btn('Start again', async () => { await store.signOut(); next(); })));
  if (auth.step === 'code') return frame('Enter your code', h('p', { class: 'serif' }, 'Open your authenticator app and type the code for LKDN Performance.'), form);
  return frame('Set up two-factor', h('p', { class: 'serif' }, 'Scan this with an authenticator app, such as Apple Passwords or Google Authenticator. You only do this once.'),
    h('img', { class: 'qr', src: auth.qr, alt: 'QR code for your authenticator app', width: 200, height: 200 }),
    h('details', { class: 'data' }, h('summary', null, 'Can’t scan it? Type this key instead'), h('code', { class: 'secret' }, auth.secret)), form);
}
