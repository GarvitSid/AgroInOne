require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const fs = require('fs');
const path = require('path');
const axios = require('axios');

// Critical environment variable audit & validation
const REQUIRED_ENV_VARS = ['SUPABASE_URL', 'SUPABASE_KEY', 'JWT_SECRET'];
const missingVars = REQUIRED_ENV_VARS.filter(v => !process.env[v] || process.env[v].trim() === '');

if (missingVars.length > 0) {
  console.error(`\n❌ FATAL CONFIGURATION ERROR: Missing required environment variable(s): ${missingVars.join(', ')}`);
  console.error(`   Please check your .env file or deployment secret configuration.\n`);
  process.exit(1);
}

const DATA_PATH = path.join(__dirname, 'data');

function loadJson(filename) {
  try {
    const full = path.join(DATA_PATH, filename);
    return JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch (e) {
    console.error('Failed to load', filename, e.message);
    return {};
  }
}

function loadJsonArray(filename) {
  const data = loadJson(filename);
  return Array.isArray(data) ? data : [];
}

function normalizeSchemeKeyPart(val) {
  return String(val || '')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function sanitizeStateFilter(raw) {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9\s&-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const { supabase: defaultSupabase, seedSchemes, seedHelpdesk } = require('./db');
const { createAuthRouter, authMiddleware, fetchFreshProfile } = require('./auth');

const ML_PROXY_TIMEOUT_MS = Number(process.env.ML_TIMEOUT_MS) || 25000;

function createApp({
  supabaseClient = defaultSupabase,
  mlClient = axios,
  authRateLimitMax = 30,
  predictRateLimitMax = 60,
} = {}) {
  const app = express();

  app.use(helmet({ contentSecurityPolicy: false }));

  const allowedOrigins = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map(o => o.trim())
    .filter(Boolean);
  app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : undefined));
  app.use(express.json({ limit: '100kb' }));

  const FRONTEND_BUILD_PATH = path.join(__dirname, '..', 'frontend', 'dist');
  app.use(express.static(FRONTEND_BUILD_PATH));

  const schemesData = loadJsonArray('govt_schemes.json');
  const schemesByKey = new Map();
  const schemesByName = new Map();
  for (const item of schemesData) {
    const nameKey = normalizeSchemeKeyPart(item.Scheme_Name);
    const stateKey = normalizeSchemeKeyPart(item.State);
    if (nameKey && !schemesByKey.has(`${nameKey}||${stateKey}`)) {
      schemesByKey.set(`${nameKey}||${stateKey}`, item);
    }
    if (nameKey && !schemesByName.has(nameKey)) {
      schemesByName.set(nameKey, item);
    }
  }

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: authRateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again later.' },
  });

  const predictLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: predictRateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Prediction rate limit exceeded. Please wait a minute and retry.' },
  });

  app.use('/api/auth', createAuthRouter(supabaseClient, { authLimiter }));

  app.get('/api/schemes', async (req, res) => {
    const rawState = (req.query.state || '').toString().trim();
    const state = sanitizeStateFilter(rawState);

    if (rawState && !state) {
      return res.status(400).json({ error: 'Invalid state filter parameter' });
    }

    let query = supabaseClient.from('schemes').select('*');

    if (state && state !== 'all india') {
      query = query.or(`state.ilike.${state},state.ilike.all india`);
    }

    const { data, error } = await query;
    if (error) return res.status(500).json({ error: 'Database error' });

    const formatted = (data || []).map((r) => {
      const nameKey = normalizeSchemeKeyPart(r.scheme_name);
      const stateKey = normalizeSchemeKeyPart(r.state);
      const jsonMatch =
        schemesByKey.get(`${nameKey}||${stateKey}`) ||
        schemesByName.get(nameKey);

      return {
        Scheme_Name: jsonMatch?.Scheme_Name || r.scheme_name,
        Description: jsonMatch?.Description || r.description,
        Eligibility_Criteria:
          (r.eligibility_criteria && String(r.eligibility_criteria).trim()) ||
          jsonMatch?.Eligibility_Criteria ||
          jsonMatch?.Eligibilty_criteria ||
          '',
        State: jsonMatch?.State || r.state,
        Image: r.image_url || jsonMatch?.Image || '',
        Links: r.links || jsonMatch?.Links || '',
      };
    });
    res.json(formatted);
  });

  app.get('/api/helpdesk', async (req, res) => {
    const { data, error } = await supabaseClient.from('helpdesk').select('*');
    if (error) return res.status(500).json({ error: 'Database error' });

    const formatted = (data || []).map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      contact: { phone: r.phone, email: r.email },
      links: r.links,
      state: r.state,
    }));
    res.json(formatted);
  });

  app.get('/api/predict/options', (req, res) => {
    res.json({
      state: loadJson('state.json'),
      district: loadJson('district.json'),
      districts_by_state: loadJson('districts_by_state.json'),
      crop: loadJson('crop.json'),
      season: loadJson('season.json'),
    });
  });

  const ML_SERVER = process.env.ML_SERVER_URL || 'http://localhost:5001';

  async function proxyMlPost(endpoint, payload, res, fallbackLabel) {
    try {
      const targetUrl = `${ML_SERVER}${endpoint}`;
      const isLocalTarget = /^https?:\/\/(localhost|127\.0\.0\.1|ml)(:\d+)?(\/|$)/i.test(targetUrl);
      const resp = await mlClient.post(targetUrl, payload, {
        headers: { 'Content-Type': 'application/json' },
        timeout: ML_PROXY_TIMEOUT_MS,
        ...(isLocalTarget ? { proxy: false } : {}),
      });
      res.json(resp.data);
    } catch (err) {
      console.error(`Error proxying ${endpoint}:`, err.message);
      if (err.code === 'ECONNABORTED' || /timeout/i.test(err.message || '')) {
        return res.status(504).json({
          error: 'ML service timed out while waking up or running inference. Please retry shortly.',
        });
      }
      const status = err.response ? err.response.status : 502;
      const data = err.response ? err.response.data : { error: fallbackLabel, details: err.message };
      res.status(status).json(data);
    }
  }

  app.post('/api/predict/crop', predictLimiter, (req, res) =>
    proxyMlPost('/predict/crop', req.body, res, 'prediction error')
  );

  app.post('/api/predict/recommend', predictLimiter, (req, res) =>
    proxyMlPost('/predict/recommend', req.body, res, 'recommendation error')
  );

  // Fresh profile lookup aligned with /api/auth/profile
  app.get('/api/me', authMiddleware, async (req, res) => {
    try {
      const { userRecord, error } = await fetchFreshProfile(supabaseClient, req.user.id);
      if (error || !userRecord) {
        return res.status(404).json({ error: 'User profile not found' });
      }
      res.json({ user: userRecord });
    } catch (err) {
      console.error('/api/me profile retrieval error:', err.message);
      res.status(500).json({ error: 'Failed to retrieve profile' });
    }
  });

  app.get('/health', (req, res) => res.json({ status: 'ok', service: 'backend' }));
  app.get('/api/health', (req, res) => res.json({ status: 'ok', service: 'backend' }));

  app.get('*', (req, res) => {
    const indexPath = path.join(FRONTEND_BUILD_PATH, 'index.html');
    if (fs.existsSync(indexPath)) {
      res.sendFile(indexPath);
    } else {
      res.status(404).json({ error: 'Frontend build files not found' });
    }
  });

  return app;
}

async function bootDatabase(retries = 3, delay = 2000) {
  const schemesData = loadJsonArray('govt_schemes.json');
  const helpdeskData = loadJsonArray('helpdesk_data.json');

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      console.log(`Checking database seeds (attempt ${attempt}/${retries})...`);
      await seedSchemes(schemesData);
      await seedHelpdesk(helpdeskData);
      console.log("Database check complete!");
      return;
    } catch (err) {
      console.error(`Database seeding attempt ${attempt} failed:`, err.message || err);
      if (attempt < retries) {
        console.log(`Retrying in ${delay / 1000}s...`);
        await new Promise((res) => setTimeout(res, delay));
      } else {
        console.warn("Database seeding could not complete; running with current state.");
      }
    }
  }
}

if (require.main === module) {
  const app = createApp();
  bootDatabase();
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => console.log(`Backend server running on http://localhost:${PORT}`));
}

module.exports = { createApp, bootDatabase, sanitizeStateFilter };
