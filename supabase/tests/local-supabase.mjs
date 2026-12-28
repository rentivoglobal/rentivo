// A local stand-in for Supabase, for trying the whole site without touching the live project.
// Real: the database, its access rules, PostgREST and our own server functions.
// Pretend: sign-in (every password is "password1"), file storage bytes, Paystack and the email service.
//
//   POSTGREST=/path/to/postgrest PGHOST=/tmp PGPORT=55432 PGUSER=postgres node local-supabase.mjs
//   VITE_SUPABASE_URL=http://localhost:54321 VITE_SUPABASE_ANON_KEY=<printed key> npm run dev   (in frontend/)
//
// Extra addresses: GET /_emails (what would have been sent), POST /_paystack/pay?ref=... (complete a payment).
import { spawn, execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { readdirSync, existsSync } from 'node:fs';
import http from 'node:http';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = 54321, REST = 54329, SECRET = 'local-only-secret-that-is-long-enough-123456';
const DB = process.env.DB || 'rentivo_local';
const env = { ...process.env, DB };
execFileSync('bash', [path.join(here, 'run.sh'), '--only-build'], { env, stdio: 'inherit' });
execFileSync('psql', ['-qX', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-f', path.join(here, 'local-seed.sql')], { env, stdio: 'inherit' });
const sql = (text) => execFileSync('psql', ['-qXAt', '-d', DB, '-c', text], { env }).toString().trim();

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const sign = (claims) => {
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 86400, ...claims })}`;
  return `${head}.${createHmac('sha256', SECRET).update(head).digest('base64url')}`;
};
const claimsOf = (token) => {
  try {
    const [h, p, s] = token.split('.');
    return createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url') === s ? JSON.parse(Buffer.from(p, 'base64url')) : null;
  } catch { return null; }
};
const ANON = sign({ role: 'anon', exp: 4102444800 }), SERVICE = sign({ role: 'service_role', exp: 4102444800 });

const rest = spawn(process.env.POSTGREST || 'postgrest', [], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env,
  PGRST_DB_URI: `postgres://${env.PGUSER}@/${DB}?host=${encodeURIComponent(env.PGHOST)}&port=${env.PGPORT}`, PGRST_DB_SCHEMAS: 'public,storage',
  PGRST_DB_ANON_ROLE: 'anon', PGRST_JWT_SECRET: SECRET, PGRST_SERVER_PORT: String(REST), PGRST_LOG_LEVEL: 'crit' } });
process.on('exit', () => rest.kill());
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit());

/* ---- Pretend outside services ---- */
const emails = [], paystackCalls = [], payments = new Map();
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input?.url || input);
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.includes('api.brevo.com')) { emails.push(JSON.parse(init.body)); return reply({ messageId: 'local' }); }
  if (url.includes('api.paystack.co')) {
    const body = init.body ? JSON.parse(init.body) : {}, at = new URL(url);
    paystackCalls.push({ path: at.pathname, body });
    if (at.pathname === '/bank/resolve') {
      const number = at.searchParams.get('account_number');
      if (number.startsWith('9')) return reply({ status: false, message: 'Could not resolve account name' }, 422);
      return reply({ status: true, data: { account_name: number.startsWith('8') ? 'GOLDEN KEY PROPERTIES LTD' : 'ADEYEMI TUNDE LANRE' } });
    }
    if (at.pathname === '/plan') return reply({ status: true, data: { plan_code: `PLN_${body.amount}` } });
    if (at.pathname === '/transaction/initialize') { payments.set(body.reference, body); return reply({ status: true, data: { authorization_url: `http://localhost:${PORT}/_paystack/page?ref=${body.reference}`, access_code: 'x' } }); }
    return reply({ status: true, data: {} });
  }
  return realFetch(input, init);
};

