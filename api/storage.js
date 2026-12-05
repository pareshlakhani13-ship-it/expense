const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const COLLECTION_NAME = 'rojmel_store';
const SEED_MARKER_KEY = '_seed_v1_applied';

let bundledSeed = null;
try {
  bundledSeed = require('../seed_data.json');
} catch (e) {
  bundledSeed = null;
}

function loadSeedData() {
  if (bundledSeed && bundledSeed.data) return bundledSeed.data;
  try {
    const seedPath = path.join(process.cwd(), 'seed_data.json');
    if (fs.existsSync(seedPath)) {
      const parsed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
      if (parsed && parsed.data) return parsed.data;
    }
  } catch (e) {}
  return null;
}

function getMongoUri() {
  const raw =
    process.env.MONGO_URI ||
    process.env.mongo_uri ||
    process.env.MONGODB_URI ||
    process.env.mongodb_uri ||
    process.env.MONGO_URL ||
    process.env.mongo_url ||
    process.env.DATABASE_URL ||
    '';
  if (raw) return raw.trim().replace(/^['"]|['"]$/g, '');

  for (const [k, v] of Object.entries(process.env)) {
    if (k && k.toUpperCase().includes('MONGO') && typeof v === 'string' && v.trim().startsWith('mongodb')) {
      return v.trim().replace(/^['"]|['"]$/g, '');
    }
  }
  return '';
}

function getDbNameFromUri(uri) {
  try {
    const cleaned = uri.replace(/^mongodb(\+srv)?:\/\//, 'http://');
    const pathname = new URL(cleaned).pathname.replace(/^\/+/, '');
    return pathname || 'rojmel';
  } catch (e) {
    return 'rojmel';
  }
}

async function getMongoCollection() {
  const uri = getMongoUri();
  if (!uri) return null;

  if (!globalThis._mongoClientPromise) {
    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
    });
    globalThis._mongoClientPromise = client.connect();
  }
  const client = await globalThis._mongoClientPromise;
  const dbName = getDbNameFromUri(uri);
  return client.db(dbName).collection(COLLECTION_NAME);
}

function isEmptyDayJson(val) {
  if (typeof val !== 'string') return false;
  try {
    const p = JSON.parse(val);
    return Array.isArray(p.income) && p.income.length === 0 && Array.isArray(p.expense) && p.expense.length === 0;
  } catch (e) {
    return false;
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  const uri = getMongoUri();
  if (!uri) {
    const vEnv = process.env.VERCEL_ENV || 'unknown';
    const candidateNames = Object.keys(process.env).filter(
      k => /MONGO|DB|URI|URL/i.test(k) && !k.startsWith('VERCEL_') && !k.startsWith('AWS_')
    );
    return res.status(503).json({
      ok: false,
      configured: false,
      vercelEnv: vEnv,
      foundEnvNames: candidateNames,
      error: `MONGO_URI not found in Vercel "${vEnv}" environment (found matching keys: ${candidateNames.length ? candidateNames.join(', ') : 'none'}). Enable Preview + Production & Redeploy.`,
    });
  }

  try {
    const col = await getMongoCollection();

    if (req.method === 'GET') {
      const { key } = req.query || {};
      if (key) {
        const doc = await col.findOne({ _id: String(key) });
        return res.status(200).json({ ok: true, configured: true, value: doc ? doc.value : null });
      }

      const docs = await col.find({}).toArray();
      const data = {};
      let seedApplied = false;

      for (const doc of docs) {
        if (doc._id === SEED_MARKER_KEY) {
          seedApplied = true;
          continue;
        }
        data[doc._id] = doc.value;
      }

      if (!seedApplied) {
        const seedData = loadSeedData();
        if (seedData) {
          const ops = [];
          for (const [k, v] of Object.entries(seedData)) {
            const strVal = typeof v === 'string' ? v : JSON.stringify(v);
            const existing = data[k];
            const shouldSeed =
              existing === undefined ||
              existing === null ||
              (k.startsWith('khata:day:') && isEmptyDayJson(existing) && !isEmptyDayJson(strVal));

            if (shouldSeed) {
              data[k] = strVal;
              ops.push({
                updateOne: {
                  filter: { _id: String(k) },
                  update: { $set: { value: strVal, updatedAt: new Date() } },
                  upsert: true,
                },
              });
            }
          }
          ops.push({
            updateOne: {
              filter: { _id: SEED_MARKER_KEY },
              update: { $set: { value: 'true', updatedAt: new Date() } },
              upsert: true,
            },
          });
          if (ops.length > 0) {
            await col.bulkWrite(ops);
          }
        }
      }

      return res.status(200).json({ ok: true, configured: true, data });
    }

    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};

      if (body.bulk && typeof body.bulk === 'object') {
        const ops = [];
        for (const [k, v] of Object.entries(body.bulk)) {
          if (!k || k === SEED_MARKER_KEY) continue;
          const strVal = typeof v === 'string' ? v : JSON.stringify(v);
          ops.push({
            updateOne: {
              filter: { _id: String(k) },
              update: { $set: { value: strVal, updatedAt: new Date() } },
              upsert: true,
            },
          });
        }
        if (ops.length > 0) {
          await col.bulkWrite(ops);
        }
        return res.status(200).json({ ok: true, configured: true });
      }

      const { key, value } = body;
      if (!key) return res.status(400).json({ ok: false, error: 'Missing key' });
      const strVal = typeof value === 'string' ? value : JSON.stringify(value);
      await col.updateOne(
        { _id: String(key) },
        { $set: { value: strVal, updatedAt: new Date() } },
        { upsert: true }
      );
      return res.status(200).json({ ok: true, configured: true });
    }

    if (req.method === 'DELETE') {
      const { key } = req.query || {};
      if (!key) return res.status(400).json({ ok: false, error: 'Missing key' });
      await col.deleteOne({ _id: String(key) });
      return res.status(200).json({ ok: true, configured: true });
    }

    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (err) {
    globalThis._mongoClientPromise = null;
    return res.status(500).json({ ok: false, configured: true, error: err.message });
  }
};
