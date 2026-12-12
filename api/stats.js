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
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  try {
    const campusSlug = normalizeCampusSlug(req.query?.campus);
    if (!campusSlug) {
      return res.status(200).json({
        supported: false,
        hasPresetHalls: false,
        totalReceipts: 0,
        halls: [],
        personas: {},
        recent: []
      });
    }

    const [totalRaw, hallHash, personaHash, rawRecent] = await Promise.all([
      redis.get(`campus:${campusSlug}:total`),
      campusSlug === "achievers" ? redis.hgetall(`campus:${campusSlug}:halls`) : Promise.resolve({}),
      redis.hgetall(`campus:${campusSlug}:personas`),
      redis.lrange(`campus:${campusSlug}:recent`, 0, 7)
    ]);

    const totalReceipts = Number(totalRaw || 0);

    const halls = campusSlug === "achievers"
      ? PRESET_HALLS.map((name) => ({
          name,
          count: Number((hallHash && hallHash[name]) || 0)
        })).sort((a, b) => b.count - a.count)
      : [];

    const personas = {};
    if (personaHash && typeof personaHash === "object") {
      for (const [k, v] of Object.entries(personaHash)) {
        personas[k] = Number(v || 0);
      }
    }

    const recent = (rawRecent || [])
      .map((entry) => {
        try {
          return typeof entry === "string" ? JSON.parse(entry) : entry;
        } catch (_) {
          return null;
        }
      })
      .filter(Boolean);

    return res.status(200).json({
      supported: true,
      hasPresetHalls: campusSlug === "achievers",
      totalReceipts,
      halls,
      personas,
      recent
    });
  } catch (err) {
    return res.status(500).json({ error: "Failed to load stats" });
  }
}
