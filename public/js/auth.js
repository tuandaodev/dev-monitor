import { request } from './lib.js';

var R = React, h = R.createElement, D = window.DevMonitor;

// While no admin exists the page offers to create the one account; afterwards it only signs in.
export function Auth(p) {
  var f = R.useState({ username: '', password: '', confirm: '' }), form = f[0], setForm = f[1];
  var e = R.useState(null), err = e[0], setErr = e[1];
  var b = R.useState(false), busy = b[0], setBusy = b[1];
  var setup = p.needsSetup;
  function field(k) { return function (ev) { var o = Object.assign({}, form); o[k] = ev.target.value; setForm(o); }; }
  function submit(ev) {
    ev.preventDefault();
    if (setup && form.password !== form.confirm) { setErr('The two passwords do not match.'); return; }
    setBusy(true); setErr(null);
    request(setup ? '/auth/setup' : '/auth/login', { method: 'POST', body: { username: form.username, password: form.password } })
      .then(p.onDone, function (x) { setErr(x.message); if (x.status === 409) p.onDone(); }).finally(function () { setBusy(false); });
  }
  return h('form', { className: 'login', onSubmit: submit },
    h('div', null,
      h('img', { className: 'logo', src: '/logo.svg', alt: '', style: { marginBottom: 12 } }),
      h('h1', { style: { margin: 0, fontSize: 24, lineHeight: '32px' } }, setup ? 'Create the admin account' : 'Sign in to Dev Monitor'),
      setup && h('p', { className: 'dm-note', style: { marginTop: 4 } }, 'This only happens once. Afterwards this page asks for the username and password you set here.')),
    h(D.TextField, { label: 'Username', autoComplete: 'username', required: true, value: form.username, onChange: field('username') }),
    h(D.TextField, { label: 'Password', type: 'password', autoComplete: setup ? 'new-password' : 'current-password', required: true, minLength: setup ? 10 : undefined,
      value: form.password, onChange: field('password'), hint: setup ? 'At least 10 characters.' : undefined }),
    setup && h(D.TextField, { label: 'Confirm password', type: 'password', autoComplete: 'new-password', required: true, value: form.confirm, onChange: field('confirm') }),
    err && h('p', { className: 'dm-note dm-note-error', role: 'alert' }, err),
    h(D.Button, { type: 'submit', variant: 'primary', disabled: busy }, busy ? 'Please wait…' : setup ? 'Create account and sign in' : 'Sign in'));
}
