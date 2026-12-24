#!/usr/bin/env node
// WLED 16.0.1 imitation for UI development and browser tests (HTTP JSON API + /ws WebSocket + /upload + /edit).
// Behaviour lives in tools/wled-core.mjs (shared with the in-browser demo); lists come from tools/wled-16.0.1.json.
//   node tools/mock-wled.mjs --port 8901 --name "Stiklo blokelis" --serve dist/index.htm.gz --peer 127.0.0.1:8902 --fullui
// Test hooks (not in real WLED): GET /__mock/state, GET /__mock/log, POST /__mock/reset
//   POST /__mock/fault {"path":"/presets.json","mode":"fail|cut|hang","n":1}  the next n GETs of that path go wrong
//   POST /__mock/ws {"dead":true}   open sockets stay open but nothing gets through (the phone changed network)
//   POST /__mock/ws {"busy":n}      the next n socket commands are dropped with {"error":3}, like a busy WLED (ws.cpp ERR_NOBUF)
//   POST /__mock/lan {"down":true,"hang":true}  left the Wi-Fi: requests get no answer at all (mobile network) instead of an error
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { WebSocketServer, WebSocket } from 'ws';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createWled } from './wled-core.mjs';

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const flag = (k) => process.argv.includes(`--${k}`);
const PORT = Number(arg('port', 8901));
const NAME = arg('name', 'Stiklo blokelis');
const SERVE = arg('serve', '');
const PEERS = (arg('peer', '') || '').split(',').filter(Boolean);
const data = JSON.parse(readFileSync(new URL('./wled-16.0.1.json', import.meta.url), 'utf8'));
const dev = createWled({ data, name: NAME, leds: Number(arg('leds', 60)), audio: !flag('no-audio'), peers: PEERS, ip: `127.0.0.1:${PORT}`, mac: arg('mac', 'a0b1c2d3e4f5') });
const log = [];
// Perkuno firmware imitation: --perkuno <version> adds info.perkuno/release and accepts POST /update.
// A fake firmware image carries the marker "perkuno-fw:<ver>;" so the mock knows which version it "boots".
const PERKUNO0 = arg('perkuno', '');
let perkunoVer = PERKUNO0;
let rebootUntil = 0;
let rebootMs = 1500; // POST /__mock/ota {"rebootMs":n}: a real controller is away for 10–25 s
const ota = new Map(); // test files served under /__ota/ (manifest + firmware), set through POST /__mock/ota
// Remote control imitation (firmware perkuno_remote.cpp): --relay ws://127.0.0.1:8910/dev --relay-link http://127.0.0.1:8910/
const MODEL = arg('model', ''); // e.g. AUR-Q4: info.perkuno.model, LED settings form refused
const RELAY = arg('relay', '');
const RELAY_LINK = arg('relay-link', '');
const remote = { on: false, conn: false, phones: 0, code: '', until: 0, key: randomBytes(32).toString('base64url'), ws: null, timer: null, ota: null };
// "Only my account" imitation (firmware perkuno_lock.cpp): gate with nonce/login sessions, keys from the relay.
const LOCK_IP = arg('lan-ip', '192.168.1.' + (PORT % 200 + 20)); // what the hello reports (the relay accepts private ranges only)
const lock = { key: null, sessions: new Map(), nonces: new Map(), peers: [], gk: null };
const lockNew = () => (lock.key = randomBytes(24).toString('base64url'));
const lockDrop = () => { lock.sessions.clear(); lock.nonces.clear(); for (const c of wss.clients) c.close(1008); };
const clientIp = (req) => String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
function lockAuthorized(req, url) {
  const s = lock.sessions.get(url.searchParams.get('ps') || '');
  if (!s || s.ip !== clientIp(req) || Date.now() - s.last > 30 * 60_000) return false;
  s.last = Date.now();
  return true;
}
const lockInfo = () => ({ on: !!lock.key, peers: lock.peers.length, sync: !!(lock.key && lock.peers.length && lock.gk) });
const remoteInfo = (away) => ({ on: remote.on, conn: remote.conn, phones: remote.phones, ...(away ? {} : { link: RELAY_LINK, ...(remote.code && Date.now() < remote.until ? { code: remote.code, ttl: Math.round((remote.until - Date.now()) / 1000) } : {}) }) });

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Headers': '*' };
const json = (res, obj, code = 200) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS });
  res.end(JSON.stringify(obj));
};
const page = (res, html, code = 200) => {
  res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', ...CORS });
  res.end(html);
};

