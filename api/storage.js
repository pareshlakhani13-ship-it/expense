const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const COLLECTION_NAME = 'rojmel_store';

function getMongoUri() {
  return process.env.MONGO_URI || process.env.MONGODB_URI || '';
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
    const client = new MongoClient(uri);
    globalThis._mongoClientPromise = client.connect();
  }
  const client = await globalThis._mongoClientPromise;
  const dbName = getDbNameFromUri(uri);
  return client.db(dbName).collection(COLLECTION_NAME);
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  const uri = getMongoUri();
  if (!uri) {
    return res.status(503).json({
      ok: false,
      configured: false,
      error: 'MONGO_URI is not set in Vercel Environment Variables.',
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
      if (docs.length === 0) {
        try {
          const seedPath = path.join(process.cwd(), 'seed_data.json');
          if (fs.existsSync(seedPath)) {
            const seedJson = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
            const seedData = seedJson && seedJson.data ? seedJson.data : {};
            const ops = [];
            for (const [k, v] of Object.entries(seedData)) {
              const strVal = typeof v === 'string' ? v : JSON.stringify(v);
              data[k] = strVal;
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
          }
        } catch (seedErr) {}
      } else {
        for (const doc of docs) {
          data[doc._id] = doc.value;
        }
      }
      return res.status(200).json({ ok: true, configured: true, data });
    }

    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};

      if (body.bulk && typeof body.bulk === 'object') {
        const ops = [];
        for (const [k, v] of Object.entries(body.bulk)) {
          if (!k) continue;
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
