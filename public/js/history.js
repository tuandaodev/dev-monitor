import { api } from './lib.js';

var R = React, h = R.createElement, D = window.DevMonitor;

// Every check of one monitor from the last 7 days: pass rate per hour, then the failures. Times are the browser's.
export function History(p) {
  var s = R.useState(null), checks = s[0], setChecks = s[1];
  var e = R.useState(null), err = e[0], setErr = e[1];
  R.useEffect(function () {
    var stale = false;
    api('monitors/' + p.id + '/history').then(function (r) { if (!stale) { setChecks(r.checks); setErr(null); } },
      function (x) { if (!stale) { setErr(x.message); if (x.status === 401) p.onError(x); } });
    return function () { stale = true; };
  }, [p.id, p.rev]);

  var days = [], fails = [], prev = null;
  (checks || []).forEach(function (c) {
    var d = new Date(c.checked_at), name = d.toLocaleDateString(), day = days[0];
    if (!day || day.name !== name) days.unshift(day = { name: name, ok: 0, total: 0, hours: Array.from({ length: 24 }, function () { return { ok: 0, total: 0 }; }) });
    [day, day.hours[d.getHours()]].forEach(function (x) { x.total++; if (!c.error) x.ok++; });
    // consecutive failures with the same reason share one row
    if (c.error && prev === c.error) { fails[0].to = c.checked_at; fails[0].count++; }
    else if (c.error) fails.unshift({ from: c.checked_at, to: c.checked_at, count: 1, error: c.error });
    prev = c.error;
  });
  function th(t) { return h('th', { key: t, scope: 'col' }, t); }
  function time(t) { return new Date(t).toLocaleString(); }

  return h('section', { className: 'card' },
    h('div', { className: 'between' },
      h('div', null, h('h3', null, 'Last 7 days · ' + p.name), h('p', { className: 'dm-note' }, 'One bar per hour, 00 to 23: green all passed, amber some failed, red all failed, grey no checks.')),
      h(D.Button, { size: 'sm', onClick: p.onRefresh }, 'Refresh')),
    err && h('p', { className: 'dm-note dm-note-error', role: 'alert' }, err),
    !checks ? !err && h('p', { className: 'dm-note' }, 'Loading…')
      : !checks.length ? h('p', { className: 'empty' }, 'No checks recorded in the last 7 days.')
      : h(R.Fragment, null,
        h('div', { className: 'scroll' }, h('table', { className: 'dm-table', style: { minWidth: 440 } },
          h('thead', null, h('tr', null, ['Day', 'By hour', 'Passed'].map(th))),
          h('tbody', null, days.map(function (d) {
            // rounded down, so a day with a failure never reads 100%
            var passed = Math.floor(d.ok / d.total * 10000) / 100 + '% (' + d.ok + '/' + d.total + ')';
            return h('tr', { key: d.name }, h('td', null, d.name),
              h('td', { style: { width: '60%' } }, h('div', { className: 'dm-uptime hours', role: 'img', 'aria-label': passed + ' passed' }, d.hours.map(function (x, i) {
                var st = !x.total ? 'pending' : x.ok === x.total ? 'up' : x.ok ? 'degraded' : 'down';
                return h('span', { key: i, className: 'dm-tick dm-tick-' + st, title: i + ':00 · ' + (x.total ? x.ok + '/' + x.total + ' passed' : 'no checks') });
              }))),
              h('td', null, passed));
          })))),
        h('h3', null, 'Failures'),
        fails.length ? h('div', { className: 'scroll' }, h('table', { className: 'dm-table', style: { minWidth: 440 } },
          h('thead', null, h('tr', null, ['First failure', 'Last failure', 'Failed checks', 'Reason'].map(th))),
          h('tbody', null, fails.slice(0, 100).map(function (f) {
            return h('tr', { key: f.from }, h('td', null, time(f.from)), h('td', null, time(f.to)), h('td', null, f.count), h('td', null, f.error));
          })))) : h('p', { className: 'dm-note' }, 'None.'),
        fails.length > 100 && h('p', { className: 'dm-note' }, 'Showing the latest 100 of ' + fails.length + '.')));
}
