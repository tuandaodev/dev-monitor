/* @ds-bundle: {"format":4,"namespace":"DevMonitor","components":[{"name":"Button"},{"name":"TextField"},{"name":"SecretField"},{"name":"StatusBadge"},{"name":"UptimeBar"},{"name":"ChannelTag"},{"name":"MonitorTable"},{"name":"CodeBlock"},{"name":"Section"}]} */
(function () {
  var R = window.React, h = R.createElement;
  function cx() { return Array.prototype.filter.call(arguments, Boolean).join(' '); }
  function omit(o, keys) { var r = {}; for (var k in o) if (keys.indexOf(k) < 0) r[k] = o[k]; return r; }

  var LABEL = { up: 'Up', down: 'Down', degraded: 'Degraded', paused: 'Paused', pending: 'Pending' };
  var MONO = { telegram: 'TG', slack: 'SL', discord: 'DC', webhook: 'WH' };

  function Button(p) {
    var rest = omit(p, ['variant', 'size', 'className']);
    return h('button', Object.assign({ type: 'button' }, rest, {
      className: cx('dm-btn', 'dm-btn-' + (p.variant || 'secondary'), p.size === 'sm' && 'dm-btn-sm', p.className)
    }));
  }

  function TextField(p) {
    var auto = R.useId(), id = p.id || auto, note = p.error || p.hint;
    var rest = omit(p, ['label', 'hint', 'error', 'mono', 'id', 'className']);
    return h('div', { className: cx('dm-field', p.className) },
      h('label', { className: 'dm-label', htmlFor: id }, p.label),
      h('input', Object.assign({}, rest, {
        id: id, className: cx('dm-input', p.mono && 'dm-mono'),
        'aria-invalid': p.error ? true : undefined,
        'aria-describedby': note ? id + '-note' : undefined
      })),
      note && h('p', { id: id + '-note', className: cx('dm-note', p.error && 'dm-note-error') }, p.error || p.hint));
  }

  function mask(v) { return !v ? '' : v.length <= 8 ? '••••••••' : v.slice(0, 4) + '••••••••' + v.slice(-4); }

  function copy(text, set) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { set(true); setTimeout(function () { set(false); }, 1500); }, function () {});
  }

  // value given: masked + reveal/copy. saved (no value): write-only, the browser never holds the secret.
  function SecretField(p) {
    var s = R.useState(!!p.revealed), shown = s[0], setShown = s[1];
    var c = R.useState(false), copied = c[0], setCopied = c[1];
    var body = p.value != null
      ? [h('code', { key: 'v', className: 'dm-secret-value dm-mono' }, shown ? p.value : mask(p.value)),
         h(Button, { key: 'r', size: 'sm', variant: 'ghost', onClick: function () { setShown(!shown); }, 'aria-pressed': shown }, shown ? 'Hide' : 'Show'),
         h(Button, { key: 'c', size: 'sm', onClick: function () { copy(p.value, setCopied); } }, copied ? 'Copied' : 'Copy')]
      : [h('span', { key: 'v', className: 'dm-secret-value' }, 'Saved', p.hint ? h('code', { className: 'dm-mono' }, ' · ••••' + p.hint) : null),
         p.onReplace && h(Button, { key: 'r', size: 'sm', onClick: p.onReplace }, 'Replace')];
    return h('div', { className: 'dm-field' },
      p.label && h('span', { className: 'dm-label' }, p.label),
      h('div', { className: 'dm-secret' }, body),
      p.note && h('p', { className: 'dm-note' }, p.note));
  }

  function StatusBadge(p) {
    var s = p.status || 'pending';
    return h('span', { className: 'dm-status dm-status-' + s },
      h('span', { className: 'dm-glyph', 'aria-hidden': true }), p.children || LABEL[s]);
  }

  function UptimeBar(p) {
    var checks = p.checks || [], ok = checks.filter(function (c) { return c === 'up'; }).length;
    var summary = ok + '/' + checks.length + ' checks passed';
    return h('div', { className: 'dm-uptime', role: 'img', 'aria-label': summary, title: summary },
      checks.map(function (c, i) { return h('span', { key: i, className: 'dm-tick dm-tick-' + c }); }));
  }

  function ChannelTag(p) {
    return h('span', { className: 'dm-chan' },
      h('span', { className: 'dm-chan-mono', 'aria-hidden': true }, MONO[p.type] || 'WH'),
      h('span', null, p.name));
  }

  function MonitorTable(p) {
    var th = function (t) { return h('th', { scope: 'col' }, t); };
    return h('table', { className: 'dm-table' },
      h('thead', null, h('tr', null, th('Name'), th('URL'), th('Expect'), th('Interval'), th('Channels'), th('History'), th('Status'))),
      h('tbody', null, (p.monitors || []).map(function (m, i) {
        return h('tr', { key: m.id || i, onClick: p.onSelect ? function () { p.onSelect(m); } : undefined, tabIndex: p.onSelect ? 0 : undefined, 'aria-selected': p.selectedId != null ? p.selectedId === m.id : undefined, style: p.onSelect ? { cursor: 'pointer' } : undefined, onKeyDown: p.onSelect ? function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); p.onSelect(m); } } : undefined },
          h('td', { className: 'dm-strong' }, m.name),
          h('td', { className: 'dm-mono dm-url' }, h('span', { className: 'dm-method' }, m.method || 'GET'), m.url),
          h('td', { className: 'dm-mono' }, m.expect || '200', m.keyword ? h('span', { className: 'dm-muted' }, ' · "' + m.keyword + '"') : null),
          h('td', null, (m.interval || 5) + ' min'),
          h('td', null, (m.channels || []).map(function (c, j) { return h(ChannelTag, Object.assign({ key: j }, c)); })),
          h('td', null, h(UptimeBar, { checks: m.checks })),
          h('td', null, h(StatusBadge, { status: m.status })));
      })));
  }

  function CodeBlock(p) {
    var c = R.useState(false), copied = c[0], setCopied = c[1];
    return h('div', { className: 'dm-code' },
      h('pre', { className: 'dm-mono' }, p.children),
      h(Button, { size: 'sm', variant: 'ghost', className: 'dm-code-copy', onClick: function () { copy(String(p.children), setCopied); } }, copied ? 'Copied' : 'Copy'));
  }

  function Section(p) {
    return h('section', { className: 'dm-section' },
      h('header', { className: 'dm-section-head' },
        h('div', null, h('h2', null, p.title), p.description && h('p', { className: 'dm-note' }, p.description)),
        p.actions && h('div', { className: 'dm-row' }, p.actions)),
      p.children);
  }

  window.DevMonitor = Object.assign(window.DevMonitor || {}, {
    Button: Button, TextField: TextField, SecretField: SecretField, StatusBadge: StatusBadge, UptimeBar: UptimeBar,
    ChannelTag: ChannelTag, MonitorTable: MonitorTable, CodeBlock: CodeBlock, Section: Section
  });
})();
