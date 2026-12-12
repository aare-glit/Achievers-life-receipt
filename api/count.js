import { Redis } from "@upstash/redis";

const redis = Redis.fromEnv();

const PRESET_HALLS = [
  "Senator Bode Olajumoke Hall",
  "Lady Babade Adelami Hall",
  "Olutoyin Olakunrin Hall",
  "Atiku Hall"
];

function getWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function normalizeCampusSlug(campusRaw) {
  const upper = String(campusRaw || "").trim().toUpperCase();
  if (upper.includes("ACHIEVERS")) return "achievers";
  if (upper.includes("AAUA")) return "aaua";
  return null;
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const { campus, hall, persona, vibe, archetype, ref } = req.body || {};
    const campusSlug = normalizeCampusSlug(campus);
    if (!campusSlug) {
      return res.status(400).json({ error: "Unsupported campus for stats" });
    }

    const ip = String(req.headers["x-forwarded-for"] || "anon").split(",")[0].trim();
    const rateKey = `count:rate:${campusSlug}:${ip}`;
    const hits = await redis.incr(rateKey);
    if (hits === 1) await redis.expire(rateKey, 3600);
    if (hits > 10) {
      return res.status(429).json({ error: "Rate limit reached for this hour." });
    }

    const idNumber = await redis.incr(`campus:${campusSlug}:total`);
    const weekKey = getWeekKey();

    const cleanHallInput = String(hall || "").trim();
    const matchedHall = PRESET_HALLS.find(
      (h) => h.toLowerCase() === cleanHallInput.toLowerCase()
    );

    if (campusSlug === "achievers" && matchedHall) {
      await Promise.all([
        redis.hincrby(`campus:${campusSlug}:halls`, matchedHall, 1),
        redis.hincrby(`campus:${campusSlug}:week:${weekKey}:halls`, matchedHall, 1),
        redis.expire(`campus:${campusSlug}:week:${weekKey}:halls`, 60 * 60 * 24 * 21)
      ]);
    }

    const cleanPersona = String(persona || "CHIEF OF MANAGE AM")
      .trim()
      .toUpperCase()
      .slice(0, 32);
    if (cleanPersona) {
      await redis.hincrby(`campus:${campusSlug}:personas`, cleanPersona, 1);
    }

    const cleanArchetype = String(archetype || "THE 70% ATTENDANCE SPECIALIST")
      .trim()
      .toUpperCase()
      .slice(0, 48);

    const cleanRef = String(ref || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, 24);
    if (cleanRef) {
      await redis.hincrby(`campus:${campusSlug}:refs`, cleanRef, 1);
    }

    const recentItem = JSON.stringify({
      idNumber,
      hall: matchedHall || "CAMPUS RESIDENT",
      persona: cleanPersona,
      archetype: cleanArchetype,
      vibe: String(vibe || "STILL STANDING").trim().toUpperCase().slice(0, 24),
      ts: Date.now()
    });

    await redis.lpush(`campus:${campusSlug}:recent`, recentItem);
    await redis.ltrim(`campus:${campusSlug}:recent`, 0, 9);

    return res.status(200).json({ ok: true, idNumber, weekKey });
  } catch (err) {
    return res.status(500).json({ error: "Failed to record receipt count" });
  }
}
