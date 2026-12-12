import { Redis } from "@upstash/redis";

const redis = Redis.fromEnv();
const CONFESS_INDEX_KEY = "campus:achievers:confessions:index";
const CONFESS_ITEM_PREFIX = "campus:achievers:confessions:item:";
const SEVEN_DAYS_SEC = 60 * 60 * 24 * 7;
const BLOCKED_PATTERN = /\b(mr|mrs|miss|dr|prof|lecturer|hod|dean|vc|chapel|church|pastor)\b|@|\+?\d{7,}/i;

async function loadActiveConfessions() {
  const ids = (await redis.lrange(CONFESS_INDEX_KEY, 0, 29)) || [];
  const active = [];
  const liveIds = [];

  for (const id of ids) {
    const raw = await redis.get(`${CONFESS_ITEM_PREFIX}${id}`);
    if (!raw) continue;
    const item = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!item || item.hidden) continue;
    liveIds.push(id);
    active.push(item);
  }

  if (liveIds.length !== ids.length) {
    await redis.del(CONFESS_INDEX_KEY);
    if (liveIds.length > 0) {
      await redis.rpush(CONFESS_INDEX_KEY, ...liveIds);
    }
  }

  return active.slice(0, 12);
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(200).end();

  if (req.method === "GET") {
    try {
      const confessions = await loadActiveConfessions();
      return res.status(200).json({ confessions });
    } catch (err) {
      return res.status(500).json({ error: "Failed to load confessions" });
    }
  }

  if (req.method === "POST") {
    try {
      const body = req.body || {};

      if (body.action === "report") {
        const targetId = String(body.id || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 32);
        if (!targetId) {
          return res.status(400).json({ error: "Invalid confession ID" });
        }

        const key = `${CONFESS_ITEM_PREFIX}${targetId}`;
        const raw = await redis.get(key);
        if (!raw) {
          return res.status(404).json({ error: "Confession expired or not found" });
        }

        const ttl = await redis.ttl(key);
        const item = typeof raw === "string" ? JSON.parse(raw) : raw;
        item.reports = Number(item.reports || 0) + 1;
        if (item.reports >= 3) {
          item.hidden = true;
        }

        const keepSeconds = ttl > 0 ? ttl : SEVEN_DAYS_SEC;
        await redis.set(key, JSON.stringify(item), { ex: keepSeconds });

        return res.status(200).json({ ok: true, hidden: Boolean(item.hidden) });
      }

      const { text, hall, tag } = body;
      const cleanText = String(text || "").trim().replace(/\s+/g, " ");

      if (cleanText.length < 10 || cleanText.length > 180) {
        return res.status(400).json({ error: "Keep it between 10 and 180 characters." });
      }

      if (BLOCKED_PATTERN.test(cleanText)) {
        return res.status(400).json({
          error: "Keep it fun & kind — no real names, titles, handles, phone numbers, or chapel jokes."
        });
      }

      const ip = String(req.headers["x-forwarded-for"] || "anon").split(",")[0].trim();
      const rateKey = `confess:rate:${ip}`;
      const hits = await redis.incr(rateKey);
      if (hits === 1) await redis.expire(rateKey, 300);
      if (hits > 4) {
        return res.status(429).json({ error: "Slow down a bit — try again in 5 minutes." });
      }

      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const entry = {
        id,
        text: cleanText,
        hall: String(hall || "ANONYMOUS HALL").slice(0, 40).toUpperCase(),
        tag: String(tag || "2026 TEA").slice(0, 24).toUpperCase(),
        reports: 0,
        hidden: false,
        ts: Date.now()
      };

      await redis.set(`${CONFESS_ITEM_PREFIX}${id}`, JSON.stringify(entry), { ex: SEVEN_DAYS_SEC });
      await redis.lpush(CONFESS_INDEX_KEY, id);
      await redis.ltrim(CONFESS_INDEX_KEY, 0, 29);

      return res.status(200).json({ ok: true, entry });
    } catch (err) {
      return res.status(500).json({ error: "Could not process confession" });
    }
  }

  return res.status(405).json({ error: "Method not allowed" });
}