// In-memory LittleFS: WLED serves /index.htm(.gz) from here instead of its built-in UI (wled_server.cpp handleStaticContent).
const BUILTIN_UI = gzipSync(Buffer.from('<!doctype html><title>WLED</title><h1>WLED built-in UI (mock)</h1>'));
const files = new Map();
if (SERVE && existsSync(SERVE)) files.set(SERVE.endsWith('.gz') ? '/index.htm.gz' : '/index.htm', readFileSync(SERVE));
if (flag('fullui')) files.set('/wled.htm.gz', BUILTIN_UI);
const fsUsedKb = () => 12 + Math.ceil([...files.values()].reduce((a, b) => a + b.length, 0) / 1024);
let stored = 0;
const info = (away = false) => dev.info({ ...(perkunoVer ? { release: 'PERKUNO_SLWF03', repo: 'kornelijusp/perkuno-lights', perkuno: { ui: perkunoVer, fw: perkunoVer, full: '/?wled', remember: true, saves: 0, stored, ...(MODEL ? { model: { code: MODEL, name: 'Aurora Quad', ok: true } } : {}), ...(RELAY ? { remote: remoteInfo(away), lock: lockInfo() } : {}) } } : {}), ws: wss.clients.size, fs: { u: fsUsedKb(), t: 983, pmt: 0 }, uptime: Math.round(process.uptime()) });

function sendFile(res, path) {
  const gzPath = files.has(path) ? null : path + '.gz';
  const buf = files.get(path) ?? files.get(gzPath);
  if (!buf) return false;
  const encoded = !!gzPath; // asked for x, stored x.gz -> send with Content-Encoding like AsyncWebServer
  res.writeHead(200, { 'Content-Type': path.includes('.htm') ? 'text/html' : 'application/octet-stream', ...(encoded ? { 'Content-Encoding': 'gzip' } : {}), ...CORS });
  res.end(buf);
  return true;
}

function parseMultipart(buf, ctype) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/.exec(ctype || '');
  if (!m) return null;
  const boundary = Buffer.from('--' + (m[1] || m[2]));
  const start = buf.indexOf(boundary);
  const headEnd = buf.indexOf('\r\n\r\n', start);
  const head = buf.subarray(start, headEnd).toString();
  const fn = /filename="([^"]*)"/.exec(head);
  const end = buf.indexOf(boundary, headEnd);
  if (!fn || headEnd < 0 || end < 0) return null;
  return { filename: fn[1], data: buf.subarray(headEnd + 4, end - 2) };
}

const broadcast = () => {
  const msg = JSON.stringify({ state: dev.snapshot(), info: info() });
  for (const c of wss.clients) if (c.readyState === 1 && !c.dead) c.send(msg);
  relaySend({ t: 'state', b: { state: dev.snapshot(), info: info(true) } });
};

function relaySend(o) {
  if (remote.ws?.readyState === 1 && (remote.conn || o.t === 'hello')) remote.ws.send(JSON.stringify(o));
}

function relayStop() {
  clearTimeout(remote.timer);
  const ws = remote.ws;
  remote.ws = null;
  remote.conn = false;
  remote.code = '';
  ws?.close();
}

