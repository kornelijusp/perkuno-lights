// Builds dist/demo.html: the real UI plus an in-page WLED 16.0.1 imitation (tools/wled-core.mjs) that answers
// fetch() and WebSocket. For trying the UI without a device (preview pane, phone, sharing). Never upload it to a device.
import { readFileSync, writeFileSync } from 'node:fs';

const html = readFileSync('dist/index.html', 'utf8');
const core = readFileSync('tools/wled-core.mjs', 'utf8').replace(/^export function/m, 'function');
const data = readFileSync('tools/wled-16.0.1.json', 'utf8');

const shim = `<script>
(function () {
${core}
var data = ${data};
var devices = {
  '': createWled({ data: data, name: 'Stiklo blokelis', leds: 60, peers: [{ ip: 'egle.demo', name: 'Eglutė' }], ip: 'demo' }),
  'http://egle.demo': createWled({ data: data, name: 'Eglutė', leds: 120, audio: false, peers: [], ip: 'egle.demo' })
};
setInterval(function () { for (var k in devices) devices[k].tick(); }, 1000);
function pick(url) {
  var m = /^(https?:\\/\\/[^/]+)?(\\/[^?#]*)/.exec(String(url));
  var base = m && m[1] ? m[1] : '';
  return { dev: devices[base], path: m ? m[2] : '/' };
}
function reply(body, status) {
  return Promise.resolve(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: status || 200, headers: { 'Content-Type': 'application/json' } }));
}
var realFetch = window.fetch.bind(window);
window.fetch = function (input, init) {
  var url = typeof input === 'string' ? input : input.url;
  var r = pick(url);
  if (!r.dev) return /^https?:/.test(url) && url.indexOf(location.host) < 0 ? Promise.reject(new TypeError('offline')) : realFetch(input, init);
  var d = r.dev, p = r.path;
  if (init && init.method === 'POST' && (p === '/json/state' || p === '/json')) { d.apply(JSON.parse(init.body)); return reply({ success: true }); }
  if (init && init.method === 'POST' && p === '/json/cfg') { d.applyCfg(JSON.parse(init.body)); return reply({ success: true }); }
  if (init && init.method === 'POST' && p === '/upload') { var f = init.body.get('data'); return f.text().then(function (t) { d.store['/' + f.name.replace(/^\\//, '')] = t; return new Response('File Uploaded!'); }); }
  if (d.store[p] !== undefined) return reply(d.store[p]);
  if (init && init.method === 'HEAD') return reply('', p === '/wled.htm' ? 404 : 200);
  if (p === '/json') return reply({ state: d.snapshot(), info: d.info(), effects: data.effects, palettes: data.palettes });
  if (p === '/json/state') return reply(d.snapshot());
  if (p === '/json/info') return reply(d.info());
  if (p === '/json/fxdata') return reply(data.fxdata);
  if (p === '/json/nodes') return reply({ nodes: d.nodes() });
  if (p === '/presets.json') return reply(d.presets());
  return reply('Not found', 404);
};
function DemoSocket(url) {
  var self = this, m = /^wss?:\\/\\/([^/]+)/.exec(url), host = m ? m[1] : '';
  this.dev = host === location.host || !devices['http://' + host] ? devices[''] : devices['http://' + host];
  this.readyState = 0;
  this.onopen = this.onclose = this.onerror = this.onmessage = null;
  var push = function () { if (self.readyState === 1 && self.onmessage) self.onmessage({ data: JSON.stringify({ state: self.dev.snapshot(), info: self.dev.info() }) }); };
  this.off = this.dev.onChange(function () { setTimeout(push, 20); });
  setTimeout(function () { self.readyState = 1; if (self.onopen) self.onopen({}); push(); }, 30);
}
DemoSocket.prototype.send = function (s) { this.dev.apply(JSON.parse(s)); };
DemoSocket.prototype.close = function () { this.readyState = 3; this.off(); if (this.onclose) this.onclose({}); };
window.WebSocket = DemoSocket;
})();
</script>`;

const out = html.replace('<head>', '<head>\n' + shim).replace('<title>Dekoracija</title>', '<title>Dekoracija (demo)</title>');
if (out === html) throw new Error('demo shim not injected');
writeFileSync('dist/demo.html', out);
console.log(`dist/demo.html ${out.length} B`);
