import { Redis } from "@upstash/redis";

const redis = Redis.fromEnv();
const CONFESS_KEY = "campus:achievers:confessions";
const BLOCKED_PATTERN = /\b(mr|mrs|miss|dr|prof|lecturer|hod|dean|vc)\b|@|\+?\d{7,}/i;

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(200).end();

  if (req.method === "GET") {
    try {
      const raw = await redis.lrange(CONFESS_KEY, 0, 11);
      const items = (raw || []).map((entry) =>
        typeof entry === "string" ? JSON.parse(entry) : entry
      );
      return res.status(200).json({ confessions: items });
    } catch (err) {
      return res.status(500).json({ error: "Failed to load confessions" });
    }
  }

  if (req.method === "POST") {
    try {
      const { text, hall, tag } = req.body || {};
      const cleanText = String(text || "").trim().replace(/\s+/g, " ");

      if (cleanText.length < 10 || cleanText.length > 180) {
        return res.status(400).json({ error: "Keep it between 10 and 180 characters." });
      }

      if (BLOCKED_PATTERN.test(cleanText)) {
        return res.status(400).json({
          error: "Keep it fun & kind — no real names, titles, handles, or phone numbers."
        });
      }

      const ip = String(req.headers["x-forwarded-for"] || "anon").split(",")[0].trim();
      const rateKey = `confess:rate:${ip}`;
      const hits = await redis.incr(rateKey);
      if (hits === 1) await redis.expire(rateKey, 300);
      if (hits > 4) {
        return res.status(429).json({ error: "Slow down a bit — try again in 5 minutes." });
      }

      const entry = {
        id: Date.now().toString(36),
        text: cleanText,
        hall: String(hall || "ANONYMOUS HALL").slice(0, 40).toUpperCase(),
        tag: String(tag || "2026 TEA").slice(0, 24).toUpperCase(),
        ts: Date.now()
      };

      await redis.lpush(CONFESS_KEY, JSON.stringify(entry));
      await redis.ltrim(CONFESS_KEY, 0, 19);

      return res.status(200).json({ ok: true, entry });
    } catch (err) {
      return res.status(500).json({ error: "Could not post confession" });
    }
  }

  return res.status(405).json({ error: "Method not allowed" });
}
