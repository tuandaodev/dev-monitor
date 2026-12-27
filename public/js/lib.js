// Helpers shared by the page's modules.
var seq = 0;
export function tempId() { return 'new-' + (++seq); }
export function isTemp(id) { return String(id).indexOf('new-') === 0; }

// Session is an HttpOnly cookie, so the page never holds a credential.
export function request(url, opts) {
  opts = opts || {};
  var headers = {};
  if (opts.body) headers['content-type'] = 'application/json';
  return fetch(url, { method: opts.method || 'GET', headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined })
    .then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) { var e = new Error(data.error || 'Request failed (' + r.status + ')'); e.status = r.status; e.data = data; throw e; }
        return data;
      });
    });
}
export function api(path, opts) { return request('/admin/api/' + path, opts); }

// The editable part of the server state. bot_token is '' unless the user typed a new one.
export function toDraft(s) {
  return {
    channels: s.channels.map(function (c) { return { id: c.id, name: c.name, chat_id: c.chat_id, bot_token: '' }; }),
    monitors: s.monitors.map(function (m) {
      return { id: m.id, name: m.name, url: m.url, method: m.method, expect: m.expect, keyword: m.keyword || '', interval_min: m.interval_min,
        fail_threshold: m.fail_threshold, timeout_s: m.timeout_s, enabled: m.enabled, channel_ids: m.channel_ids };
    }),
    keys: s.keys.map(function (k) { return { id: k.id, name: k.name, channel_ids: k.channel_ids }; })
  };
}
export function byId(list, id) { return list.find(function (x) { return x.id === id; }); }
export function byName(list, name) { return list.find(function (x) { return x.name === name; }); }
export function toggle(list, id, on) { return on ? list.concat(id) : list.filter(function (x) { return x !== id; }); }
export function num(e) { return e.target.value === '' ? '' : Number(e.target.value); }
export function ago(t) {
  if (!t) return 'Never';
  var s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return new Date(t).toLocaleDateString();
}
