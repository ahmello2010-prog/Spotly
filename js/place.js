/* ===== Spotly — Live Place Details (OSM / Overpass + Leaflet) ===== */
(() => {
  const FAVORITES_KEY = "wtp_favorites";
  const api = window.WTPOverpass;
  const reportsApi = window.WTPReports;

  const els = {
    loading: document.getElementById("detail-loading"),
    error: document.getElementById("detail-error"),
    errorMsg: document.getElementById("detail-error-msg"),
    card: document.getElementById("detail-card"),
  };

  const escapeHtml = (value) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  function loadFavorites() {
    try {
      const raw = localStorage.getItem(FAVORITES_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  }

  function saveFavorites(set) {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify([...set]));
    } catch {
      // Ignore storage errors
    }
  }

  function safeUrl(raw) {
    if (!raw || typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!trimmed || /\s/.test(trimmed) || trimmed.includes("@")) return null;
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed.replace(/^\/+/, "")}`;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
      if (!parsed.hostname || !parsed.hostname.includes(".") || parsed.hostname === "localhost") {
        return null;
      }
      return parsed.href;
    } catch {
      return null;
    }
  }

  function getWebsiteLabel(url) {
    if (!url) return "الموقع الإلكتروني";
    try {
      const host = new URL(url).hostname.toLowerCase();
      if (host.includes("facebook.com") || host.includes("fb.com")) return "صفحة فيسبوك";
      if (host.includes("instagram.com")) return "حساب إنستجرام";
      if (host.includes("tiktok.com")) return "حساب تيك توك";
      if (host.includes("youtube.com") || host.includes("youtu.be")) return "قناة يوتيوب";
      return "الموقع الإلكتروني";
    } catch {
      return "الموقع الإلكتروني";
    }
  }

  function initDetailMap(place, userLocation, catColor) {
    const mapEl = document.getElementById("detail-map");
    if (!mapEl) return;
    if (!window.L || typeof place.lat !== "number" || typeof place.lng !== "number") {
      const searchUrl = safeUrl(
        place.quality?.googleMapsReviewUrl ||
        (api.buildGoogleMapsReviewUrl ? api.buildGoogleMapsReviewUrl(place) : null),
      );
      mapEl.innerHTML = `<p class="detail-map-fallback">${
        place.coordinateNote
          ? escapeHtml(place.coordinateNote)
          : "الخريطة غير متاحة مؤقتًا — يمكنك البحث عن الموقع مباشرة على Google Maps."
      }${
        searchUrl
          ? ` <a href="${escapeHtml(searchUrl)}" target="_blank" rel="noopener noreferrer" style="color:#087a90;font-weight:800;text-decoration:underline">فتح البحث على Google Maps</a>`
          : ""
      }</p>`;
      return;
    }

    const map = window.L.map(mapEl, { scrollWheelZoom: false }).setView(
      [place.lat, place.lng],
      16,
    );
    const streetLayer = window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);
    const satelliteLayer = window.L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      {
        maxZoom: 19,
        attribution: "Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics",
      },
    );

    const toggleBtns = [...document.querySelectorAll("[data-map-mode]")];
    toggleBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-map-mode");
        toggleBtns.forEach((b) => {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-pressed", String(active));
        });
        if (mode === "satellite") {
          if (map.hasLayer(streetLayer)) map.removeLayer(streetLayer);
          if (!map.hasLayer(satelliteLayer)) satelliteLayer.addTo(map);
        } else {
          if (map.hasLayer(satelliteLayer)) map.removeLayer(satelliteLayer);
          if (!map.hasLayer(streetLayer)) streetLayer.addTo(map);
        }
      });
    });

    const bounds = [[place.lat, place.lng]];
    const placeIcon = window.L.divIcon({
      className: "wtp-marker",
      html: `<span class="wtp-marker__pin" style="background:${catColor}"></span>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13],
      popupAnchor: [0, -14],
    });
    window.L.marker([place.lat, place.lng], { icon: placeIcon })
      .addTo(map)
      .bindPopup(`<strong>${escapeHtml(place.name)}</strong>`)
      .openPopup();

    if (
      userLocation &&
      typeof userLocation.lat === "number" &&
      typeof userLocation.lng === "number"
    ) {
      const userIcon = window.L.divIcon({
        className: "wtp-user-marker",
        html: `<span class="wtp-user-dot"></span><span class="wtp-user-pulse"></span>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      window.L.marker([userLocation.lat, userLocation.lng], { icon: userIcon })
        .addTo(map)
        .bindPopup("موقعك الحالي");
      window.L.polyline(
        [
          [userLocation.lat, userLocation.lng],
          [place.lat, place.lng],
        ],
        { color: "#0fb6da", weight: 3, dashArray: "6 8", opacity: 0.85 },
      ).addTo(map);
      bounds.push([userLocation.lat, userLocation.lng]);
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 15 });
    }
  }

  /* ---------- Free GPS-based photos (OSM / Wikidata / Wikimedia Commons) ---------- */
  const PHOTO_MIME_RE = /^image\/(jpeg|png|webp)$/i;
  const COMMONS_API = "https://commons.wikimedia.org/w/api.php";

  function cleanPhotoTitle(raw) {
    return String(raw || "")
      .replace(/^File:/i, "")
      .replace(/\.(jpe?g|png|webp)$/i, "")
      .replace(/_/g, " ")
      .trim();
  }

  function mapCommonsPage(page, place, sourceLabel) {
    const ii = page?.imageinfo?.[0];
    if (!ii || !PHOTO_MIME_RE.test(ii.mime || "")) return null;
    const thumb = safeUrl(ii.thumburl || ii.url);
    const full = safeUrl(ii.url || ii.thumburl);
    const pageUrl = safeUrl(ii.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title || "")}`);
    if (!thumb || !full) return null;
    const coord = page.coordinates?.[0];
    const distKm =
      coord && typeof coord.lat === "number" && typeof coord.lon === "number"
        ? api.haversineKm(place, { lat: coord.lat, lng: coord.lon })
        : null;
    const license = ii.extmetadata?.LicenseShortName?.value || null;
    return {
      thumb,
      full,
      pageUrl,
      title: cleanPhotoTitle(page.title),
      distKm: typeof distKm === "number" ? distKm : null,
      sourceLabel,
      license,
    };
  }

  async function fetchJsonWithTimeout(url, timeoutMs = 20000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchCommonsByTitles(fileTitles, place, sourceLabel) {
    if (!fileTitles.length) return [];
    const params = new URLSearchParams({
      action: "query",
      titles: fileTitles.slice(0, 6).join("|"),
      prop: "imageinfo|coordinates",
      iiprop: "url|mime|extmetadata",
      iiurlwidth: "640",
      format: "json",
      origin: "*",
    });
    const data = await fetchJsonWithTimeout(`${COMMONS_API}?${params.toString()}`);
    const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
    return pages.map((p) => mapCommonsPage(p, place, sourceLabel)).filter(Boolean);
  }

  async function fetchCommonsByCategory(category, place) {
    const catTitle = /^Category:/i.test(category) ? category : `Category:${category}`;
    const params = new URLSearchParams({
      action: "query",
      generator: "categorymembers",
      gcmtitle: catTitle,
      gcmtype: "file",
      gcmlimit: "6",
      prop: "imageinfo|coordinates",
      iiprop: "url|mime|extmetadata",
      iiurlwidth: "640",
      format: "json",
      origin: "*",
    });
    const data = await fetchJsonWithTimeout(`${COMMONS_API}?${params.toString()}`);
    const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
    return pages.map((p) => mapCommonsPage(p, place, "صور المكان على Wikimedia Commons")).filter(Boolean);
  }

  async function fetchWikidataImage(wikidataId, place) {
    if (!/^Q\d+$/i.test(String(wikidataId || "").trim())) return [];
    const id = String(wikidataId).trim().toUpperCase();
    const data = await fetchJsonWithTimeout(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(id)}&props=claims&format=json&origin=*`,
    );
    const claims = data?.entities?.[id]?.claims?.P18 || [];
    const titles = claims
      .map((c) => c?.mainsnak?.datavalue?.value)
      .filter((v) => typeof v === "string" && v.trim())
      .map((name) => `File:${name}`);
    if (!titles.length) return [];
    return fetchCommonsByTitles(titles, place, "صورة مرجعية من Wikidata");
  }

  async function fetchCommonsGeosearch(place, radiusMeters) {
    const params = new URLSearchParams({
      action: "query",
      generator: "geosearch",
      ggscoord: `${place.lat}|${place.lng}`,
      ggsradius: String(radiusMeters),
      ggsnamespace: "6",
      ggslimit: "10",
      prop: "imageinfo|coordinates",
      iiprop: "url|mime|extmetadata",
      iiurlwidth: "640",
      format: "json",
      origin: "*",
    });
    const data = await fetchJsonWithTimeout(`${COMMONS_API}?${params.toString()}`);
    const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
    return pages
      .map((p) => mapCommonsPage(p, place, "صورة موثّقة بالـGPS"))
      .filter(Boolean)
      .sort((a, b) => (a.distKm ?? 99) - (b.distKm ?? 99));
  }

  async function loadPlacePhotos(place) {
    const results = [];
    const seen = new Set();
    const pushUnique = (items) => {
      for (const item of items) {
        if (!item || seen.has(item.full)) continue;
        seen.add(item.full);
        results.push(item);
      }
    };

    // 1) صورة مباشرة من OpenStreetMap إن وجدت
    const directUrl = safeUrl(place.osm_image);
    if (directUrl) {
      pushUnique([
        {
          thumb: directUrl,
          full: directUrl,
          pageUrl: safeUrl(place.osm_url),
          title: place.name,
          distKm: 0,
          sourceLabel: "صورة مسجّلة على OpenStreetMap",
          license: null,
        },
      ]);
    }

    // 2) وسم Wikimedia Commons أو Wikidata المربوط بالمكان نفسه
    const tasks = [];
    if (place.wikimedia_commons) {
      if (/^Category:/i.test(place.wikimedia_commons)) {
        tasks.push(fetchCommonsByCategory(place.wikimedia_commons, place));
      } else if (/^File:/i.test(place.wikimedia_commons)) {
        tasks.push(fetchCommonsByTitles([place.wikimedia_commons], place, "صورة المكان على Wikimedia Commons"));
      }
    }
    if (place.wikidata) {
      tasks.push(fetchWikidataImage(place.wikidata, place));
    }

    if (tasks.length) {
      const settled = await Promise.all(tasks);
      settled.forEach(pushUnique);
    }

    // 3) صور قريبة مباشرة من إحداثيات GPS على Wikimedia Commons (نبدأ بـ 350 م ثم نوسع إلى 1000 م)
    if (typeof place.lat === "number" && typeof place.lng === "number" && results.length < 6) {
      const near = await fetchCommonsGeosearch(place, 350);
      pushUnique(near);
      if (results.length === 0) {
        const wider = await fetchCommonsGeosearch(place, 1000);
        pushUnique(wider);
      }
    }

    return results.slice(0, 6);
  }

  function openPhotoLightbox(photo) {
    const existing = document.getElementById("gps-photo-lightbox");
    if (existing) existing.remove();
    const overlay = document.createElement("div");
    overlay.id = "gps-photo-lightbox";
    overlay.className = "gps-lightbox";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.innerHTML = `
      <div class="gps-lightbox__card">
        <button type="button" class="gps-lightbox__close" aria-label="إغلاق الصورة">×</button>
        <img class="gps-lightbox__img" src="${escapeHtml(photo.full)}" alt="${escapeHtml(photo.title)}">
        <div class="gps-lightbox__meta">
          <strong>${escapeHtml(photo.title)}</strong>
          <span>${escapeHtml(photo.sourceLabel)}${typeof photo.distKm === "number" && photo.distKm > 0 ? ` · على بُعد ${escapeHtml(api.formatDistance(photo.distKm))}` : ""}${photo.license ? ` · ${escapeHtml(photo.license)}` : ""}</span>
          ${photo.pageUrl ? `<a href="${escapeHtml(photo.pageUrl)}" target="_blank" rel="noopener noreferrer">فتح المصدر الأصلي</a>` : ""}
        </div>
      </div>
    `;
    const close = () => overlay.remove();
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay || e.target.closest(".gps-lightbox__close")) close();
    });
    const onKey = (e) => {
      if (e.key === "Escape") {
        close();
        document.removeEventListener("keydown", onKey);
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.appendChild(overlay);
  }

  async function renderGpsPhotos(place) {
    const gridEl = document.getElementById("gps-photos-grid");
    const statusEl = document.getElementById("gps-photos-status");
    if (!gridEl || !statusEl) return;
    if (typeof place.lat !== "number" || typeof place.lng !== "number") {
      statusEl.textContent =
        "الإحداثيات العشرية الدقيقة غير مؤكدة بعد، لذلك لا نعرض صور GPS تلقائية لتجنب عرض صور لمكان آخر — استخدم زر «بحث جوجل» بالأعلى.";
      gridEl.hidden = true;
      return;
    }

    const photos = await loadPlacePhotos(place);
    if (!photos.length) {
      statusEl.textContent =
        "لا توجد صور حرة موثّقة بالـGPS على Wikimedia Commons قريبة من هذه النقطة حاليًا — يمكنك التبديل إلى وضع «قمر صناعي» على الخريطة بالأسفل أو فتح Google Street View للتأكد من شكل المكان.";
      gridEl.hidden = true;
      return;
    }

    const hasNearbyOnly = photos.every((p) => typeof p.distKm === "number" && p.distKm > 0.05);
    statusEl.textContent = hasNearbyOnly
      ? `تم العثور على ${photos.length} صور موثّقة قريبة من إحداثيات المكان (اضغط على أي صورة للتكبير):`
      : `تم العثور على ${photos.length} صور حقيقية للمكان أو محيطه المباشر (اضغط للتكبير):`;

    gridEl.innerHTML = photos
      .map(
        (photo, idx) => `
          <button type="button" class="gps-photo-card" data-photo-idx="${idx}">
            <img src="${escapeHtml(photo.thumb)}" alt="${escapeHtml(photo.title)}" loading="lazy">
            <span class="gps-photo-card__caption">
              <strong>${escapeHtml(photo.title || "صورة موثّقة")}</strong>
              <span>${typeof photo.distKm === "number" ? (photo.distKm < 0.03 ? "نفس موقع المكان" : `على بُعد ${escapeHtml(api.formatDistance(photo.distKm))}`) : escapeHtml(photo.sourceLabel)}</span>
            </span>
          </button>
        `,
      )
      .join("");
    gridEl.hidden = false;

    gridEl.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-photo-idx]");
      if (!btn) return;
      const photo = photos[Number(btn.getAttribute("data-photo-idx"))];
      if (photo) openPhotoLightbox(photo);
    });
  }

  function renderPlace(place) {
    document.title = `${place.name} — Spotly`;
    const meta = api.CATEGORY_META[place.category] || { label: place.category, color: "#14224a" };
    const gpsLocation = api.getSessionGpsLocation ? api.getSessionGpsLocation() : null;
    const searchLocation = api.getSessionUserLocation();
    const isDifferentArea =
      Boolean(searchLocation) &&
      (!gpsLocation || api.haversineKm(gpsLocation, searchLocation) > 1);
    const localDistKm =
      typeof place.distance_km === "number"
        ? place.distance_km
        : searchLocation
          ? api.haversineKm(searchLocation, place)
          : null;
    const gpsDistKm = gpsLocation ? api.haversineKm(gpsLocation, place) : null;
    const distText = typeof localDistKm === "number" ? api.formatDistance(localDistKm) : null;
    const gpsDistText = typeof gpsDistKm === "number" ? api.formatDistance(gpsDistKm) : null;
    // دائمًا نفتح Google Maps من الموقع الحقيقي فقط (أو موقع الجهاز تلقائيًا لو مش متاح) لحساب الساعات الفعلية بدقة
    const dirUrl = api.buildDirectionsUrl(place, gpsLocation);
    const websiteUrl = safeUrl(place.website);
    const favs = loadFavorites();
    const isFav = favs.has(place.id);
    const rawImg = place.image || `img/categories/${place.category}.svg`;
    const cover = /^https?:\/\//i.test(rawImg) ? rawImg : `../${rawImg.replace(/^\/+/, "")}`;

    const rows = [];
    if (isDifferentArea && gpsDistText) {
      rows.push(
        `<div class="detail-row"><dt>من موقعك الحالي</dt><dd>~${escapeHtml(gpsDistText)} (خط مستقيم) — اضغط زر الاتجاهات لحساب عدد الساعات والمسار الفعلي على Google Maps.</dd></div>`,
      );
    }
    if (distText) {
      rows.push(
        `<div class="detail-row"><dt>${isDifferentArea ? "داخل المنطقة" : "المسافة منك"}</dt><dd>${escapeHtml(distText)}</dd></div>`,
      );
    }
    rows.push(
      `<div class="detail-row"><dt>العنوان</dt><dd>${escapeHtml(place.address || "غير متاح على OpenStreetMap")}</dd></div>`,
    );
    rows.push(
      `<div class="detail-row"><dt>مواعيد العمل</dt><dd>${escapeHtml(place.opening_hours || "غير متاحة من المصدر")}</dd></div>`,
    );
    rows.push(
      `<div class="detail-row"><dt>الأسعار والتقييم</dt><dd>${escapeHtml(place.source === "Curated Directory" ? "غير متوفرين من الدليل (لا نعرض أي معلومات غير مؤكدة)." : "غير متوفرين من OpenStreetMap (لا نعرض أي معلومات غير مؤكدة).")}</dd></div>`,
    );
    if (place.phone) {
      rows.push(
        `<div class="detail-row"><dt>التليفون</dt><dd><a href="tel:${escapeHtml(String(place.phone).replace(/[^\d+]/g, ""))}" dir="ltr">${escapeHtml(place.phone)}</a></dd></div>`,
      );
    }
    if (place.cuisine) {
      rows.push(`<div class="detail-row"><dt>نوع الأكل</dt><dd>${escapeHtml(place.cuisine)}</dd></div>`);
    }
    if (place.access_private) {
      rows.push(`<div class="detail-row"><dt>ملاحظة</dt><dd>هذا المكان مسجل كدخول خاص (private) على الخريطة.</dd></div>`);
    }
    if (place.parentPlaceId && place.parentPlaceName) {
      rows.push(
        `<div class="detail-row"><dt>يقع داخل</dt><dd><a href="place.html?id=${encodeURIComponent(place.parentPlaceId)}" style="color:#087a90;font-weight:800;text-decoration:underline">${escapeHtml(place.parentPlaceName)}</a></dd></div>`,
      );
    }
    if (place.postalCode) {
      rows.push(`<div class="detail-row"><dt>الرمز البريدي</dt><dd dir="ltr">${escapeHtml(place.postalCode)}</dd></div>`);
    }
    if (Array.isArray(place.containedVenues) && place.containedVenues.length) {
      const linksHtml = place.containedVenues
        .map((v) => {
          const label = v.name_en ? `${v.name} (${v.name_en})` : v.name;
          const catSuffix = v.subcategory ? ` — ${v.subcategory}` : "";
          return `<li><a href="place.html?id=${encodeURIComponent(v.id)}" style="color:#087a90;font-weight:800;text-decoration:underline">${escapeHtml(label)}</a><span>${escapeHtml(catSuffix)}</span></li>`;
        })
        .join("");
      rows.push(
        `<div class="detail-row"><dt>أماكن داخل المجمع</dt><dd><ul style="margin:0;padding-inline-start:18px;display:grid;gap:4px">${linksHtml}</ul></dd></div>`,
      );
    }

    const v = place.verification;
    const q = place.quality;
    const osmUrl = safeUrl(place.osm_url);
    const manualReviewUrl = safeUrl(
      q?.googleMapsReviewUrl || (api.buildGoogleMapsReviewUrl ? api.buildGoogleMapsReviewUrl(place) : null),
    );
    const evidenceLinksHtml = Array.isArray(q?.review?.evidenceLinks) && q.review.evidenceLinks.length
      ? q.review.evidenceLinks
          .map((link) => {
            const safe = safeUrl(typeof link === "string" ? link : link?.url);
            if (!safe) return "";
            const label = typeof link === "object" && link?.label ? link.label : (() => { try { return new URL(safe).hostname.replace(/^www\./, ""); } catch { return "رابط الدليل"; } })();
            return `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer" style="color:#087a90;font-weight:700;text-decoration:underline">${escapeHtml(label)}</a>`;
          })
          .filter(Boolean)
          .join(" · ")
      : "";
    const decisionSourceLabel = q?.review
      ? q.review.decisionSource === "human"
        ? "مراجعة بشرية معتمدة"
        : "تحقق آلي"
      : null;
    const visitInfo = q?.visitability;
    const verifyCardHtml = v
      ? `<div class="verify-box verify-box--${escapeHtml(v.level)}">
          <div class="verify-box__head">
            <span class="verify-pill verify-pill--${escapeHtml(v.level)}">${escapeHtml(q?.statusLabel || v.label)}</span>
            <span class="verify-box__score">اكتمال البيانات: ${escapeHtml(q?.dataCompleteness?.score ?? v.score)}/${escapeHtml(q?.dataCompleteness?.maxScore ?? v.maxScore ?? 6)}</span>
          </div>
          ${
            q
              ? `<p class="verify-box__line"><strong>التقييم المستقل:</strong> الوجود (${escapeHtml(q.existenceConfidence?.label || "—")}) · الموقع (${escapeHtml(q.locationConfidence?.label || "—")}) · التصنيف (${escapeHtml(q.categoryConfidence?.label || "—")}) · الملاءمة للخروج (${escapeHtml(q.outingSuitability?.label || "—")})</p>`
              : ""
          }
          ${
            visitInfo
              ? `<p class="verify-box__line"><strong>إمكانية الزيارة:</strong> ${escapeHtml(visitInfo.label)}${visitInfo.parentPlaceName ? ` · داخل ${escapeHtml(visitInfo.parentPlaceName)}` : ""} — ${escapeHtml(visitInfo.note)}</p>`
              : ""
          }
          ${
            q?.outingSuitability?.reasons?.length && !q.suitableForOuting
              ? `<p class="verify-box__line"><strong>سبب المراجعة/الاستبعاد:</strong> ${escapeHtml(q.outingSuitability.reasons.join(" · "))}</p>`
              : q?.review?.reason
                ? `<p class="verify-box__line"><strong>ملخص التحقق:</strong> ${escapeHtml(q.review.reason)}</p>`
                : v.reasons?.length
                  ? `<p class="verify-box__line"><strong>أدلة البيانات:</strong> ${escapeHtml(v.reasons.join(" · "))}</p>`
                  : `<p class="verify-box__line">بيانات محدودة على OpenStreetMap — نقص الهاتف أو الموقع لا يعني أن المكان غير حقيقي.</p>`
          }
          ${
            q?.review && (q.review.evidenceSource || evidenceLinksHtml)
              ? `<p class="verify-box__line"><strong>${escapeHtml(decisionSourceLabel || "مرجع المراجعة")}${q.review.reviewedAt ? ` (${escapeHtml(q.review.reviewedAt)})` : ""}:</strong> ${escapeHtml(q.review.evidenceSource || "")}${evidenceLinksHtml ? ` ${evidenceLinksHtml}` : ""}</p>`
              : ""
          }
          ${
            v.missing?.length
              ? `<p class="verify-box__line verify-box__missing"><strong>بيانات ناقصة:</strong> ${escapeHtml(v.missing.join(" · "))}</p>`
              : ""
          }
          <p class="verify-box__line verify-box__missing">وجود تليفون وموقع إلكتروني يرفع اكتمال البيانات فقط ولا يثبت صحة الموقع أو التصنيف.${
            manualReviewUrl
              ? ` <a href="${escapeHtml(manualReviewUrl)}" target="_blank" rel="noopener noreferrer" style="color:#087a90;font-weight:700;text-decoration:underline">مقارنة يدوية على Google Maps</a> (المقارنة اليدوية مطلوبة — الرابط ليس إثباتًا لصحة المكان).`
              : ""
          }</p>
        </div>`
      : "";

    const reportCount = reportsApi?.getReportCount ? reportsApi.getReportCount(place.id) : 0;
    const isHiddenByReports = Boolean(reportsApi?.isHiddenByReports?.(place.id));
    const hiddenReportNoteHtml = isHiddenByReports
      ? `<p class="report-hidden-note" role="note">هذا المكان مخفي مؤقتًا من نتائج البحث والخريطة بسبب وصول (${escapeHtml(reportCount)}) بلاغات من المستخدمين، إلى أن يتم مسح البلاغات.</p>`
      : "";

    els.card.innerHTML = `
      <div class="place-detail__media">
        <img src="${escapeHtml(cover)}" alt="${escapeHtml(place.name)}">
        <div class="place-card__overlay">
          <span class="cat-badge">${escapeHtml(place.subcategory || meta.label)}</span>
          <div class="overlay-right">
            ${distText ? `<span class="distance-badge">${escapeHtml(distText)}</span>` : ""}
            <button type="button" id="detail-fav-btn" class="fav-btn ${isFav ? "is-saved" : ""}" aria-pressed="${isFav}" aria-label="حفظ في المفضلة">♥</button>
          </div>
        </div>
      </div>

      <div class="place-detail__body">
        <div class="place-detail__title-row">
          <h1 class="place-detail__title">${escapeHtml(place.name)}</h1>
          <a
            class="detail-google-search-btn"
            href="https://www.google.com/search?q=${encodeURIComponent([place.name, place.address || (searchLocation?.label && !/موقعك الحالي/.test(searchLocation.label) ? searchLocation.label : "مصر")].filter(Boolean).join(" "))}"
            target="_blank"
            rel="noopener noreferrer"
            title="بحث عن ${escapeHtml(place.name)} على جوجل"
            aria-label="بحث عن ${escapeHtml(place.name)} على جوجل">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <span>بحث جوجل</span>
          </a>
        </div>
        ${place.name_en ? `<p class="place-card__alt-name" dir="ltr" style="margin-top:-12px">${escapeHtml(place.name_en)}</p>` : ""}
        ${hiddenReportNoteHtml}
        ${verifyCardHtml}

        <dl class="detail-list">${rows.join("")}</dl>

        ${
          Array.isArray(place.images) && place.images.length > 0
            ? `<div class="gps-photos-section">
                <h2 class="detail-map-title">صور المكان</h2>
                <div class="gps-photos-grid">
                  ${place.images
                    .filter((u) => /^https?:\/\//i.test(String(u || "")))
                    .map(
                      (u, idx) => `<a class="gps-photo-card" href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(u)}" alt="${escapeHtml(place.name)} - صورة ${idx + 1}" loading="lazy"></a>`,
                    )
                    .join("")}
                </div>
              </div>`
            : `<div class="gps-photos-section" id="gps-photos-section">
                <div class="gps-photos-head">
                  <h2 class="detail-map-title">صور قريبة من المكان (حسب GPS)</h2>
                  ${
                    typeof place.lat === "number" && typeof place.lng === "number"
                      ? `<a class="streetview-link" href="https://www.google.com/maps/@?api=1&amp;map_action=pano&amp;viewpoint=${encodeURIComponent(`${place.lat},${place.lng}`)}" target="_blank" rel="noopener noreferrer">فتح Google Street View</a>`
                      : ""
                  }
                </div>
                <p class="gps-photos-status" id="gps-photos-status">جاري البحث عن صور حقيقية قريبة من إحداثيات المكان…</p>
                <div class="gps-photos-grid" id="gps-photos-grid" hidden></div>
              </div>`
        }

        <div class="detail-map-section">
          <div class="detail-map-head">
            <h2 class="detail-map-title">المكان على الخريطة</h2>
            <div class="detail-map-toggle" role="group" aria-label="وضع عرض الخريطة">
              <button type="button" class="map-mode-btn is-active" data-map-mode="street" aria-pressed="true">شوارع</button>
              <button type="button" class="map-mode-btn" data-map-mode="satellite" aria-pressed="false">قمر صناعي</button>
            </div>
          </div>
          <div id="detail-map" class="detail-map"></div>
        </div>

        <section class="detail-map-section" id="live-pulse-section" style="background:#f9fcff;border:1px solid rgba(15,182,218,0.25);border-radius:18px;padding:16px;display:grid;gap:12px;">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
            <h2 class="detail-map-title" style="margin:0;">⚡ Spotly Plus — النبض المباشر الآن</h2>
            <span style="font-size:0.8rem;font-weight:800;color:#08687b;background:#e6f9fd;padding:4px 10px;border-radius:999px;">صلاحية كل تقرير 3 ساعات فقط</span>
          </div>
          <div id="live-pulse-list" style="display:grid;gap:8px;">
            <p style="margin:0;color:#5b678c;font-size:0.9rem;">جاري التحقق من آخر التقارير المباشرة…</p>
          </div>
          <form id="live-pulse-form" style="display:grid;gap:8px;padding-top:10px;border-top:1px solid rgba(20,34,74,0.08);" novalidate>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <select id="live-crowd-select" style="padding:8px 10px;border-radius:10px;border:1px solid rgba(20,34,74,0.18);font-family:inherit;font-weight:700;">
                <option value="هادئ">هادئ</option>
                <option value="متوسط" selected>متوسط</option>
                <option value="مزدحم">مزدحم</option>
              </select>
              <input id="live-vibe-input" type="text" maxlength="80" placeholder="الأجواء الآن (مثال: جلسة هادية، زحمة شباب)" style="flex:1 1 180px;padding:8px 10px;border-radius:10px;border:1px solid rgba(20,34,74,0.18);font-family:inherit;" />
              <button type="submit" id="live-pulse-submit" class="btn-secondary-detail" style="background:var(--navy);color:#fff;border-color:var(--navy);">شارك النبض الآن</button>
            </div>
            <p id="live-pulse-feedback" class="auth-feedback" hidden></p>
          </form>
        </section>

        <div class="detail-actions">
          <button type="button" id="detail-checkin-btn" class="btn-secondary-detail" style="background:#fff6d6;border-color:#ffc21a;color:#74500a;font-weight:800;">
            🧭 سجّل زيارتي في الجواز (+50 XP)
          </button>
          <button type="button" id="detail-memory-btn" class="btn-secondary-detail" style="background:#f3efff;border-color:#b8a7f5;color:#462a9d;font-weight:800;">
            🔒 أضف ذكرى خاصة
          </button>
          ${
            dirUrl
              ? `<a class="btn-google-maps" href="${escapeHtml(dirUrl)}" target="_blank" rel="noopener noreferrer">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z"/><circle cx="12" cy="10" r="3"/></svg>
                  <span>${isDifferentArea ? "الاتجاهات من موقعك (Google Maps)" : "الاتجاهات على Google Maps"}</span>
                </a>`
              : manualReviewUrl
                ? `<a class="btn-google-maps" href="${escapeHtml(manualReviewUrl)}" target="_blank" rel="noopener noreferrer">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z"/><circle cx="12" cy="10" r="3"/></svg>
                    <span>ابحث عن الموقع على Google Maps</span>
                  </a>`
                : ""
          }
          ${
            websiteUrl
              ? `<a class="btn-secondary-detail" href="${escapeHtml(websiteUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(getWebsiteLabel(websiteUrl))}</a>`
              : ""
          }
          ${
            osmUrl
              ? `<a class="btn-secondary-detail" href="${escapeHtml(osmUrl)}" target="_blank" rel="noopener noreferrer">مراجعة المصدر على OSM</a>`
              : ""
          }
          ${
            reportsApi
              ? `<button type="button" id="detail-report-btn" class="btn-secondary-detail btn-report-hide">الإبلاغ عن مشكلة</button>`
              : ""
          }
          <a class="btn-secondary-detail" href="../outing.html">العودة للنتائج</a>
        </div>
        <p id="detail-passport-feedback" class="auth-feedback" hidden style="margin-top:8px;"></p>
        ${
          websiteUrl
            ? `<p class="gps-photos-status" style="margin-top:-6px">روابط المواقع مسجّلة من متطوعي OpenStreetMap وقد يتوقف بعضها مع الوقت — لو الرابط متعطل استخدم زر «بحث جوجل» بجانب اسم المكان.</p>`
            : ""
        }
      </div>
    `;

    els.loading.hidden = true;
    els.card.hidden = false;

    if (isFav) {
      api.saveFavoriteSnapshot?.(place);
    }

    const favBtn = document.getElementById("detail-fav-btn");
    favBtn?.addEventListener("click", () => {
      const next = loadFavorites();
      if (next.has(place.id)) {
        next.delete(place.id);
        api.removeFavoriteSnapshot?.(place.id);
      } else {
        next.add(place.id);
        api.saveFavoriteSnapshot?.(place);
      }
      saveFavorites(next);
      const saved = next.has(place.id);
      favBtn.classList.toggle("is-saved", saved);
      favBtn.setAttribute("aria-pressed", String(saved));
    });

    const reportBtn = document.getElementById("detail-report-btn");
    reportBtn?.addEventListener("click", () => {
      reportsApi?.openReportDialog({
        placeId: place.id,
        placeName: place.name || "",
        placeCategory: place.category || "",
        placeAddress: place.address || "",
        onSubmitted: () => renderPlace(place),
      });
    });

    const checkinBtn = document.getElementById("detail-checkin-btn");
    const passportFeedback = document.getElementById("detail-passport-feedback");
    checkinBtn?.addEventListener("click", () => {
      window.SpotlyAuth?.requireAuth(
        async () => {
          const client = window.SpotlySupabase?.getClient?.();
          if (!client) return;
          checkinBtn.disabled = true;
          try {
            const { data, error } = await client.rpc("record_passport_visit", {
              p_place_id: String(place.id),
              p_place_name: String(place.name || place.id),
              p_place_category: place.category || null,
              p_area_name: place.district || place.city || null,
              p_governorate_name: place.governorateName || null,
              p_lat: typeof place.lat === "number" ? place.lat : null,
              p_lng: typeof place.lng === "number" ? place.lng : null,
            });
            if (error) throw error;
            passportFeedback.hidden = false;
            passportFeedback.className = `auth-feedback auth-feedback--${data?.ok ? "success" : "error"}`;
            const badgesNote =
              Array.isArray(data?.new_badges) && data.new_badges.length
                ? ` · أوسمة جديدة: ${data.new_badges.join("، ")}`
                : "";
            passportFeedback.textContent = (data?.message || "تم تسجيل الزيارة.") + badgesNote;
          } catch (err) {
            passportFeedback.hidden = false;
            passportFeedback.className = "auth-feedback auth-feedback--error";
            passportFeedback.textContent = err?.message || "تعذر تسجيل الزيارة.";
          } finally {
            checkinBtn.disabled = false;
          }
        },
        {
          title: "سجّل زيارتك في جواز الاستكشاف",
          message: "أنشئ حسابًا لتسجيل زياراتك وجمع نقاط XP والحصول على أوسمة المستكشفين.",
        },
      );
    });

    const memoryBtn = document.getElementById("detail-memory-btn");
    memoryBtn?.addEventListener("click", () => {
      window.SpotlyAuth?.requireAuth(
        () => {
          const q = new URLSearchParams({
            action: "add-memory",
            placeId: String(place.id),
            placeName: String(place.name || ""),
            placeCategory: String(place.category || ""),
            placeAddress: String(place.address || ""),
          });
          window.location.href = `../profile.html?${q.toString()}`;
        },
        {
          title: "أضف ذكرى خاصة",
          message: "سجّل دخولك أو أنشئ حسابًا لحفظ ذكرياتك الخاصة في هذا المكان (تظهر لك وحدك).",
        },
      );
    });

    async function loadLivePulse() {
      const listEl = document.getElementById("live-pulse-list");
      const client = window.SpotlySupabase?.getClient?.();
      if (!listEl || !client) return;
      const nowIso = new Date().toISOString();
      const { data, error } = await client
        .from("live_reports")
        .select("id, crowd_level, vibe, event_note, reported_at, expires_at")
        .eq("place_id", String(place.id))
        .gt("expires_at", nowIso)
        .order("reported_at", { ascending: false })
        .limit(5);

      if (error || !data?.length) {
        listEl.innerHTML = `<p style="margin:0;color:#5b678c;font-size:0.88rem;font-weight:700;">لا توجد تقارير مباشرة خلال آخر 3 ساعات — كن أول من يشارك الأجواء الحالية للمكان.</p>`;
        return;
      }

      listEl.innerHTML = data
        .map((r) => {
          const minsAgo = Math.max(1, Math.round((Date.now() - Date.parse(r.reported_at)) / 60000));
          const ageText = minsAgo < 60 ? `منذ ${minsAgo} دقيقة` : `منذ ${Math.round(minsAgo / 60)} ساعة`;
          return `
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:10px 12px;border-radius:12px;background:#ffffff;border:1px solid rgba(20,34,74,0.08);">
              <div>
                <strong>الازدحام: ${escapeHtml(r.crowd_level)}</strong>
                ${r.vibe ? `<span style="color:#3a4670;"> · ${escapeHtml(r.vibe)}</span>` : ""}
              </div>
              <span style="font-size:0.78rem;color:#087a90;font-weight:800;">${escapeHtml(ageText)}</span>
            </div>
          `;
        })
        .join("");
    }

    const pulseForm = document.getElementById("live-pulse-form");
    const pulseFeedback = document.getElementById("live-pulse-feedback");
    pulseForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      pulseFeedback.hidden = true;
      window.SpotlyAuth?.requireAuth(
        async (_session, user) => {
          const client = window.SpotlySupabase?.getClient?.();
          if (!client) return;
          const crowdLevel = document.getElementById("live-crowd-select").value;
          const vibe = document.getElementById("live-vibe-input").value.trim() || null;
          const submitBtn = document.getElementById("live-pulse-submit");
          submitBtn.disabled = true;
          try {
            const { error } = await client.from("live_reports").insert({
              place_id: String(place.id),
              place_name: String(place.name || place.id),
              user_id: user.id,
              crowd_level: crowdLevel,
              vibe,
            });
            if (error) throw error;
            document.getElementById("live-vibe-input").value = "";
            pulseFeedback.hidden = false;
            pulseFeedback.className = "auth-feedback auth-feedback--success";
            pulseFeedback.textContent = "تم إرسال تقرير النبض المباشر (صالح لمدة 3 ساعات).";
            await loadLivePulse();
          } catch (err) {
            pulseFeedback.hidden = false;
            pulseFeedback.className = "auth-feedback auth-feedback--error";
            pulseFeedback.textContent = err?.message || "تعذر إرسال التقرير.";
          } finally {
            submitBtn.disabled = false;
          }
        },
        {
          title: "شارك النبض المباشر",
          message: "سجّل دخولك لإضافة تقرير مباشر عن الازدحام والأجواء الآن.",
        },
      );
    });

    loadLivePulse();
    initDetailMap(place, gpsLocation, meta.color);
    renderGpsPhotos(place);
  }

  async function init() {
    if (!api) return;
    const params = new URLSearchParams(window.location.search);
    const placeId = params.get("id");
    if (!placeId) {
      els.loading.hidden = true;
      els.error.hidden = false;
      els.errorMsg.textContent = "معرّف المكان غير موجود في الرابط.";
      return;
    }

    if (window.SpotlySupabase?.isConfigured?.()) {
      try {
        const trashed = await window.SpotlySupabase.isPlaceHidden(placeId);
        if (trashed) {
          els.loading.hidden = true;
          els.error.hidden = false;
          els.errorMsg.textContent = "هذا المكان غير متاح حاليًا للعرض العام.";
          return;
        }
      } catch {
        // Proceed gracefully if hidden check fails temporarily
      }
    }

    const cached = api.getSessionPlace(placeId);
    if (cached) {
      renderPlace(cached);
      return;
    }

    const savedFavSnap = api.getFavoriteSnapshot?.(placeId) || null;
    try {
      const fetched = await api.fetchPlaceById(placeId, { directory: params.get("source") === "directory" });
      if (fetched) {
        renderPlace(fetched);
        return;
      }
      if (savedFavSnap) {
        renderPlace(savedFavSnap);
        return;
      }
      els.loading.hidden = true;
      els.error.hidden = false;
      els.errorMsg.textContent = "لم يتم العثور على هذا المكان في OpenStreetMap.";
    } catch (err) {
      if (savedFavSnap) {
        renderPlace(savedFavSnap);
        return;
      }
      els.loading.hidden = true;
      els.error.hidden = false;
      els.errorMsg.textContent = err.message || "تعذر تحميل بيانات المكان حاليًا.";
    }
  }

  init();
})();
