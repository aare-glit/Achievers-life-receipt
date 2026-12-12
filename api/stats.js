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
        weeklyHalls: [],
        hallOfTheWeek: null,
        topRecruiters: [],
        personas: {},
        recent: []
      });
    }

    const weekKey = getWeekKey();

    const [totalRaw, hallHash, weekHallHash, personaHash, refHash, rawRecent] = await Promise.all([
      redis.get(`campus:${campusSlug}:total`),
      campusSlug === "achievers" ? redis.hgetall(`campus:${campusSlug}:halls`) : Promise.resolve({}),
      campusSlug === "achievers"
        ? redis.hgetall(`campus:${campusSlug}:week:${weekKey}:halls`)
        : Promise.resolve({}),
      redis.hgetall(`campus:${campusSlug}:personas`),
      redis.hgetall(`campus:${campusSlug}:refs`),
      redis.lrange(`campus:${campusSlug}:recent`, 0, 7)
    ]);

    const totalReceipts = Number(totalRaw || 0);

    const halls = campusSlug === "achievers"
      ? PRESET_HALLS.map((name) => ({
          name,
          count: Number((hallHash && hallHash[name]) || 0)
        })).sort((a, b) => b.count - a.count)
      : [];

    const weeklyHalls = campusSlug === "achievers"
      ? PRESET_HALLS.map((name) => ({
          name,
          count: Number((weekHallHash && weekHallHash[name]) || 0)
        })).sort((a, b) => b.count - a.count)
      : [];

    const topWeekly = weeklyHalls[0] && weeklyHalls[0].count > 0 ? weeklyHalls[0] : null;

    const topRecruiters = refHash && typeof refHash === "object"
      ? Object.entries(refHash)
          .map(([code, count]) => ({ code, count: Number(count || 0) }))
          .filter((r) => r.count > 0)
          .sort((a, b) => b.count - a.count)
          .slice(0, 5)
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
      weekKey,
      totalReceipts,
      halls,
      weeklyHalls,
      hallOfTheWeek: topWeekly,
      topRecruiters,
      personas,
      recent
    });
  } catch (err) {
    return res.status(500).json({ error: "Failed to load stats" });
  }
}
