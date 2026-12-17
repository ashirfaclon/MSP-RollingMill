/**
 * The HTTP surface, through the real app (plugins, error handler, CORS) with `inject()` —
 * no network, no plant access. Data routes are exercised only on their validation paths,
 * which fail before any source is queried.
 */
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createServer, type Server } from 'node:http';
import { buildApp } from '../../src/app';
import { loadServerConfig } from '../../src/config/server';

const FRONTEND = 'https://hsm.example.com';
const SECRET = 'test-secret-test-secret-test-secret-0123';
let app: FastifyInstance;
let session: string;

beforeAll(async () => {
  app = await buildApp({ config: loadServerConfig({ LOG_LEVEL: 'silent', CORS_ORIGINS: FRONTEND, SESSION_SECRET: SECRET }) });
  session = app.jwt.sign({ sub: 'user-1', org: 'org-1' });
});
afterAll(() => app.close());

/** A signed-in GET (pass `authorization: ''` to go without a session). */
const get = async (url: string, headers: Record<string, string> = {}) => {
  const h = { authorization: `Bearer ${session}`, ...headers };
  if (!h.authorization) delete (h as Record<string, string>).authorization;
  const res = await app.inject({ method: 'GET', url, headers: h });
  return { status: res.statusCode, body: res.json(), headers: res.headers };
};

