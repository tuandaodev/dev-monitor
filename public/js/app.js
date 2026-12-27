// The admin page: plain ES modules, no build step. React and the components (ds/bundle.js) are globals.
import { Auth } from './auth.js';
import { History } from './history.js';
import { tempId, isTemp, request, api, toDraft, byId, byName, toggle, num, ago } from './lib.js';

var R = React, h = R.createElement, D = window.DevMonitor;

function ThemeButton() {
  var s = R.useState(document.documentElement.dataset.theme), theme = s[0], setTheme = s[1];
  var other = theme === 'dark' ? 'light' : 'dark';
  return h(D.Button, { size: 'sm', variant: 'ghost', onClick: function () {
    document.documentElement.dataset.theme = other;
    try { localStorage.setItem('theme', other); } catch (e) {} // storage blocked: applies to this visit only
    setTheme(other);
  } }, other === 'dark' ? 'Dark mode' : 'Light mode');
}

function Checks(p) {
  // p.channels: [{id, name}], p.value: ids
  return h('fieldset', { className: 'checks' },
    h('legend', { className: 'dm-label' }, p.legend),
    p.channels.length ? p.channels.map(function (c) {
      return h('label', { key: c.id, className: 'check' },
        h('input', { type: 'checkbox', checked: p.value.indexOf(c.id) >= 0, onChange: function (e) { p.onChange(toggle(p.value, c.id, e.target.checked)); } }), c.name);
    }) : h('span', { className: 'dm-note' }, 'No channels yet. Add one in the Channels tab.'),
    p.children);
}

