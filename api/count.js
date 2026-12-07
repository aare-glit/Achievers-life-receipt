const ALLOWED_CAMPUSES = {
  "ACHIEVERS UNIVERSITY • OWO": "achievers",
  "AAUA • AKUNGBA": "aaua"
};

const ALLOWED_HALLS = {
  "Senator Bode Olajumoke Hall": "bode",
  "Lady Babade Adelami Hall": "adelami",
  "Olutoyin Olakunrin Hall": "olakunrin",
  "Atiku Hall": "atiku"
};

const ALLOWED_PERSONAS = [
  "CHIEF OF MANAGE AM",
  "CAMPUS CRUISE MINISTER",
  "PROFESSOR OF SOMEHOW",
  "GOD ABEG",
  "WHITE COAT SURVIVOR",
  "6-MAN ROOM SURVIVORS",
  "MENACE COMMITTEE",
  "NO SLEEP SYNDICATE",
  "GROUP PROJECT GHOSTS",
  "UNPAID DETECTIVE",
  "HD MIXED SIGNALS",
  "EMOTIONAL TAXPAYER",
  "SOFT LIFE IN PROGRESS"
];

const ALLOWED_VIBES = [
  "STILL STANDING",
  "WE MOVE",
  "GOD DID",
  "NEVER AGAIN",
  "SOFT LIFE LOADING"
];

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
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const campusRaw = String(body.campus || "").trim().toUpperCase();
    const hallRaw = String(body.hall || "").trim();
    const personaRaw = String(body.persona || "").trim().toUpperCase();
    const vibeRaw = String(body.vibe || "").trim().toUpperCase();

    const campusSlug = ALLOWED_CAMPUSES[campusRaw];
    if (!campusSlug) {
      return res.status(400).json({ error: "Campus not eligible for public board" });
    }

    if (!ALLOWED_PERSONAS.includes(personaRaw) || !ALLOWED_VIBES.includes(vibeRaw)) {
      return res.status(400).json({ error: "Invalid preset selection" });
    }

    // Strict allow-list check for hall (ignore custom/free-text halls)
    const hallSlug = campusSlug === "achievers" ? (ALLOWED_HALLS[hallRaw] || null) : null;

    // Basic IP rate limit: max 5 count submissions per IP per hour
    const forwarded = req.headers["x-forwarded-for"];
    const ip = (Array.isArray(forwarded) ? forwarded[0] : (forwarded || "unknown")).split(",")[0].trim();
    const rateKey = `rl:${ip}`;

    const rateCheck = await upstashPipeline([
      ["INCR", rateKey],
      ["EXPIRE", rateKey, 3600, "NX"]
    ]);
    const currentHits = rateCheck?.[0]?.result || 1;
    if (currentHits > 5) {
      return res.status(429).json({ error: "Too many requests" });
    }

    // Increment allow-listed counters only
    const pipeline = [
      ["INCR", `campus:${campusSlug}:total`],
      ["HINCRBY", `campus:${campusSlug}:personas`, personaRaw, 1],
      ["HINCRBY", `campus:${campusSlug}:vibes`, vibeRaw, 1]
    ];

    if (hallSlug) {
      pipeline.push(["HINCRBY", `campus:${campusSlug}:halls`, hallRaw, 1]);
    }

    const results = await upstashPipeline(pipeline);
    const idNumber = Number(results?.[0]?.result || 1);

    return res.status(200).json({
      idNumber,
      formattedId: `2026/${String(idNumber).padStart(4, "0")}`,
      campus: campusSlug
    });
  } catch (err) {
    return res.status(500).json({ error: "Counter unavailable" });
  }
}
