import { createGeminiPlaceFilter } from "../../lib/gemini-place-filter.js";

const geminiPlaceFilter = createGeminiPlaceFilter();

async function readJsonBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    return req.body.trim() ? JSON.parse(req.body) : {};
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? JSON.parse(raw) : {};
}

function sendJson(res, status, payload) {
  res.setHeader("Cache-Control", "no-store");
  if (typeof res.status === "function") {
    const chain = res.status(status);
    if (chain && typeof chain.json === "function") {
      return chain.json(payload);
    }
  }
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.end(JSON.stringify(payload));
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Allow", "POST, OPTIONS");
    return sendJson(res, 204, {});
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return sendJson(res, 405, { ok: false, error: "Method not allowed" });
  }

  try {
    const body = await readJsonBody(req);
    const rawPlaces = body?.places;
    if (!Array.isArray(rawPlaces)) {
      return sendJson(res, 400, { ok: false, error: "places array is required." });
    }

    const places = rawPlaces.slice(0, 250);
    const result = await geminiPlaceFilter.filterOutingPlaces(places);
    return sendJson(res, 200, {
      ok: true,
      model: result.model,
      approvedIds: result.approvedIds,
      cachedCount: result.cachedCount,
      evaluatedCount: result.evaluatedCount,
    });
  } catch (err) {
    const status = Number(err?.status) >= 400 && Number(err?.status) < 600 ? Number(err.status) : 502;
    return sendJson(res, status, {
      ok: false,
      error: err?.message || "تعذر تشغيل فلترة Gemini للأماكن حاليًا.",
    });
  }
}
