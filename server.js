import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { createPostPlaceService } from "./lib/post-place-service.js";
import { createGeocodeService } from "./lib/geocode-service.js";
import { createMysteryChallengeService } from "./lib/mystery-challenge-service.js";
import { createGeminiPlaceFilter } from "./lib/gemini-place-filter.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

export function createApp(serviceOptions = {}) {
  const app = express();
  const geminiPlaceFilter = serviceOptions.geminiPlaceFilter || createGeminiPlaceFilter({
    ...(serviceOptions.geminiFilterOptions || {}),
    ...(serviceOptions.fetchImpl ? { fetchImpl: serviceOptions.fetchImpl } : {}),
  });
  const mysteryChallengeService = serviceOptions.mysteryChallengeService || createMysteryChallengeService({
    rootDir: __dirname,
    geminiPlaceFilter,
    ...(serviceOptions.mysteryChallengeOptions || {}),
    ...(serviceOptions.fetchImpl ? { fetchImpl: serviceOptions.fetchImpl } : {}),
  });
  const postPlaceService = serviceOptions.postPlaceService || createPostPlaceService({
    rootDir: __dirname,
    mysteryChallengeService,
    ...serviceOptions,
  });
  const geocodeService = serviceOptions.geocodeService || createGeocodeService(serviceOptions.geocodeOptions);

  app.use(express.json({ limit: "2mb" }));

  // Geocode Egyptian street/landmark address for Add Place map
  app.get("/api/geocode", async (req, res) => {
    try {
      const address = String(req.query.address || "");
      const area = String(req.query.area || "");
      const governorate = String(req.query.governorate || "");
      const bbox = req.query.bbox ? String(req.query.bbox) : null;
      const anchorLat = req.query.lat !== undefined ? Number(req.query.lat) : NaN;
      const anchorLng = req.query.lng !== undefined ? Number(req.query.lng) : NaN;

      const result = await geocodeService.geocodeAddress({
        address,
        area,
        governorate,
        bbox,
        anchorLat,
        anchorLng,
      });
      res.setHeader("Cache-Control", "no-store");
      res.status(result.status || 200).json(result);
    } catch {
      res.status(502).json({
        ok: false,
        found: false,
        message: "تعذر الاتصال بخدمة الخرائط حاليًا. تقدر تحرك الخريطة وتضع الدبوس يدويًا.",
      });
    }
  });

  // Authoritative Place Search API (Local Index + Curated Places + Active Community Places)
  app.get("/api/places/search", async (req, res) => {
    try {
      const q = String(req.query.q || "").trim();
      const limit = Math.max(1, Math.min(30, Number(req.query.limit) || 10));
      const places = await postPlaceService.searchRealPlaces(q, limit);
      res.setHeader("Cache-Control", "no-store");
      res.json({ ok: true, places });
    } catch (err) {
      res.status(500).json({ ok: false, places: [], message: err?.message || "تعذر البحث عن الأماكن حاليًا." });
    }
  });

  // Authoritative Duplicate Place Check API (Tiles + Curated + Active Community Places)
  app.post("/api/places/check-duplicate", async (req, res) => {
    try {
      const result = await postPlaceService.checkDuplicatePlace(req.body || {});
      res.setHeader("Cache-Control", "no-store");
      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        isDuplicate: false,
        match: null,
        message: err?.message || "تعذر التحقق من تكرار المكان حاليًا.",
      });
    }
  });

  // Authoritative Post Publish & Verified-Place XP Endpoint
  app.post("/api/posts/publish", async (req, res) => {
    try {
      const authHeader = String(req.headers.authorization || "");
      const token = authHeader.replace(/^Bearer\s+/i, "").trim();
      const result = await postPlaceService.publishPost({
        accessToken: token,
        body: req.body || {},
      });
      res.setHeader("Cache-Control", "no-store");
      res.status(result.status).json(result.body);
    } catch (err) {
      res.status(500).json({
        ok: false,
        xpAwarded: 0,
        message: err?.message || "حدث خطأ غير متوقع أثناء نشر المنشور.",
      });
    }
  });

  // Dynamic Verified Mystery Challenges API (OpenStreetMap + Curated + 1% Repeat Probability)
  app.get("/api/challenges/state", async (req, res) => {
    try {
      const authHeader = String(req.headers.authorization || "");
      const token = authHeader.replace(/^Bearer\s+/i, "").trim();
      const result = await mysteryChallengeService.getChallengeState({ accessToken: token });
      res.setHeader("Cache-Control", "no-store");
      res.status(result.status).json(result.body);
    } catch (err) {
      res.status(500).json({
        authenticated: false,
        can_activate: false,
        message: err?.message || "تعذر تحميل حالة التحديات حاليًا.",
      });
    }
  });

  app.post("/api/challenges/activate", async (req, res) => {
    try {
      const authHeader = String(req.headers.authorization || "");
      const token = authHeader.replace(/^Bearer\s+/i, "").trim();
      const result = await mysteryChallengeService.activateBatch({
        accessToken: token,
        lat: req.body?.lat,
        lng: req.body?.lng,
      });
      res.setHeader("Cache-Control", "no-store");
      res.status(result.status).json(result.body);
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err?.message || "تعذر تفعيل التحدي حاليًا.",
      });
    }
  });

  app.post("/api/challenges/choose", async (req, res) => {
    try {
      const authHeader = String(req.headers.authorization || "");
      const token = authHeader.replace(/^Bearer\s+/i, "").trim();
      const result = await mysteryChallengeService.chooseChallenge({
        accessToken: token,
        batchId: req.body?.batchId,
        challengeId: req.body?.challengeId,
      });
      res.setHeader("Cache-Control", "no-store");
      res.status(result.status).json(result.body);
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err?.message || "تعذر اختيار المكان حاليًا.",
      });
    }
  });

  // Gemini 2.5 Flash Outing Quality Filter API (excludes residential roundabouts & non-outing services)
  app.post("/api/places/filter-outing", async (req, res) => {
    try {
      const rawPlaces = req.body?.places;
      if (!Array.isArray(rawPlaces)) {
        return res.status(400).json({
          ok: false,
          error: "places array is required.",
        });
      }
      const places = rawPlaces.slice(0, 250);
      const result = await geminiPlaceFilter.filterOutingPlaces(places);
      res.setHeader("Cache-Control", "no-store");
      res.json({
        ok: true,
        model: result.model,
        approvedIds: result.approvedIds,
        cachedCount: result.cachedCount,
        evaluatedCount: result.evaluatedCount,
      });
    } catch (err) {
      const status = Number(err?.status) >= 400 && Number(err?.status) < 600 ? Number(err.status) : 502;
      res.setHeader("Cache-Control", "no-store");
      res.status(status).json({
        ok: false,
        error: err?.message || "تعذر تشغيل فلترة Gemini للأماكن حاليًا.",
      });
    }
  });

  // Serve only the static web asset directories and HTML pages
  app.use("/css", express.static(path.join(__dirname, "css")));
  app.use("/js", express.static(path.join(__dirname, "js")));
  app.use("/img", express.static(path.join(__dirname, "img")));
  app.use("/assets", express.static(path.join(__dirname, "public", "assets")));
  app.use("/pages", express.static(path.join(__dirname, "pages")));
  app.use(
    "/data",
    express.static(path.join(__dirname, "data"), {
      setHeaders: (res, filePath) => {
        if (filePath.includes(`${path.sep}local${path.sep}tiles${path.sep}`)) {
          res.setHeader("Cache-Control", "public, max-age=3600");
        } else {
          res.setHeader("Cache-Control", "no-store");
        }
      },
    }),
  );

  app.get(["/", "/index.html"], (_req, res) => {
    res.sendFile(path.join(__dirname, "index.html"));
  });

  app.get(["/main.html", "/main"], (_req, res) => {
    res.sendFile(path.join(__dirname, "main.html"));
  });

  app.get(["/outing.html", "/outing"], (_req, res) => {
    res.sendFile(path.join(__dirname, "outing.html"));
  });

  app.get(["/add.html", "/add"], (_req, res) => {
    res.sendFile(path.join(__dirname, "add.html"));
  });

  app.get(["/reports.html", "/reports"], (_req, res) => {
    res.sendFile(path.join(__dirname, "reports.html"));
  });

  app.get(["/dashboard.html", "/dashboard"], (_req, res) => {
    res.sendFile(path.join(__dirname, "dashboard.html"));
  });

  app.get(["/track.html", "/track"], (_req, res) => {
    res.sendFile(path.join(__dirname, "track.html"));
  });

  app.get(["/about.html", "/about"], (_req, res) => {
    res.sendFile(path.join(__dirname, "about.html"));
  });

  app.get(["/community.html", "/community"], (_req, res) => {
    res.sendFile(path.join(__dirname, "community.html"));
  });

  app.get(["/post.html", "/post"], (_req, res) => {
    res.sendFile(path.join(__dirname, "post.html"));
  });

  app.get(["/profile.html", "/profile"], (_req, res) => {
    res.sendFile(path.join(__dirname, "profile.html"));
  });

  app.get(["/challenges.html", "/challenges"], (_req, res) => {
    res.sendFile(path.join(__dirname, "challenges.html"));
  });

  app.get(["/search.html", "/search"], (_req, res) => {
    res.sendFile(path.join(__dirname, "search.html"));
  });

  app.get(["/privacy.html", "/privacy"], (_req, res) => {
    res.sendFile(path.join(__dirname, "privacy.html"));
  });

  app.get("/sw.js", (_req, res) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Service-Worker-Allowed", "/");
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.sendFile(path.join(__dirname, "sw.js"));
  });

  app.get("/manifest.webmanifest", (_req, res) => {
    res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.sendFile(path.join(__dirname, "manifest.webmanifest"));
  });

  app.get(/.*/, (_req, res) => {
    res.sendFile(path.join(__dirname, "index.html"));
  });

  return app;
}

const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMainModule) {
  const app = createApp();
  app.listen(PORT, HOST, () => {
    console.log(`Server running at http://${HOST}:${PORT}`);
  });
}
