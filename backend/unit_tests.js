const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://mock.supabase.co';
process.env.SUPABASE_KEY = process.env.SUPABASE_KEY || 'mock-supabase-key-for-unit-tests';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-secret-key-min-32-chars!!';

const { createApp, sanitizeStateFilter } = require('./index');

function createMockSupabase() {
  const users = [];
  let nextUserId = 1;
  const schemes = [
    { id: 1, scheme_name: 'PMFBY', description: 'Crop insurance', state: 'All India', image_url: '', links: 'https://pmfby.gov.in' },
    { id: 2, scheme_name: 'State Subsidy', description: 'State help', state: 'Punjab', image_url: '', links: 'https://punjab.gov.in' },
  ];
  const helpdesk = [
    { id: 1, title: 'Helpline', description: 'Call Kisan Center', phone: '1800-180-1551', email: 'help@kisan.gov.in', links: 'https://mkisan.gov.in', state: 'All India' },
  ];

  return {
    users,
    lastOrFilter: null,
    from(table) {
      const self = this;
      const state = { table, filters: [], op: 'select', insertPayload: null, columns: null };
      const builder = {
        select(cols) {
          if (typeof cols === 'string' && cols.trim() !== '*') {
            state.columns = cols.split(',').map(c => c.trim());
          }
          return builder;
        },
        limit() { return builder; },
        or(expr) { self.lastOrFilter = expr; state.orExpr = expr; return builder; },
        eq(col, val) { state.filters.push({ col, val }); return builder; },
        insert(rows) { state.op = 'insert'; state.insertPayload = rows; return builder; },
        async single() {
          if (state.table === 'users' && state.op === 'insert') {
            const row = state.insertPayload[0];
            if (users.some(u => u.email === row.email)) {
              return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
            }
            const created = { id: nextUserId++, ...row };
            users.push(created);
            return { data: created, error: null };
          }
          if (state.table === 'users') {
            const match = users.find(u => state.filters.every(f => u[f.col] === f.val));
            if (!match) return { data: null, error: { message: 'Row not found' } };
            if (Array.isArray(state.columns)) {
              const projected = {};
              for (const c of state.columns) projected[c] = match[c];
              return { data: projected, error: null };
            }
            return { data: { ...match }, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve, reject) {
          if (state.table === 'schemes') {
            return Promise.resolve({ data: schemes, error: null }).then(resolve, reject);
          }
          if (state.table === 'helpdesk') {
            return Promise.resolve({ data: helpdesk, error: null }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
      };
      return builder;
    },
  };
}

describe('AgroInOne Backend Offline Unit Suite', () => {
  let server;
  let baseUrl;
  let mockDb;
  let mlMode = 'ok';

  before(async () => {
    mockDb = createMockSupabase();
    const mockMl = {
      async post(url) {
        if (mlMode === 'timeout') {
          const err = new Error('timeout of 25000ms exceeded');
          err.code = 'ECONNABORTED';
          throw err;
        }
        return {
          data: {
            recommended_crop: url.endsWith('/recommend') ? 'Chickpea' : 'Rice',
            mode: 'two_stage',
            confidence: 0.92,
            yield_tonnes_per_hectare: 3.9,
            production_tonnes: 39.0,
            yield_unit: 'tonnes/ha',
          },
        };
      },
    };

    const app = createApp({
      supabaseClient: mockDb,
      mlClient: mockMl,
      authRateLimitMax: 5,
      predictRateLimitMax: 20,
    });

    server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
  });

  it('sets Helmet security headers and responds to /api/health', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const body = await res.json();
    assert.equal(body.status, 'ok');
  });

  it('sanitizes PostgREST filter characters in /api/schemes?state=', async () => {
    assert.equal(sanitizeStateFilter('Punjab,id.eq.1()'), 'punjabideq1');
    const bad = await fetch(`${baseUrl}/api/schemes?state=${encodeURIComponent('***()')}`);
    assert.equal(bad.status, 400);

    const ok = await fetch(`${baseUrl}/api/schemes?state=${encodeURIComponent('Punjab,evil.eq.1')}`);
    assert.equal(ok.status, 200);
    assert.equal(mockDb.lastOrFilter, 'state.ilike.punjabevileq1,state.ilike.all india');
  });

  it('returns districts_by_state on /api/predict/options', async () => {
    const res = await fetch(`${baseUrl}/api/predict/options`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.state) && body.state.length > 0);
    assert.ok(Array.isArray(body.districts_by_state?.Punjab));
    assert.ok(body.districts_by_state.Punjab.includes('Ludhiana'));
  });

  it('proxies /api/predict/crop and returns 504 on ML timeout', async () => {
    mlMode = 'ok';
    const res = await fetch(`${baseUrl}/api/predict/crop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ area: 10 }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.recommended_crop, 'Rice');

    mlMode = 'timeout';
    const timedOut = await fetch(`${baseUrl}/api/predict/crop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ area: 10 }),
    });
    assert.equal(timedOut.status, 504);
    mlMode = 'ok';
  });

  it('enforces auth validation, /api/me fresh DB lookup, and rate limiting', async () => {
    // Missing name rejected
    const missingName = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'unit@example.com', password: 'Password123!' }),
    });
    assert.equal(missingName.status, 400);

    // Valid register
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Unit Farmer', email: 'unit@example.com', password: 'Password123!' }),
    });
    assert.equal(reg.status, 200);
    const regData = await reg.json();
    assert.ok(regData.token);

    // /api/me returns fresh DB record without stale iat/exp
    const me = await fetch(`${baseUrl}/api/me`, {
      headers: { Authorization: `Bearer ${regData.token}` },
    });
    assert.equal(me.status, 200);
    const meData = await me.json();
    assert.equal(meData.user.email, 'unit@example.com');
    assert.equal(meData.user.iat, undefined);
    assert.equal(meData.user.password, undefined);

    // Expired token returns TOKEN_EXPIRED
    const expiredToken = jwt.sign({ id: 1, email: 'unit@example.com' }, process.env.JWT_SECRET, { expiresIn: '-5m' });
    const expiredRes = await fetch(`${baseUrl}/api/auth/profile`, {
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    assert.equal(expiredRes.status, 401);
    const expBody = await expiredRes.json();
    assert.equal(expBody.code, 'TOKEN_EXPIRED');

    // Rate limit triggers 429 after 5 auth hits
    for (let i = 0; i < 4; i++) {
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'unit@example.com', password: 'WrongPassword1!' }),
      });
    }
    const limited = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'unit@example.com', password: 'WrongPassword1!' }),
    });
    assert.equal(limited.status, 429);
  });
});