/* ---- Our own server functions, run as they are ---- */
const supabaseJs = pathToFileURL(path.join(here, '../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs')).href;
registerHooks({ resolve: (name, ctx, next) => name.startsWith('npm:@supabase/supabase-js') ? { url: supabaseJs, shortCircuit: true } : next(name, ctx) });
const secrets = { SUPABASE_URL: `http://localhost:${PORT}`, SUPABASE_SERVICE_ROLE_KEY: SERVICE, SUPABASE_ANON_KEY: ANON, PAYSTACK_SECRET_KEY: 'sk_local', BREVO_API_KEY: 'local-key', IMAGEKIT_PRIVATE_KEY: 'local', APP_URL: process.env.APP_URL || 'http://localhost:5173' };
const handlers = {};
let loading;
globalThis.Deno = { env: { get: (k) => secrets[k] }, serve: (h) => { handlers[loading] = h; } };
const fnDir = path.join(here, '../functions');
for (const name of readdirSync(fnDir)) {
  const file = path.join(fnDir, name, 'index.ts');
  if (!existsSync(file)) continue;
  loading = name;
  await import(pathToFileURL(file).href);
}

/* ---- Sign-in and storage ---- */
const files = new Map();
const userOf = (id) => { const row = sql(`select row_to_json(u) from auth.users u where id='${id.replace(/[^0-9a-f-]/gi, '')}'`); return row ? { ...JSON.parse(row), aud: 'authenticated', role: 'authenticated', user_metadata: JSON.parse(row).raw_user_meta_data, app_metadata: {}, email_confirmed_at: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z', identities: [] } : null; };
const session = (id) => ({ access_token: sign({ sub: id, role: 'authenticated', aud: 'authenticated', session_id: randomUUID() }), token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, refresh_token: id, user: userOf(id) });

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version, x-retry-count, x-upsert, cache-control, prefer, accept-profile, content-profile, range', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' };
http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks), url = new URL(req.url, `http://localhost:${PORT}`), p = url.pathname;
  const send = (status, value, type = 'application/json') => { res.writeHead(status, { ...cors, 'Content-Type': type }); res.end(type === 'application/json' ? JSON.stringify(value) : value); };
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  try {
    if (req.method === 'OPTIONS') { res.writeHead(200, cors); return res.end(); }
    if (p.startsWith('/rest/v1')) {
      const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !['host', 'connection', 'content-length'].includes(k)));
      const r = await realFetch(`http://localhost:${REST}${p.slice(8)}${url.search}`, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body });
      const h = Object.fromEntries([...r.headers].filter(([k]) => !/^(transfer-encoding|connection|content-length|access-control-.*)$/.test(k)));
      res.writeHead(r.status, { ...h, ...cors }); return res.end(Buffer.from(await r.arrayBuffer()));
    }
    if (p.startsWith('/functions/v1/')) {
      const h = handlers[p.split('/')[3]];
      if (!h) return send(404, { error: 'No such function' });
      const r = await h(new Request(url, { method: req.method, headers: req.headers, body: body.length ? body : undefined }));
      res.writeHead(r.status, { ...Object.fromEntries([...r.headers].filter(([k]) => !k.startsWith('access-control-'))), ...cors }); return res.end(Buffer.from(await r.arrayBuffer()));
    }
    if (p === '/auth/v1/token') {
      const data = JSON.parse(body || '{}');
      if (data.refresh_token) return userOf(data.refresh_token) ? send(200, session(data.refresh_token)) : send(400, { error_code: 'refresh_token_not_found', msg: 'Invalid' });
      const id = data.password === 'password1' && sql(`select id from auth.users where lower(email)=lower('${String(data.email).replace(/'/g, "''")}')`);
      return id ? send(200, session(id)) : send(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    }
    // New accounts: the code is always 123456.
    if (p === '/auth/v1/signup') {
      const data = JSON.parse(body || '{}'), q = (v) => String(v).replace(/'/g, "''");
      if (sql(`select id from auth.users where lower(email)=lower('${q(data.email)}')`)) return send(200, { id: crypto.randomUUID(), email: data.email, identities: [] });
      const id = sql(`insert into auth.users(id,email,raw_user_meta_data) values (gen_random_uuid(),'${q(data.email)}','${q(JSON.stringify(data.data || {}))}') returning id`).split('\n')[0];
      return send(200, { id, email: data.email, identities: [{ id }] });
    }
    if (p === '/auth/v1/verify') {
      const data = JSON.parse(body || '{}');
      // An email link's key is "key-" and the address.
      if (data.token_hash?.startsWith('key-')) { data.email = data.token_hash.slice(4); data.token = '123456'; }
      const id = data.token === '123456' && sql(`select id from auth.users where lower(email)=lower('${String(data.email).replace(/'/g, "''")}')`);
      return id ? send(200, session(id)) : send(403, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
    }
    if (p === '/auth/v1/user') { const c = claimsOf(token), u = c?.sub && userOf(c.sub); return u ? send(200, u) : send(401, { msg: 'Invalid' }); }
    if (p.startsWith('/auth/v1/')) return send(200, {});
    if (p.startsWith('/storage/v1/object/')) {
      const rest0 = decodeURIComponent(p.slice(19)), asUser = { Authorization: `Bearer ${token}`, 'Accept-Profile': 'storage', 'Content-Profile': 'storage', 'Content-Type': 'application/json' };
      if (rest0.startsWith('sign/') && req.method === 'GET') { const f = files.get(rest0.slice(5)); return f ? send(200, f.body, f.type) : send(404, {}); }
      if (rest0.startsWith('sign/')) {
        const key = rest0.slice(5), [bucket, ...n] = key.split('/');
        const seen = await (await realFetch(`http://localhost:${REST}/objects?bucket_id=eq.${bucket}&name=eq.${encodeURIComponent(n.join('/'))}`, { headers: asUser })).json();
        return seen.length ? send(200, { signedURL: `/object/sign/${key}?token=x` }) : send(404, { statusCode: '404', message: 'Object not found' });
      }
      const [bucket, ...n] = rest0.split('/');
      const r = await realFetch(`http://localhost:${REST}/objects`, { method: 'POST', headers: asUser, body: JSON.stringify({ bucket_id: bucket, name: n.join('/') }) });
      if (!r.ok) return send(403, { statusCode: '403', message: 'new row violates row-level security policy' });
      const boundary = /boundary=(.+)$/.exec(req.headers['content-type'] || '')?.[1];
      const form = boundary ? await new Response(body, { headers: { 'Content-Type': req.headers['content-type'] } }).formData() : null;
      const file = form ? [...form.values()].find((v) => typeof v !== 'string') : null;
      files.set(rest0, { body: file ? Buffer.from(await file.arrayBuffer()) : body, type: file?.type || req.headers['content-type'] });
      return send(200, { Key: rest0, path: n.join('/'), id: randomUUID() });
    }
    if (p === '/_emails') return send(200, emails);
    if (p === '/_paystack/calls') return send(200, paystackCalls);
    if (p === '/_paystack/page') return send(200, `<h1>Pretend Paystack</h1><p>${url.searchParams.get('ref').replace(/[^\w]/g, '')}</p>`, 'text/html');
    if (p === '/_paystack/pay' || p === '/_paystack/event') {
      let event;
      if (p.endsWith('event')) event = JSON.parse(body);
      else {
        const pay = payments.get(url.searchParams.get('ref'));
        event = { event: 'charge.success', data: { id: Date.now(), reference: pay.reference, amount: pay.amount, currency: 'NGN', channel: 'card', metadata: pay.metadata, plan: pay.plan ? { plan_code: pay.plan } : {}, customer: { customer_code: 'CUS_1', email: pay.email } } };
      }
      const raw = JSON.stringify(event);
      const r = await handlers['paystack-webhook'](new Request('http://x', { method: 'POST', body: raw, headers: { 'x-paystack-signature': createHmac('sha512', 'sk_local').update(raw).digest('hex') } }));
      return send(r.status, { outcome: await r.text() });
    }
    send(404, { message: `Nothing at ${p}` });
  } catch (err) { console.error(p, err); send(500, { message: String(err) }); }
}).listen(PORT, () => console.log(`Local Supabase ready on http://localhost:${PORT}\nANON=${ANON}`));
