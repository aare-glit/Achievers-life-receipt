import { Redis } from "@upstash/redis";

const redis = Redis.fromEnv();

const PRESET_HALLS = [
  "Senator Bode Olajumoke Hall",
  "Lady Babade Adelami Hall",
  "Olutoyin Olakunrin Hall",
  "Atiku Hall"
];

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
    const { campus, hall, persona, vibe } = req.body || {};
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

    const cleanHallInput = String(hall || "").trim();
    const matchedHall = PRESET_HALLS.find(
      (h) => h.toLowerCase() === cleanHallInput.toLowerCase()
    );

    if (campusSlug === "achievers" && matchedHall) {
      await redis.hincrby(`campus:${campusSlug}:halls`, matchedHall, 1);
    }

    const cleanPersona = String(persona || "CHIEF OF MANAGE AM")
      .trim()
      .toUpperCase()
      .slice(0, 32);
    if (cleanPersona) {
      await redis.hincrby(`campus:${campusSlug}:personas`, cleanPersona, 1);
    }

    const cleanVibe = String(vibe || "STILL STANDING")
      .trim()
      .toUpperCase()
      .slice(0, 24);

    const recentItem = JSON.stringify({
      idNumber,
      hall: matchedHall || "CAMPUS RESIDENT",
      persona: cleanPersona,
      vibe: cleanVibe,
      ts: Date.now()
    });

    await redis.lpush(`campus:${campusSlug}:recent`, recentItem);
    await redis.ltrim(`campus:${campusSlug}:recent`, 0, 9);

    return res.status(200).json({ ok: true, idNumber });
  } catch (err) {
    return res.status(500).json({ error: "Failed to record receipt count" });
  }
}
