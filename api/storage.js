const HASH_KEY = 'rojmel_store';

function getRedisConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

async function redisCmd(cfg, commandArray) {
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commandArray),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Redis error ${res.status}: ${text}`);
  }
  return res.json();
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const cfg = getRedisConfig();
  if (!cfg) {
    return res.status(503).json({
      ok: false,
      configured: false,
      error: 'Database not connected. Add Upstash Redis in Vercel Storage.',
    });
  }

  try {
    if (req.method === 'GET') {
      const { key } = req.query || {};
      if (key) {
        const out = await redisCmd(cfg, ['HGET', HASH_KEY, String(key)]);
        return res.status(200).json({ ok: true, configured: true, value: out.result ?? null });
      }
      const out = await redisCmd(cfg, ['HGETALL', HASH_KEY]);
      const data = {};
      const arr = out.result;
      if (Array.isArray(arr)) {
        for (let i = 0; i < arr.length; i += 2) {
          data[arr[i]] = arr[i + 1];
        }
      } else if (arr && typeof arr === 'object') {
        Object.assign(data, arr);
      }
      return res.status(200).json({ ok: true, configured: true, data });
    }

    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
      if (body.bulk && typeof body.bulk === 'object') {
        const args = ['HSET', HASH_KEY];
        for (const [k, v] of Object.entries(body.bulk)) {
          if (!k) continue;
          args.push(String(k), typeof v === 'string' ? v : JSON.stringify(v));
        }
        if (args.length > 2) {
          await redisCmd(cfg, args);
        }
        return res.status(200).json({ ok: true, configured: true });
      }

      const { key, value } = body;
      if (!key) return res.status(400).json({ ok: false, error: 'Missing key' });
      const strVal = typeof value === 'string' ? value : JSON.stringify(value);
      await redisCmd(cfg, ['HSET', HASH_KEY, String(key), strVal]);
      return res.status(200).json({ ok: true, configured: true });
    }

    if (req.method === 'DELETE') {
      const { key } = req.query || {};
      if (!key) return res.status(400).json({ ok: false, error: 'Missing key' });
      await redisCmd(cfg, ['HDEL', HASH_KEY, String(key)]);
      return res.status(200).json({ ok: true, configured: true });
    }

    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ ok: false, configured: true, error: err.message });
  }
}