describe('service endpoints', () => {
  test('health, ready and config answer without touching a plant system', async () => {
    expect(await get('/api/health', { authorization: '' })).toMatchObject({ status: 200, body: { ok: true } });
    expect(await get('/api/health')).toMatchObject({ status: 200, body: { ok: true } });
    expect(await get('/api/ready')).toMatchObject({ status: 200, body: { ready: true } });
    expect((await get('/api/config')).body).toEqual({ poll_interval_seconds: expect.any(Number) });
  });

  test('readiness turns 503 while shutting down', async () => {
    const lifecycle = { shuttingDown: true };
    const draining = await buildApp({ config: loadServerConfig({ LOG_LEVEL: 'silent', SESSION_SECRET: SECRET }), lifecycle });
    const res = await draining.inject({ method: 'GET', url: '/api/ready' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ ready: false });
    await draining.close();
  });

  test('an unknown path is a named 404', async () => {
    expect(await get('/api/nope')).toEqual(expect.objectContaining({ status: 404, body: { error: 'not_found', message: 'No such endpoint' } }));
  });

  test('every response is uncacheable and carries a request id', async () => {
    const r = await get('/api/health', { 'x-request-id': 'abc-123' });
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['x-request-id']).toBe('abc-123');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('CORS', () => {
  test('the configured frontend origin is allowed', async () => {
    const r = await get('/api/health', { origin: FRONTEND });
    expect(r.headers['access-control-allow-origin']).toBe(FRONTEND);
  });

  test('any other origin gets no CORS grant', async () => {
    const r = await get('/api/health', { origin: 'https://evil.example.com' });
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('a preflight for the sign-in POST is answered, and data calls may send the session', async () => {
    const res = await app.inject({
      method: 'OPTIONS', url: '/api/auth/sso',
      headers: { origin: FRONTEND, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(FRONTEND);
    const pre = await app.inject({
      method: 'OPTIONS', url: '/api/hsm/live',
      headers: { origin: FRONTEND, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization' },
    });
    expect(pre.statusCode).toBe(204);
    expect(String(pre.headers['access-control-allow-headers']).toLowerCase()).toContain('authorization');
  });

  test('the Report Builder may save (PUT) and delete (DELETE) a report from the frontend origin', async () => {
    // The plant, 17 Dec 2026: "Not saved: Failed to fetch" — the preflight did not list PUT, so the browser never sent the save.
    for (const method of ['PUT', 'DELETE']) {
      const pre = await app.inject({
        method: 'OPTIONS', url: '/api/reports/rmd/templates/t_abc',
        headers: { origin: FRONTEND, 'access-control-request-method': method, 'access-control-request-headers': 'authorization,content-type' },
      });
      expect(pre.statusCode).toBe(204);
      expect(pre.headers['access-control-allow-origin']).toBe(FRONTEND);
      expect(String(pre.headers['access-control-allow-methods']).split(',').map((m) => m.trim())).toContain(method);
    }
  });
});

describe('HSM range routes reject bad input with a named error', () => {
  const RANGE = ['production', 'billets', 'yield', 'running-rate', 'logsheet', 'sizes', 'orders'];
  const GRAINED = ['production', 'billets', 'yield', 'running-rate', 'logsheet', 'orders'];

  test.each(RANGE)('/api/hsm/%s', async (route) => {
    expect(await get(`/api/hsm/${route}?from=2026-09-30&to=2026-09-21`)).toMatchObject({ status: 400, body: { error: 'bad_range' } });
    expect(await get(`/api/hsm/${route}?from=x&to=2026-09-21`)).toMatchObject({ status: 400, body: { error: 'bad_range' } });
    expect(await get(`/api/hsm/${route}?from=2024-01-01&to=2026-09-21`)).toMatchObject({ status: 400, body: { error: 'range_too_long' } });
  });

  test.each(GRAINED)('/api/hsm/%s grain', async (route) => {
    expect(await get(`/api/hsm/${route}?from=2026-09-21&to=2026-09-22&grain=hour`)).toMatchObject({ status: 400, body: { error: 'bad_grain' } });
  });

  test('/api/hsm/stock needs a date', async () => {
    expect(await get('/api/hsm/stock?to=yesterday')).toMatchObject({ status: 400, body: { error: 'bad_range' } });
  });

  test('the stand trend accepts only known groups, readings and windows', async () => {
    expect(await get('/api/hsm/stands?group=intermediate')).toMatchObject({ status: 400, body: { error: 'bad_group' } });
    expect(await get('/api/hsm/stands?group=roughing&metric=temperature')).toMatchObject({ status: 400, body: { error: 'bad_metric' } });
    expect(await get('/api/hsm/stands?group=roughing&hours=5')).toMatchObject({ status: 400, body: { error: 'bad_hours' } });
  });
});

describe('plant settings', () => {
  const post = async (url: string, body: unknown, authorization = `Bearer ${session}`) => {
    const res = await app.inject({ method: 'POST', url, payload: body as object, headers: authorization ? { authorization } : {} });
    return { status: res.statusCode, body: res.json() };
  };
  test('read and save need a session', async () => {
    expect(await get('/api/settings/lsm', { authorization: '' })).toMatchObject({ status: 401 });
    expect(await post('/api/settings/lsm', { limits: { 'oil-temp': null } }, '')).toMatchObject({ status: 401 });
  });
  test('an unknown mill, and an edit with a problem, are refused before the store is touched', async () => {
    expect(await get('/api/settings/xyz')).toMatchObject({ status: 400, body: { error: 'bad_mill' } });
    expect(await post('/api/settings/rms', { limits: { 'oil-temp': { min: 80, max: 60 } } }))
      .toMatchObject({ status: 400, body: { error: 'bad_settings', message: 'Gearbox oil temperature: the minimum must be below the maximum' } });
  });
  test('alerts: need a session; an unknown mill and a bad alert setting are refused', async () => {
    expect(await get('/api/alerts/lsm', { authorization: '' })).toMatchObject({ status: 401 });
    expect(await post('/api/settings/lsm/alerts', { rules: { 'limit:vibration': { enabled: false } } }, '')).toMatchObject({ status: 401 });
    expect(await get('/api/alerts/xyz')).toMatchObject({ status: 400, body: { error: 'bad_mill' } });
    expect(await post('/api/settings/rms/alerts', { rules: { 'limit:oil-temp': { onDelayReadings: 0 } } }))
      .toMatchObject({ status: 400, body: { error: 'bad_alert_settings', message: 'Gearbox oil temperature: readings in a row must be a whole number from 1 to 9' } });
    expect(await post('/api/settings/rms/alerts', { escalation: { onePerCrossing: true, levels: [{ everyMinutes: 0, sms: { enabled: true, contacts: [] }, whatsapp: { enabled: false, contacts: [] }, email: { enabled: false, contacts: [] } }] } }))
      .toMatchObject({ status: 400, body: { error: 'bad_alert_settings', message: 'Level 1 SMS is on with nobody on it — add a number or switch it off' } });
  });
});

describe('access: only through an IOsense session', () => {
  test('data and status routes refuse a caller without a session', async () => {
    for (const url of ['/api/hsm/live', '/api/hsm/production?from=2026-09-22&to=2026-09-28', '/api/config', '/api/sources', '/api/erp', '/api/erp/sync']) {
      expect(await get(url, { authorization: '' })).toMatchObject({ status: 401, body: { error: 'unauthenticated' } });
    }
    // Nobody starts an ERP sync without signing in.
    const start = await app.inject({ method: 'POST', url: '/api/erp/sync', payload: {} });
    expect([start.statusCode, start.json().error]).toEqual([401, 'unauthenticated']);
  });

  test('the ERP sync state: running or not, and each mill\'s last fetch', async () => {
    const r = await get('/api/erp/sync');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ running: false, intervalMinutes: 0 });
    expect(Object.keys(r.body.mills)).toEqual(['hsm', 'rmd', 'lsm', 'rms']);
  });

  test('a forged, tampered or expired session is refused', async () => {
    const forged = await buildApp({ config: loadServerConfig({ LOG_LEVEL: 'silent', SESSION_SECRET: 'x'.repeat(40) }) });
    const other = forged.jwt.sign({ sub: 'u', org: 'o' });
    await forged.close();
    expect(await get('/api/hsm/live', { authorization: `Bearer ${other}` })).toMatchObject({ status: 401 });
    expect(await get('/api/hsm/live', { authorization: `Bearer ${session.slice(0, -2)}xx` })).toMatchObject({ status: 401 });
    const expired = app.jwt.sign({ sub: 'u', org: 'o' }, { expiresIn: -10 });
    expect(await get('/api/hsm/live', { authorization: `Bearer ${expired}` })).toMatchObject({ status: 401 });
  });

  test('the session endpoint says who is signed in, and refuses without one', async () => {
    expect(await get('/api/auth/session')).toMatchObject({ status: 200, body: { authenticated: true, authRequired: true, user: { userId: 'user-1', organisation: 'org-1' } } });
    expect(await get('/api/auth/session', { authorization: '' })).toMatchObject({ status: 401, body: { error: 'unauthenticated' } });
  });

  test('with sign-in disabled (local development) everything is open', async () => {
    const open = await buildApp({ config: loadServerConfig({ LOG_LEVEL: 'silent', AUTH_DISABLED: 'true' }) });
    expect((await open.inject({ method: 'GET', url: '/api/auth/session' })).json()).toMatchObject({ authRequired: false });
    expect((await open.inject({ method: 'GET', url: '/api/hsm/stock?to=x' })).statusCode).toBe(400);   // reached the route
    await open.close();
  });
});

describe('sign-in with the IOsense SSO token', () => {
  /**
   * A stand-in for IOsense: validateSSOToken (GOOD is accepted once; the people below any number of times), and — with
   * the person's own session, "Bearer iosense-<token>" — my-permissions and getUserDetails (27 Nov 2026).
   */
  let iosense: Server;
  let calls: string[] = [];
  const saved = process.env.IOSENSE_BASE;
  const MSP_ORG = '5b0d386f82d7525268dfbe06';
  const HSM_ROLE = '6b0948ae0e5ad8305db1948f';
  const RMD_ROLE = '6b094dc90e5ad8305db1c54d';
  const ALL_ROLE = '6acdcd79aff6b0cd415151d7';      // Rolling Mill Dashboards (replaced All Access, 17 Dec 2026)
  const OLD_ALL_ROLE = '6ae08f11c853b299a010112c';  // All Access: no mill now
  /** token → organisation and what my-permissions answers (null: IOsense fails). */
  const people: Record<string, { org: string; perm: { isSubUser: boolean; roleID?: string } | null }> = {
    GOOD: { org: 'org-msp', perm: { isSubUser: true, roleID: HSM_ROLE } },
    HSM: { org: MSP_ORG, perm: { isSubUser: true, roleID: HSM_ROLE } },
    ALL: { org: MSP_ORG, perm: { isSubUser: true, roleID: ALL_ROLE } },
    'OLD-ALL': { org: MSP_ORG, perm: { isSubUser: true, roleID: OLD_ALL_ROLE } },
    MAIN: { org: MSP_ORG, perm: { isSubUser: false } },
    'MAIN-X': { org: 'org-x', perm: { isSubUser: false } },
    FORMS: { org: MSP_ORG, perm: { isSubUser: true, roleID: 'role-forms' } },
    DOWN: { org: MSP_ORG, perm: null },
    MSPSTEEL: { org: MSP_ORG, perm: null },
    MOVED: { org: MSP_ORG, perm: { isSubUser: true, roleID: HSM_ROLE } },
    'OTHER-ORG': { org: 'org-x', perm: { isSubUser: true, roleID: HSM_ROLE } },
  };
  beforeAll(async () => {
    const used = new Set<string>();
    iosense = createServer((req, res) => {
      const url = req.url ?? '';
      const who = String(req.headers.authorization ?? '').replace(/^Bearer iosense-/, '');
      if (url === '/api/account/my-permissions') {
        const p = people[who]?.perm;
        if (!p) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end('{}'); return; }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { ...p, permissions: {} } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (url === '/api/account/getUserDetails') { res.end(JSON.stringify({ email: who === 'MSPSTEEL' ? 'MSPSteel@ycp.com' : `${who.toLowerCase()}@msp.test` })); return; }
      if (url.startsWith('/api/account/subuser/fetchRole/')) { res.end(JSON.stringify({ success: true, data: { data: [] } })); return; }
      const token = decodeURIComponent(url.split('/').pop() ?? '');
      calls.push(token);
      const ok = token in people && !(token === 'GOOD' && used.has(token));
      used.add(token);
      res.end(JSON.stringify(ok
        ? { success: true, token: `Bearer iosense-${token}`, userId: 'u-42', organisation: people[token].org }
        : { success: false, errors: ['Invalid token'] }));
    });
    await new Promise<void>((r) => iosense.listen(0, '127.0.0.1', r));
    process.env.IOSENSE_BASE = `http://127.0.0.1:${(iosense.address() as { port: number }).port}`;
  });
  afterAll(() => { process.env.IOSENSE_BASE = saved; iosense.close(); });
  const sso = (payload: unknown, a = app) => a.inject({ method: 'POST', url: '/api/auth/sso', payload: payload as object });

  test('a valid token becomes a session that opens the data routes', async () => {
    const res = await sso({ token: 'GOOD' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ user: { userId: 'u-42', organisation: 'org-msp' }, expiresAt: expect.any(String) });
    expect(Date.parse(body.expiresAt) - Date.now()).toBeGreaterThan(11.9 * 3_600_000);   // 12 h by default
    expect(JSON.stringify(body)).not.toContain('iosense-GOOD');                            // IOsense's JWT never reaches the browser
    expect(body.access).toEqual({ mills: ['hsm'], email: 'good@msp.test' });
    const r = await get('/api/hsm/stock?to=x', { authorization: `Bearer ${body.sessionToken}` });
    expect(r.status).toBe(400);                                                            // past the gate, into the route
  });

  test('per-mill access (the user, 27 Nov 2026): the IOsense role decides which mills; the server refuses the rest', async () => {
    const as = async (who: string) => (await sso({ token: who })).json();
    // HSM role: HSM's routes open; RMD's refused — data, settings, alerts, forms alike; what every mill shares stays open.
    const hsm = await as('HSM');
    expect(hsm.access).toEqual({ mills: ['hsm'], email: 'hsm@msp.test' });
    const h = { authorization: `Bearer ${hsm.sessionToken}` };
    expect((await get('/api/hsm/stock?to=x', h)).status).toBe(400);
    for (const url of ['/api/rmd/stock?to=x', '/api/settings/rmd', '/api/alerts/lsm', '/api/forms/plan/rms', '/api/forms/equipment/rmd-tanks', '/api/mid/rmd']) {
      expect(await get(url, h), url).toMatchObject({ status: 403, body: { error: 'mill_forbidden' } });
    }
    expect((await get('/api/erp', h)).status).not.toBe(403);
    // Rolling Mill Dashboards and MSP's main account: every mill. Another organisation's main account, or a role with no
    // mill (All Access since 17 Dec 2026, a forms role): refused.
    expect((await as('ALL')).access.mills).toEqual(['hsm', 'rmd', 'lsm', 'rms']);
    expect(await as('OLD-ALL')).toMatchObject({ error: 'no_mill_access' });
    expect((await as('MAIN')).access.mills).toEqual(['hsm', 'rmd', 'lsm', 'rms']);
    expect(await as('MAIN-X')).toMatchObject({ error: 'no_mill_access' });
    expect(await as('FORMS')).toMatchObject({ error: 'no_mill_access' });
    // IOsense does not say who it is: no unchecked way in.
    expect(await as('DOWN')).toMatchObject({ error: 'access_unavailable' });
    // The master login, mspsteel@ycp.com: every mill even when IOsense gives it no role at all (the user, 27 Nov 2026).
    expect((await as('MSPSTEEL')).access).toEqual({ mills: ['hsm', 'rmd', 'lsm', 'rms'], email: 'mspsteel@ycp.com' });
  });

  test('the role is asked again when the dashboard is opened or refreshed: a move takes effect then', async () => {
    const first = (await sso({ token: 'MOVED' })).json();
    const h = { authorization: `Bearer ${first.sessionToken}` };
    expect((await get('/api/auth/session', h)).body.access.mills).toEqual(['hsm']);
    people.MOVED.perm = { isSubUser: true, roleID: RMD_ROLE };
    const s = await get('/api/auth/session', h);
    expect(s.body.access.mills).toEqual(['rmd']);
    expect(s.body.sessionToken).toEqual(expect.any(String));
    expect(Date.parse(s.body.expiresAt)).toBe(Date.parse(first.expiresAt));             // a refresh never lengthens it
    expect((await get('/api/rmd/stock?to=x', { authorization: `Bearer ${s.body.sessionToken}` })).status).toBe(400);
    expect((await get('/api/hsm/stock?to=x', { authorization: `Bearer ${s.body.sessionToken}` })).status).toBe(403);
    // Taken out of every mill role: the next refresh ends the session.
    people.MOVED.perm = { isSubUser: true, roleID: 'role-forms' };
    expect(await get('/api/auth/session', { authorization: `Bearer ${s.body.sessionToken}` })).toMatchObject({ status: 403, body: { error: 'no_mill_access' } });
    // IOsense not answering on a refresh: the session keeps what it has.
    people.MOVED.perm = null;
    const kept = await get('/api/auth/session', h);
    expect(kept).toMatchObject({ status: 200, body: { access: { mills: ['hsm'] } } });
  });

  test('the token works once only — a reused link is refused, not retried', async () => {
    calls = [];
    expect((await sso({ token: 'GOOD' })).json()).toMatchObject({ error: 'sso_rejected' });
    expect(calls).toEqual(['GOOD']);
  });

  test('a missing or malformed token is a named 400', async () => {
    expect((await sso({})).json()).toEqual({ error: 'missing_token', message: 'A sign-in link from IOsense is required' });
    const res = await app.inject({ method: 'POST', url: '/api/auth/sso', headers: { 'content-type': 'application/json' }, payload: '{nope' });
    expect(res.json()).toEqual({ error: 'bad_request', message: 'The request is malformed' });
  });

  test('only the allowed organisations get in', async () => {
    const strict = await buildApp({ config: loadServerConfig({ LOG_LEVEL: 'silent', SESSION_SECRET: SECRET, AUTH_ALLOWED_ORGANISATIONS: 'org-msp' }) });
    const res = await sso({ token: 'OTHER-ORG' }, strict);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'forbidden_organisation' });
    await strict.close();
  });

  test('IOsense unreachable is a 503, not "link used"', async () => {
    process.env.IOSENSE_BASE = 'http://127.0.0.1:9';
    expect((await sso({ token: 'ANY' })).json()).toMatchObject({ error: 'sso_unavailable' });
    process.env.IOSENSE_BASE = `http://127.0.0.1:${(iosense.address() as { port: number }).port}`;
  });
});

describe('configuration', () => {
  test('a bad setting stops startup with the variable named', () => {
    expect(() => loadServerConfig({ PORT: 'abc' })).toThrow(/PORT/);
    expect(() => loadServerConfig({ NODE_ENV: 'production', CORS_ORIGINS: '*' })).toThrow(/CORS_ORIGINS/);
    expect(() => loadServerConfig({ NODE_ENV: 'production', AUTH_DISABLED: 'true' })).toThrow(/AUTH_DISABLED/);
    expect(() => loadServerConfig({ SESSION_SECRET: 'short' })).toThrow(/SESSION_SECRET/);
    expect(loadServerConfig({ SESSION_SECRET: '' }).SESSION_SECRET).toBeUndefined();
  });

  test('CORS_ORIGINS is a comma-separated list', () => {
    expect(loadServerConfig({ CORS_ORIGINS: 'https://a.com, https://b.com' }).CORS_ORIGINS).toEqual(['https://a.com', 'https://b.com']);
  });
});
