const ALLOWED_CAMPUSES = {
  "ACHIEVERS UNIVERSITY • OWO": "achievers",
  "AAUA • AKUNGBA": "aaua"
};

const ACHIEVERS_HALL_LIST = [
  "Senator Bode Olajumoke Hall",
  "Lady Babade Adelami Hall",
  "Olutoyin Olakunrin Hall",
  "Atiku Hall"
];

function arrayToObj(arr) {
  const obj = {};
  if (!Array.isArray(arr)) return obj;
  for (let i = 0; i < arr.length; i += 2) {
    obj[arr[i]] = Number(arr[i + 1] || 0);
  }
  return obj;
}

async function upstashPipeline(commands) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("Missing Redis env vars");

  const res = await fetch(`${url}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(commands)
  });

  if (!res.ok) throw new Error(`Upstash error: ${res.status}`);
  return res.json();
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const campusRaw = String(req.query.campus || "").trim().toUpperCase();
    const campusSlug = ALLOWED_CAMPUSES[campusRaw];

    if (!campusSlug) {
      return res.status(200).json({
        supported: false,
        totalReceipts: 0,
        halls: [],
        personas: {}
      });
    }

    const results = await upstashPipeline([
      ["GET", `campus:${campusSlug}:total`],
      ["HGETALL", `campus:${campusSlug}:halls`],
      ["HGETALL", `campus:${campusSlug}:personas`]
    ]);

    const totalReceipts = Number(results?.[0]?.result || 0);
    const hallMap = arrayToObj(results?.[1]?.result);
    const personaMap = arrayToObj(results?.[2]?.result);

    const halls = campusSlug === "achievers"
      ? ACHIEVERS_HALL_LIST.map((name) => ({
          name,
          count: hallMap[name] || 0
        })).sort((a, b) => b.count - a.count)
      : [];

    res.setHeader("Cache-Control", "s-maxage=10, stale-while-revalidate=30");
    return res.status(200).json({
      supported: true,
      hasPresetHalls: campusSlug === "achievers",
      campus: campusSlug,
      totalReceipts,
      halls,
      personas: personaMap
    });
  } catch (err) {
    return res.status(500).json({ error: "Stats unavailable" });
  }
}