function relayStart() {
  if (!RELAY || !remote.on || remote.ws) return;
  const ws = new WebSocket(RELAY);
  remote.ws = ws;
  ws.on('open', () => relaySend({ t: 'hello', key: remote.key, name: NAME, fw: perkunoVer, locked: !!lock.key, ip: LOCK_IP, mac: dev.info({}).mac }));
  ws.on('error', () => {});
  ws.on('close', () => {
    if (remote.ws !== ws) return;
    remote.ws = null;
    remote.conn = false;
    remote.code = '';
    remote.ota = null;
    if (remote.on) remote.timer = setTimeout(relayStart, 500);
  });
  ws.on('message', (raw, isBinary) => {
    if (isBinary) return relayOtaChunk(raw);
    const m = JSON.parse(raw.toString());
    const res = (s, b = null) => relaySend({ t: 'res', i: m.i, s, b });
    if (m.t === 'ok') { remote.conn = true; remote.phones = m.phones; return broadcast(); }
    if (m.t === 'phones') { remote.phones = m.n; return; }
    if (m.t === 'revoked') { if (!m.locked) remote.phones = 0; return; }
    if (m.t === 'lock') {
      if (m.on) { lockNew(); lockDrop(); log.push({ t: Date.now(), via: 'relay-lock', patch: { on: true } }); return relaySend({ t: 'lock', on: true, key: lock.key }); }
      lock.key = null; lockDrop(); log.push({ t: Date.now(), via: 'relay-lock', patch: { on: false } }); return relaySend({ t: 'lock', on: false });
    }
    if (m.t === 'rotate') { if (lock.key) { lockNew(); lockDrop(); relaySend({ t: 'key', key: lock.key }); } return; }
    if (m.t === 'peers') { lock.peers = m.ips || []; lock.gk = m.gk || null; return; }
    if (m.t === 'pair') { remote.code = m.code; remote.until = Date.now() + m.ttl * 1000; return; }
    if (m.t === 'ws') { if (!(m.b?.v === true && Object.keys(m.b).length === 1)) handlePatch(JSON.stringify(m.b), null, 'relay'); return; }
    if (m.t !== 'req') return;
    if (m.m === 'GET') {
      switch (m.p) {
        case '/json': return res(200, { state: dev.snapshot(), info: info(true), effects: data.effects, palettes: data.palettes });
        case '/json/si': return res(200, { state: dev.snapshot(), info: info(true) });
        case '/json/state': return res(200, dev.snapshot());
        case '/json/info': return res(200, info(true));
        case '/json/eff': return res(200, data.effects);
        case '/json/pal': return res(200, data.palettes);
        case '/json/fxdata': return res(200, data.fxdata);
        case '/json/cfg': return res(200, dev.cfg());
        case '/presets.json': return res(200, dev.presets());
        case '/fav.json': return files.has('/fav.json') ? res(200, JSON.parse(files.get('/fav.json').toString())) : res(404);
      }
      return res(404);
    }
    if (m.p === '/json' || m.p === '/json/state') { handlePatch(JSON.stringify(m.b ?? {}), null, 'relay'); return res(200, { success: true }); }
    if (m.p === '/json/cfg') { const b = structuredClone(m.b ?? {}); delete b.um?.Perkuno?.remote; dev.applyCfg(b); log.push({ t: Date.now(), via: 'relay-cfg', patch: b }); return res(200, { success: true }); }
    if (m.p === '/fav.json') { if (!Array.isArray(m.b)) return res(400); files.set('/fav.json', Buffer.from(JSON.stringify(m.b))); log.push({ t: Date.now(), via: 'relay-fav', patch: m.b }); return res(200, { success: true }); }
    if (m.p === '/update') { remote.ota = { i: m.i, size: m.size, sha: m.sha256, parts: [], got: 0 }; return; }
    res(403);
  });
}

function relayOtaChunk(buf) {
  const o = remote.ota;
  if (!o) return;
  o.parts.push(buf);
  o.got += buf.length;
  if (o.got < o.size) return;
  remote.ota = null;
  const fw = Buffer.concat(o.parts);
  const ver = /perkuno-fw:([\w.-]+);/.exec(fw.subarray(0, 200).toString('latin1'));
  const ok = fw[0] === 0xe9 && createHash('sha256').update(fw).digest('hex') === o.sha && !!ver;
  log.push({ t: Date.now(), via: 'relay-update', patch: { size: fw.length, ver: ver ? ver[1] : null, ok } });
  relaySend({ t: 'res', i: o.i, s: ok ? 200 : 500, b: ok ? { success: true } : { error: 'checksum' } });
  if (ok) setTimeout(() => { perkunoVer = ver[1]; rebootUntil = Date.now() + rebootMs; lock.sessions.clear(); /* RAM: the restart drops sessions, the lock stays */ for (const c of wss.clients) c.terminate(); relayStop(); remote.timer = setTimeout(relayStart, rebootMs); }, 300);
}