function App(p) {
  var s2 = R.useState(null), server = s2[0], setServer = s2[1];
  var s3 = R.useState(null), draft = s3[0], setDraft = s3[1];
  var s4 = R.useState('monitors'), tab = s4[0], setTab = s4[1];
  var s5 = R.useState(null), sel = s5[0], setSel = s5[1];
  var s6 = R.useState({}), replacing = s6[0], setReplacing = s6[1];
  var s7 = R.useState(null), newKey = s7[0], setNewKey = s7[1];
  var s8 = R.useState(null), creating = s8[0], setCreating = s8[1];
  var s9 = R.useState(null), msg = s9[0], setMsg = s9[1];
  var s10 = R.useState(false), busy = s10[0], setBusy = s10[1];
  var s11 = R.useState(0), histRev = s11[0], setHistRev = s11[1];
  var s12 = R.useState(false), editing = s12[0], setEditing = s12[1];
  function refreshHistory() { setHistRev(function (n) { return n + 1; }); }

  function apply(s) { setServer(s); setDraft(toDraft(s)); setReplacing({}); return s; }
  function fail(e) {
    if (e.status === 401) { p.onSignedOut(); return; }
    setMsg({ error: true, text: e.message });
  }
  function load() {
    api('state').then(apply).catch(fail);
  }
  R.useEffect(load, []);
  R.useEffect(function () { // refresh check results every 30 s while nothing is being edited
    var t = setInterval(function () {
      if (busy || !server || JSON.stringify(draft) !== JSON.stringify(toDraft(server))) return;
      api('state').then(function (s) { setServer(s); }).catch(function () {});
    }, 30000);
    return function () { clearInterval(t); };
  });

  if (!server || !draft) return h('p', { className: 'page dm-muted', 'aria-live': 'polite' }, msg ? msg.text : 'Loading…');

  var dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(server));

  function run(promise, okText) {
    setBusy(true); setMsg(null);
    return promise.then(function (r) { if (okText) setMsg({ text: okText }); return r; }, fail).finally(function () { setBusy(false); });
  }
  function save() { return api('config', { method: 'PUT', body: draft }).then(apply); }
  function saved() { return dirty ? save() : Promise.resolve(server); } // "(saves first)" actions

  function patch(kind, id, p) {
    setDraft(function (d) {
      var o = {}; o[kind] = d[kind].map(function (x) { return x.id === id ? Object.assign({}, x, p) : x; });
      return Object.assign({}, d, o);
    });
  }
  function chanName(id) { var c = byId(draft.channels, id); return c ? c.name : null; }
  function monStatus(m) {
    if (!m.enabled) return 'paused';
    var rt = byId(server.monitors, m.id);
    return rt ? rt.status : 'pending';
  }

  // ----- header -----
  var counts = {};
  draft.monitors.forEach(function (m) { var s = monStatus(m); counts[s] = (counts[s] || 0) + 1; });
  var header = h('header', { className: 'top' },
    h('div', { className: 'brand' },
      h('img', { className: 'logo', src: '/logo.svg', alt: '' }),
      h('div', null, h('h1', null, 'Dev Monitor'), h('p', null, 'Uptime checks and a notification proxy that keeps your bot tokens on the server.'))),
    h('div', { className: 'dm-row' },
      h('span', { className: 'dm-note' }, 'Signed in as ' + p.username),
      h(ThemeButton),
      h(D.Button, { size: 'sm', variant: 'ghost', onClick: function () {
        if (dirty && !confirm('Sign out and lose unsaved changes?')) return;
        request('/auth/logout', { method: 'POST' }).then(p.onSignedOut, fail);
      } }, 'Sign out'),
      ['up', 'down', 'degraded', 'paused', 'pending'].filter(function (k) { return counts[k]; }).map(function (k) {
      return h(D.StatusBadge, { key: k, status: k }, counts[k] + ' ' + k);
    })));

  var tabs = [['monitors', 'Monitors', draft.monitors.length], ['channels', 'Channels', draft.channels.length], ['keys', 'API keys', draft.keys.length]];
  var nav = h('nav', { className: 'tabs', 'aria-label': 'Sections' },
    h('div', { role: 'tablist' }, tabs.map(function (t) {
      return h('button', { key: t[0], type: 'button', role: 'tab', id: 'tab-' + t[0], 'aria-controls': 'panel', 'aria-selected': tab === t[0], className: 'dm-tab', onClick: function () { setTab(t[0]); } },
        t[1], h('span', { className: 'dm-tab-count' }, t[2]));
    })));

  // ----- Monitors -----
  function monitorsTab() {
    var m = byId(draft.monitors, sel);
    var rows = draft.monitors.map(function (x) {
      var rt = byId(server.monitors, x.id);
      return { id: x.id, name: x.name, method: x.method, url: x.url, expect: x.expect, keyword: x.keyword, interval: x.interval_min, status: monStatus(x),
        channels: x.channel_ids.map(function (id) { return { type: 'telegram', name: chanName(id) }; }).filter(function (c) { return c.name; }),
        checks: rt ? rt.history.split('').map(function (c) { return c === 'u' ? 'up' : 'down'; }) : [] };
    });
    function add() {
      var id = tempId();
      setDraft(Object.assign({}, draft, { monitors: draft.monitors.concat({ id: id, name: 'new-monitor', url: 'https://', method: 'GET', expect: '200', keyword: '',
        interval_min: 5, fail_threshold: 3, timeout_s: 10, enabled: true, channel_ids: draft.channels.slice(0, 1).map(function (c) { return c.id; }) }) }));
      setSel(id); setEditing(false);
    }
    function checkNow() {
      var name = m.name;
      run(saved().then(function (s) {
        var real = byName(s.monitors, name);
        setSel(real.id);
        return api('monitors/' + real.id + '/check', { method: 'POST' }).then(function (s2) { setServer(s2); refreshHistory(); return s2; });
      }), 'Checked ' + name + '.');
    }
    var rt = m && byId(server.monitors, m.id);
    function close() {
      var row = document.querySelector('tr[aria-selected="true"]');
      if (row) row.focus();
      setSel(null);
    }
    return h('section', { className: 'dm-section' },
      h('header', { className: 'dm-section-head', style: { flexWrap: 'wrap' } },
        h('div', null, h('h2', null, 'Monitors'), h('p', { className: 'dm-note' }, 'Checked every minute by a Cron Trigger, each on its own interval. Select a row to see its history or edit it.')),
        h('div', { className: 'dm-row' },
          h(D.Button, { onClick: add }, 'Add monitor'))),
      rows.length
        ? h('div', { className: 'scroll' }, h('div', { style: { minWidth: 900 } }, h(D.MonitorTable, { monitors: rows, selectedId: sel, onSelect: function (r) { if (r.id !== sel) setEditing(false); setSel(r.id); } })))
        : h('p', { className: 'empty' }, 'No monitors yet. Add one to start checking an endpoint.'),
      // key: another monitor starts scrolled to the top
      m && h('aside', { key: 'detail-' + m.id, className: 'detail', 'aria-label': 'Monitor details', onKeyDown: function (e) { if (e.key === 'Escape') close(); } },
        h('div', { className: 'between' },
          h('div', { className: 'dm-row' },
            h(D.Button, { onClick: checkNow, disabled: busy }, 'Check now (saves first)'),
            rt && h(D.Button, { onClick: function () { setEditing(!editing); } }, editing ? 'Hide edit form' : 'Edit monitor')),
          h(D.Button, { autoFocus: true, onClick: close }, 'Close')),
        rt && rt.last_error && h('p', { className: 'dm-note dm-note-error' }, 'Last check failed: ' + rt.last_error + ' · ' + ago(rt.last_checked_at)),
        // a monitor not saved yet has no history, so its form is always open
        (editing || !rt) && h('div', { className: 'card card-sunken' },
        h('div', { className: 'between' },
          h('h3', null, 'Edit monitor · ' + m.name),
          h(D.Button, { variant: 'danger', size: 'sm', onClick: function () {
            setDraft(Object.assign({}, draft, { monitors: draft.monitors.filter(function (x) { return x.id !== m.id; }) })); setSel(null);
          } }, 'Delete monitor')),
        h('div', { className: 'grid' },
          h(D.TextField, { label: 'Name', value: m.name, onChange: function (e) { patch('monitors', m.id, { name: e.target.value }); } }),
          h('div', { className: 'span2' }, h(D.TextField, { label: 'URL', mono: true, type: 'url', value: m.url, onChange: function (e) { patch('monitors', m.id, { url: e.target.value }); } })),
          h('div', { className: 'dm-field' },
            h('label', { className: 'dm-label', htmlFor: 'm-method' }, 'Method'),
            h('select', { id: 'm-method', className: 'dm-input', value: m.method, onChange: function (e) { patch('monitors', m.id, { method: e.target.value }); } },
              ['GET', 'HEAD', 'POST'].map(function (x) { return h('option', { key: x }, x); }))),
          h(D.TextField, { label: 'Expected status', mono: true, value: m.expect, hint: 'Comma-separate several: 200,204', onChange: function (e) { patch('monitors', m.id, { expect: e.target.value }); } }),
          h(D.TextField, { label: 'Keyword (optional)', value: m.keyword, placeholder: 'Text the body must contain', hint: m.method === 'HEAD' ? 'Ignored for HEAD: there is no body.' : undefined, onChange: function (e) { patch('monitors', m.id, { keyword: e.target.value }); } }),
          h(D.TextField, { label: 'Interval (minutes)', type: 'number', min: 1, max: 1440, value: m.interval_min, onChange: function (e) { patch('monitors', m.id, { interval_min: num(e) }); } }),
          h(D.TextField, { label: 'Alert after N failures', type: 'number', min: 1, max: 20, value: m.fail_threshold, hint: 'Avoids alerts on a single blip.', onChange: function (e) { patch('monitors', m.id, { fail_threshold: num(e) }); } }),
          h(D.TextField, { label: 'Timeout (seconds)', type: 'number', min: 1, max: 30, value: m.timeout_s, onChange: function (e) { patch('monitors', m.id, { timeout_s: num(e) }); } })),
        h(Checks, { legend: 'Alert channels', channels: draft.channels, value: m.channel_ids, onChange: function (v) { patch('monitors', m.id, { channel_ids: v }); } },
          h('label', { className: 'check', style: { marginLeft: 'auto' } },
            h('input', { type: 'checkbox', checked: m.enabled, onChange: function (e) { patch('monitors', m.id, { enabled: e.target.checked }); } }), 'Enabled'))),
      rt && h(History, { id: m.id, name: rt.name, rev: histRev, onRefresh: refreshHistory, onError: fail })));
  }

  // ----- Channels -----
  function channelsTab() {
    function add() {
      setDraft(Object.assign({}, draft, { channels: draft.channels.concat({ id: tempId(), name: 'telegram-' + (draft.channels.length + 1), chat_id: '', bot_token: '' }) }));
    }
    function remove(id) {
      var strip = function (x) { return Object.assign({}, x, { channel_ids: x.channel_ids.filter(function (c) { return c !== id; }) }); };
      setDraft({ channels: draft.channels.filter(function (c) { return c.id !== id; }), monitors: draft.monitors.map(strip), keys: draft.keys.map(strip) });
    }
    function test(c) {
      var name = c.name;
      setBusy(true); setMsg(null);
      saved().then(function (s) {
        return api('channels/' + byName(s.channels, name).id + '/test', { method: 'POST' })
          .then(function (r) { setServer(r.state); setMsg({ text: 'Test message sent to ' + name + '.' }); })
          .catch(function (e) { if (e.data && e.data.state) setServer(e.data.state); throw e; });
      }).catch(fail).finally(function () { setBusy(false); });
    }
    return h('section', { className: 'dm-section' },
      h('header', { className: 'dm-section-head', style: { flexWrap: 'wrap' } },
        h('div', null, h('h2', null, 'Channels'), h('p', { className: 'dm-note' }, 'Where alerts and /api/send messages are delivered. Bot tokens are write-only once saved.')),
        h(D.Button, { onClick: add }, 'Add Telegram channel')),
      draft.channels.length ? h('div', { className: 'cards' }, draft.channels.map(function (c) {
        var rt = byId(server.channels, c.id);
        var badge = !rt ? ['pending', 'Not saved'] : rt.last_error ? ['down', 'Last send failed'] : rt.last_sent_at ? ['up', 'Connected'] : ['pending', 'Not tested'];
        var editToken = !rt || replacing[c.id];
        return h('div', { key: c.id, className: 'card' },
          h('div', { className: 'between' }, h(D.ChannelTag, { type: 'telegram', name: c.name }), h(D.StatusBadge, { status: badge[0] }, badge[1])),
          h(D.TextField, { label: 'Name', value: c.name, hint: 'Callers use this name in "channel".', onChange: function (e) { patch('channels', c.id, { name: e.target.value }); } }),
          editToken
            ? h(D.TextField, { label: 'Bot token', type: 'password', mono: true, autoComplete: 'off', spellCheck: false, value: c.bot_token, placeholder: '123456789:AA…',
                hint: rt ? 'Replaces the saved token when you save.' : 'From @BotFather. After saving it is never shown again.',
                onChange: function (e) { patch('channels', c.id, { bot_token: e.target.value }); } })
            : h(D.SecretField, { label: 'Bot token', hint: rt.token_hint, onReplace: function () { var o = Object.assign({}, replacing); o[c.id] = true; setReplacing(o); } }),
          h(D.TextField, { label: 'Chat ID', mono: true, value: c.chat_id, placeholder: '-1001234567890', onChange: function (e) { patch('channels', c.id, { chat_id: e.target.value }); } }),
          rt && rt.last_error && h('p', { className: 'dm-note dm-note-error' }, rt.last_error),
          h('div', { className: 'dm-row' },
            h(D.Button, { size: 'sm', disabled: busy, onClick: function () { test(c); } }, 'Send test (saves first)'),
            h(D.Button, { size: 'sm', variant: 'danger', onClick: function () { remove(c.id); } }, 'Remove')));
      })) : h('p', { className: 'empty' }, 'No channels yet. Add a Telegram bot to receive alerts.'));
  }

  // ----- API keys -----
  function keysTab() {
    var savedChans = server.channels;
    var example = byId(draft.channels, (draft.keys[0] && draft.keys[0].channel_ids[0])) || draft.channels[0];
    var curl = 'curl -X POST ' + location.origin + '/api/send \\\n  -H "X-API-Key: <key>" -H "Content-Type: application/json" \\\n  -d \'{"channel":"' +
      (example ? example.name : 'ops-telegram') + '","title":"Deploy","text":"Build #42 succeeded"}\'';
    function create() {
      var c = creating;
      run(saved().then(function (s) {
        var chans = c.channel_ids.map(function (id) { return byId(s.channels, id); }).filter(Boolean).map(function (x) { return x.id; });
        return api('keys', { method: 'POST', body: { name: c.name, channel_ids: chans } });
      }).then(function (r) { if (!r) return; apply(r.state); setNewKey(r); setCreating(null); }));
    }
    function rotate(k) {
      if (!confirm('Rotate "' + k.name + '"? The current key stops working immediately.')) return;
      run(saved().then(function (s) { return api('keys/' + byName(s.keys, k.name).id + '/rotate', { method: 'POST' }); })
        .then(function (r) { if (!r) return; apply(r.state); setNewKey(r); }));
    }
    return h('section', { className: 'dm-section' },
      h('header', { className: 'dm-section-head', style: { flexWrap: 'wrap' } },
        h('div', null, h('h2', null, 'API keys'), h('p', { className: 'dm-note' }, 'Callers send X-API-Key to /api/send. A key’s name appears at the top of each message, and it can only reach its allowed channels.')),
        h(D.Button, { disabled: !!creating, onClick: function () { setCreating({ name: '', channel_ids: savedChans.slice(0, 1).map(function (c) { return c.id; }) }); } }, 'Create key')),
      newKey && h('div', { className: 'card card-new' },
        h(D.SecretField, { label: 'New key · ' + newKey.name, value: newKey.key, note: 'Shown once. Copy it now; only the first and last 4 characters are kept for display.' }),
        h('div', null, h(D.Button, { size: 'sm', onClick: function () { setNewKey(null); } }, 'I copied it'))),
      creating && h('form', { className: 'card card-sunken', onSubmit: function (e) { e.preventDefault(); create(); } },
        h('h3', null, 'Create key'),
        h('div', { className: 'grid' }, h(D.TextField, { label: 'Name', value: creating.name, placeholder: 'ci-deploy', required: true, hint: 'Shown at the top of every message this key sends.',
          onChange: function (e) { setCreating(Object.assign({}, creating, { name: e.target.value })); } })),
        h(Checks, { legend: 'Allowed channels', channels: savedChans, value: creating.channel_ids, onChange: function (v) { setCreating(Object.assign({}, creating, { channel_ids: v })); } }),
        h('div', { className: 'dm-row' }, h(D.Button, { type: 'submit', variant: 'primary', disabled: busy }, 'Create key (saves first)'), h(D.Button, { onClick: function () { setCreating(null); } }, 'Cancel'))),
      draft.keys.length ? h('div', { className: 'scroll' }, h('table', { className: 'dm-table', style: { minWidth: 760 } },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Name'), h('th', { scope: 'col' }, 'Key'), h('th', { scope: 'col' }, 'Allowed channels'), h('th', { scope: 'col' }, 'Last used'),
          h('th', { scope: 'col' }, h('span', { style: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' } }, 'Actions')))),
        h('tbody', null, draft.keys.map(function (k) {
          var rt = byId(server.keys, k.id);
          return h('tr', { key: k.id },
            h('td', { className: 'dm-strong' }, k.name),
            h('td', { className: 'dm-mono' }, rt.hint.replace('…', '••••••••')),
            h('td', null, h('div', { className: 'dm-row', style: { gap: '4px 16px' } }, draft.channels.filter(function (c) { return !isTemp(c.id); }).map(function (c) {
              return h('label', { key: c.id, className: 'check' }, h('input', { type: 'checkbox', checked: k.channel_ids.indexOf(c.id) >= 0,
                onChange: function (e) { patch('keys', k.id, { channel_ids: toggle(k.channel_ids, c.id, e.target.checked) }); } }), c.name);
            }))),
            h('td', { className: 'dm-muted' }, ago(rt.last_used_at)),
            h('td', null, h('div', { className: 'dm-row', style: { justifyContent: 'flex-end' } },
              h(D.Button, { size: 'sm', disabled: busy, onClick: function () { rotate(k); } }, 'Rotate'),
              h(D.Button, { size: 'sm', variant: 'danger', onClick: function () { setDraft(Object.assign({}, draft, { keys: draft.keys.filter(function (x) { return x.id !== k.id; }) })); } }, 'Delete'))));
        })))) : h('p', { className: 'empty' }, 'No API keys yet.'),
      h('div', { className: 'dm-field' }, h('span', { className: 'dm-label' }, 'Send a message'), h(D.CodeBlock, null, curl)));
  }

  var panel = tab === 'monitors' ? monitorsTab() : tab === 'channels' ? channelsTab() : keysTab();

  return h('div', { className: 'page' + (tab === 'monitors' && byId(draft.monitors, sel) ? ' with-detail' : '') }, header, nav,
    h('div', { id: 'panel', role: 'tabpanel', 'aria-labelledby': 'tab-' + tab }, panel),
    h('footer', { className: 'bar' },
      h('span', { className: 'msg dm-note' + (msg && msg.error ? ' dm-note-error' : ''), role: 'status', 'aria-live': 'polite' }, msg ? msg.text : busy ? 'Working…' : ''),
      dirty && h('span', { className: 'dm-note' }, 'Unsaved changes'),
      h(D.Button, { disabled: !dirty || busy, onClick: function () { setDraft(toDraft(server)); setReplacing({}); setMsg(null); } }, 'Discard'),
      h(D.Button, { variant: 'primary', disabled: !dirty || busy, onClick: function () { run(save(), 'Saved.'); } }, 'Save changes')));
}

function Root() {
  var a = R.useState(null), st = a[0], setSt = a[1];
  function check() { request('/auth/status').then(setSt, function (x) { setSt({ error: x.message }); }); }
  R.useEffect(check, []);
  if (!st) return h('p', { className: 'page dm-muted' }, 'Loading…');
  if (st.error) return h('p', { className: 'page dm-note-error', role: 'alert' }, st.error);
  if (!st.signedIn) return h(Auth, { needsSetup: st.needsSetup, onDone: check });
  return h(App, { username: st.username, onSignedOut: function () { setSt({ needsSetup: false, signedIn: false }); } });
}

ReactDOM.createRoot(document.getElementById('root')).render(h(Root));
