// Tiny stand-in for the sign-in service (GoTrue) in browser tests: the paths the app uses, one fixed e-mail code.
//   AUTH_SECRET=<same as relay LIGHTS_JWT_SECRET> PORT=8930 node tools/fake-auth.mjs
// Every e-mail "sent" uses the code 12345678. GET /__fake/state shows users and admin calls.
import http from 'node:http';
import { createHmac, randomUUID, randomBytes } from 'node:crypto';

const SECRET = process.env.AUTH_SECRET || 'test-secret';
const PORT = Number(process.env.PORT || 8930);
const CODE = '12345678';
const users = new Map(); // email → { id, email, password, confirmed }
const refresh = new Map(); // refresh token → email
const admin = [];

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function jwt(u) {
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64({ sub: u.id, email: u.email, aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 });
  return `${h}.${p}.${createHmac('sha256', SECRET).update(h + '.' + p).digest('base64url')}`;
}
function session(u) {
  const r = randomBytes(16).toString('hex');
  refresh.set(r, u.email);
  return { access_token: jwt(u), refresh_token: r, expires_in: 3600, token_type: 'bearer', user: { id: u.id, email: u.email } };
}
const send = (res, s, b) => (res.writeHead(s, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(b)));
const userOf = (req) => {
  const t = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  if (!t) return null;
  const c = JSON.parse(Buffer.from(t.split('.')[1] || '', 'base64url').toString() || '{}');
  return [...users.values()].find((u) => u.id === c.sub) ?? null;
};

http
  .createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url, 'http://x');
      const b = raw ? JSON.parse(raw) : {};
      const p = url.pathname;
      if (p === '/__fake/state') return send(res, 200, { users: [...users.values()].map((u) => ({ email: u.email, confirmed: u.confirmed })), admin });
      if (p === '/__fake/reset') return users.clear(), refresh.clear(), (admin.length = 0), send(res, 200, {});
      if (p === '/settings') return send(res, 200, { external: { email: true, google: false, apple: false }, disable_signup: false });
      if (p === '/signup') {
        if (!b.email || (b.password ?? '').length < 8) return send(res, 422, { error_code: 'weak_password' });
        const u = users.get(b.email);
        if (u?.confirmed) return send(res, 200, { id: u.id, identities: [] });
        users.set(b.email, { id: randomUUID(), email: b.email, password: b.password, confirmed: false });
        return send(res, 200, { id: users.get(b.email).id, identities: [{ id: 'i' }] });
      }
      if (p === '/verify') {
        const u = users.get(b.email);
        if (!u || b.token !== CODE) return send(res, 403, { error_code: 'otp_expired' });
        if (b.type === 'signup') u.confirmed = true;
        return send(res, 200, session(u));
      }
      if (p === '/token' && url.searchParams.get('grant_type') === 'password') {
        const u = users.get(b.email);
        if (!u || u.password !== b.password) return send(res, 400, { error_code: 'invalid_credentials' });
        if (!u.confirmed) return send(res, 400, { error_code: 'email_not_confirmed' });
        return send(res, 200, session(u));
      }
      if (p === '/token' && url.searchParams.get('grant_type') === 'refresh_token') {
        const e = refresh.get(b.refresh_token);
        const u = e && users.get(e);
        if (!u) return send(res, 400, { error_code: 'refresh_token_not_found' });
        refresh.delete(b.refresh_token);
        return send(res, 200, session(u));
      }
      if (p === '/recover' || p === '/resend') return send(res, 200, {});
      if (p === '/user' && req.method === 'PUT') {
        const u = userOf(req);
        if (!u) return send(res, 401, { error_code: 'bad_jwt' });
        u.password = b.password;
        return send(res, 200, { id: u.id, email: u.email });
      }
      if (p === '/logout') return res.writeHead(204), res.end();
      const m = /^\/admin\/users\/(.+)$/.exec(p);
      if (m && req.method === 'DELETE') {
        admin.push({ id: m[1], role: JSON.parse(Buffer.from((req.headers.authorization || '').split('.')[1] || '', 'base64url').toString() || '{}').role });
        for (const [e, u] of users) if (u.id === m[1]) users.delete(e);
        return send(res, 200, {});
      }
      send(res, 404, { error: 'not found' });
    });
  })
  .listen(PORT, '127.0.0.1', () => console.log(`fake auth on :${PORT}`));