// Home-only switches; a request that came through the relay cannot use them (as in the firmware).
function remoteSwitches(p, via) {
  const c = p.perkuno;
  delete p.perkuno;
  // schedule presets written without running them (perkuno_ui.cpp queueStore/writeStored), allowed from anywhere
  if (Array.isArray(c?.store)) {
    const ps = dev.presets();
    for (const o of c.store) {
      if (!(o?.id >= 240 && o.id <= 249)) continue;
      if (o.cmd && typeof o.cmd === 'object') ps[o.id] = { ...o.cmd, n: o.n || '~ Perkuno ~' };
      else delete ps[o.id];
      stored++;
    }
  }
  if (!c || !RELAY || via === 'relay') return;
  if (typeof c.remote === 'boolean' && c.remote !== remote.on && !(lock.key && !c.remote)) { remote.on = c.remote; if (remote.on) relayStart(); else relayStop(); }
  if (c.pair && remote.on) relaySend({ t: 'pair' });
  if (c.unlink && !lock.key) {
    relaySend({ t: 'revoke' });
    remote.phones = 0;
    remote.code = '';
    remote.key = randomBytes(32).toString('base64url');
    setTimeout(() => { relayStop(); relayStart(); }, 50);
  }
}
dev.onChange(() => setTimeout(broadcast, 20));

function handlePatch(body, res, via) {
  let p;
  try {
    p = JSON.parse(body || '{}');
  } catch {
    if (res) json(res, { error: 9 }, 400);
    return;
  }
  log.push({ t: Date.now(), via, patch: structuredClone(p) });
  remoteSwitches(p, via);
  dev.apply(p);
  if (res) json(res, p.v ? dev.snapshot() : { success: true });
}

// Test hook: POST /__mock/lan {"down":true} = the phone left the home Wi-Fi (LAN requests and sockets fail, the relay link stays)
let lanDown = false;
let lanHang = false;
let faults = []; // {path, mode, n}
let wsBusy = 0;
let requests = []; // "METHOD path bytes" of everything asked over HTTP, to measure what opening a decoration costs
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/__mock/lan') && req.method === 'POST') {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      const o = JSON.parse(b || '{}');
      lanDown = !!o.down;
      lanHang = !!o.hang;
      if (lanDown) for (const c of wss.clients) if (lanHang) c.dead = true; else c.terminate();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ lanDown }));
    });
    return;
  }
  if (lanDown && !req.url.startsWith('/__')) return lanHang ? undefined : req.socket.destroy();
  const url = new URL(req.url, 'http://x');
  const path = url.pathname;
  if (!path.startsWith('/__')) {
    const r = { m: req.method, p: path, b: 0 };
    requests.push(r);
    const end = res.end.bind(res);
    res.end = (d, ...a) => ((r.b = d ? Buffer.byteLength(d) : 0), end(d, ...a));
  }
  if (req.method === 'POST' && (path === '/__mock/fault' || path === '/__mock/ws')) {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      const o = JSON.parse(b || '{}');
      if (path === '/__mock/fault') faults = o.path ? [...faults, { mode: 'fail', n: 1, ...o }] : [];
      if (o.dead) for (const c of wss.clients) c.dead = true;
      if (o.busy !== undefined) wsBusy = o.busy;
      json(res, { ok: true });
    });
    return;
  }
  if (path === '/__mock/requests') {
    const out = requests;
    if (req.method === 'DELETE') requests = [];
    return json(res, out);
  }
  const fault = req.method === 'GET' && faults.find((f) => f.path === path && f.n > 0);
  if (fault) {
    fault.n--;
    if (fault.mode === 'hang') return;
    if (fault.mode === 'cut') { res.writeHead(200, { 'Content-Type': 'application/json', ...CORS }); return res.end('{"1":{"n":"Jau'); }
    return json(res, { error: 3 }, 503);
  }
  // the gate (perkuno_lock.cpp Gate): everything but the page and the sign-in needs a session while locked
  if (lock.key && !path.startsWith('/__') && !['/perkuno/nonce', '/perkuno/login'].includes(path) && !(path === '/' && req.method === 'GET') && !lockAuthorized(req, url)) {
    if (path === '/json/info' && req.method === 'GET') return json(res, { locked: true, mac: dev.info({}).mac, name: '', perkuno: { fw: perkunoVer, lock: { on: true } } });
    return json(res, { error: 'locked' }, 401);
  }
  if (path === '/perkuno/nonce') {
    if (!lock.key) return json(res, { locked: false }, 404);
    const n = randomBytes(18).toString('base64url');
    lock.nonces.set(n, Date.now() + 60_000);
    return json(res, { n });
  }
  if (path === '/perkuno/login') {
    if (!lock.key) return json(res, { locked: false }, 404);
    const n = url.searchParams.get('n') || '';
    const p = Buffer.from(url.searchParams.get('p') || '');
    const exp = lock.nonces.get(n);
    lock.nonces.delete(n);
    const want = Buffer.from(createHmac('sha256', lock.key).update('perkuno-login:' + n).digest('hex'));
    if (!exp || Date.now() > exp || p.length !== want.length || !timingSafeEqual(p, want)) return json(res, { error: 'denied' }, 403);
    const s = randomBytes(24).toString('base64url');
    lock.sessions.set(s, { ip: clientIp(req), last: Date.now() });
    return json(res, { s, ttl: 1800 });
  }
  if (req.method === 'OPTIONS') return res.writeHead(200, { ...CORS, 'Access-Control-Max-Age': '7200' }), res.end();
  if (req.method === 'POST' && (path === '/json/state' || path === '/json')) {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => handlePatch(body, res, 'http'));
    return;
  }
  if (MODEL && req.method === 'POST' && path === '/settings/leds') { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(`LED nustatymai priklauso modeliui ${MODEL}`); }
  if (req.method === 'POST' && path === '/json/cfg') {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => { try { dev.applyCfg(JSON.parse(body || '{}')); log.push({ t: Date.now(), via: 'cfg', patch: JSON.parse(body || '{}') }); json(res, { success: true }); } catch { json(res, { error: 9 }, 400); } });
    return;
  }
  if (Date.now() < rebootUntil) return req.destroy(); // "restarting": connections are dropped
  if (req.method === 'POST' && path === '/update') {
    const chunks = [];
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => {
      const part = parseMultipart(Buffer.concat(chunks), req.headers['content-type']);
      const ver = part && /perkuno-fw:([\w.-]+);/.exec(part.data.subarray(0, 200).toString('latin1'));
      log.push({ t: Date.now(), via: 'update', patch: { size: part ? part.data.length : 0, ver: ver ? ver[1] : null } });
      if (!perkunoVer || !part || part.data[0] !== 0xe9 || !ver) return page(res, 'Update failed!', 500);
      page(res, 'Update successful! Rebooting...');
      setTimeout(() => { perkunoVer = ver[1]; rebootUntil = Date.now() + rebootMs; lock.sessions.clear(); /* RAM: the restart drops sessions, the lock stays */ for (const c of wss.clients) c.terminate(); if (remote.on) { relayStop(); remote.timer = setTimeout(relayStart, rebootMs); } }, 300);
    });
    return;
  }
  if (req.method === 'POST' && path === '/__mock/ota') {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const o = JSON.parse(body || '{}');
      ota.clear();
      if (o.rebootMs) rebootMs = o.rebootMs;
      for (const [name, b64] of Object.entries(o.files || {})) ota.set(name, Buffer.from(b64, 'base64'));
      json(res, { ok: true, files: [...ota.keys()] });
    });
    return;
  }
  if (path.startsWith('/__ota/')) {
    const b = ota.get(path.slice(7));
    if (!b) return page(res, 'Not found', 404);
    res.writeHead(200, { 'Content-Type': path.endsWith('.json') ? 'application/json' : 'application/octet-stream', 'Cache-Control': 'no-store', ...CORS });
    return res.end(b);
  }
  if (req.method === 'POST' && path === '/upload') {
    const chunks = [];
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => {
      const part = parseMultipart(Buffer.concat(chunks), req.headers['content-type']);
      if (!part) return page(res, 'Bad upload', 400);
      const name = part.filename.startsWith('/') ? part.filename : '/' + part.filename;
      files.set(name, Buffer.from(part.data));
      log.push({ t: Date.now(), via: 'upload', patch: { name, size: part.data.length } });
      res.writeHead(200, { 'Content-Type': 'text/plain', ...CORS });
      res.end('File Uploaded!');
    });
    return;
  }
  if (path === '/edit') {
    const func = url.searchParams.get('func') || (url.searchParams.has('list') ? 'list' : '');
    if (func === 'list') return json(res, [...files.entries()].map(([name, b]) => ({ name: name.slice(1), type: 'file', size: b.length })));
    let fp = url.searchParams.get('path') || '';
    if (!fp) return page(res, 'Missing path', 400);
    if (!fp.startsWith('/')) fp = '/' + fp;
    if (!files.has(fp)) return page(res, 'Not found', 404);
    if (func === 'delete') { files.delete(fp); log.push({ t: Date.now(), via: 'delete', patch: { name: fp } }); return page(res, 'File deleted'); }
    if (func === 'download' || func === 'edit') { res.writeHead(200, { 'Content-Type': 'application/octet-stream', ...CORS }); return res.end(files.get(fp)); }
    return page(res, 'Invalid function', 400);
  }
  if (req.method === 'POST' && path === '/__mock/reset') {
    log.length = 0;
    perkunoVer = PERKUNO0;
    ota.clear();
    dev.reset();
    remote.on = false;
    remote.phones = 0;
    lock.key = null;
    lock.sessions.clear();
    faults = [];
    wsBusy = 0;
    requests = [];
    lanDown = lanHang = false;
    rebootMs = 1500;
    relayStop();
    for (const n of [...files.keys()]) if (n.endsWith('.json')) files.delete(n);
    return json(res, { ok: true });
  }
  switch (path) {
    case '/json/si':
      return json(res, { state: dev.snapshot(), info: info() });
    case '/json':
      return json(res, { state: dev.snapshot(), info: info(), effects: data.effects, palettes: data.palettes });
    case '/json/state': return json(res, dev.snapshot());
    case '/json/info': return json(res, info());
    case '/json/eff': return json(res, data.effects);
    case '/json/pal': return json(res, data.palettes);
    case '/json/fxdata': return json(res, data.fxdata);
    case '/json/nodes': return json(res, { nodes: dev.nodes() });
    case '/presets.json': return json(res, dev.presets());
    case '/json/cfg': return json(res, dev.cfg());
    case '/__mock/state': return json(res, { perkuno: perkunoVer, remote: { on: remote.on, conn: remote.conn, phones: remote.phones }, lock: { ...lockInfo(), key: lock.key, sessions: lock.sessions.size, peers: lock.peers }, log, state: dev.snapshot(), presets: dev.presets(), cfg: dev.cfg(), files: Object.fromEntries([...files.entries()].filter(([n]) => n.endsWith('.json')).map(([n, b]) => [n, b.toString()])) });
    case '/__mock/log': return json(res, log);
    case '/settings': return page(res, '<h1>WLED settings (mock)</h1>');
    case '/':
    case '/index.htm':
      // --serve re-reads the build on every request so a rebuild shows up without restarting the mock
      if (SERVE && existsSync(SERVE) && files.has('/index.htm.gz')) files.set('/index.htm.gz', readFileSync(SERVE));
      if (sendFile(res, '/index.htm')) return;
      res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip', ...CORS });
      return res.end(BUILTIN_UI);
    default:
      if ((req.method === 'GET' || req.method === 'HEAD') && sendFile(res, path)) return; // WLED onNotFound serves FS files for any method
      return page(res, 'Not found', 404);
  }
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  if (lanDown) return lanHang ? undefined : socket.destroy();
  const u = new URL(req.url, 'http://x');
  if (u.pathname !== '/ws') return socket.destroy();
  if (lock.key && !lockAuthorized(req, u)) return socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});
wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ state: dev.snapshot(), info: info() }));
  ws.on('message', (m) => {
    if (ws.dead) return;
    const text = m.toString();
    let p;
    try {
      p = JSON.parse(text);
    } catch {
      return; // WLED ignores non-JSON frames too
    }
    if (p.v === true && Object.keys(p).length === 1) return ws.send(JSON.stringify({ state: dev.snapshot(), info: info() }));
    if (wsBusy > 0) return wsBusy--, ws.send('{"error":3}');
    handlePatch(text, null, 'ws');
  });
});

setInterval(() => dev.tick(), 1000);

server.listen(PORT, '0.0.0.0', () => console.log(`mock WLED "${NAME}" on :${PORT} (effects ${data.effects.length}, palettes ${data.palettes.length})`));
