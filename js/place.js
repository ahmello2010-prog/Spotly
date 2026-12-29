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

  function buildCanonicalPlaceUrl(place, currentHref) {
    const placeId = String(place?.id ?? "").trim();
    const rawHref = String(currentHref || (typeof window !== "undefined" ? window.location?.href : "") || "");
    try {
      const parsed = new URL(rawHref);
      const sourceParam = parsed.searchParams.get("source") || (place?.source === "directory" ? "directory" : "");
      parsed.hash = "";
      parsed.search = "";
      if (placeId) parsed.searchParams.set("id", placeId);
      if (sourceParam) parsed.searchParams.set("source", sourceParam);
      return parsed.href;
    } catch {
      const q = new URLSearchParams();
      if (placeId) q.set("id", placeId);
      if (place?.source === "directory") q.set("source", "directory");
      return `pages/place.html?${q.toString()}`;
    }
  }

  function buildPlaceShareData(place, currentHref) {
    const url = buildCanonicalPlaceUrl(place, currentHref);
    const placeName = String(place?.name || "مكان على Spotly").trim() || "مكان على Spotly";
    const locationLine = [place?.district || place?.city, place?.governorateName].filter(Boolean).join("، ");
    const title = `${placeName} — Spotly`;
    const text = `${placeName}${locationLine ? ` (${locationLine})` : ""} — شوف تفاصيل المكان والخريطة على Spotly`;
    const shareMessage = `${text}\n${url}`;
    const apps = [
      {
        id: "whatsapp",
        label: "واتساب",
        href: `https://wa.me/?text=${encodeURIComponent(shareMessage)}`,
        external: true,
      },
      {
        id: "telegram",
        label: "تيليجرام",
        href: `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`,
        external: true,
      },
      {
        id: "facebook",
        label: "فيسبوك",
        href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
        external: true,
      },
      {
        id: "x",
        label: "X",
        href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`,
        external: true,
      },
      {
        id: "sms",
        label: "رسالة SMS",
        href: `sms:?&body=${encodeURIComponent(shareMessage)}`,
        external: false,
      },
    ];
    return { url, placeName, locationLine, title, text, apps };
  }

  window.WTPPlaceShare = {
    buildCanonicalPlaceUrl,
    buildPlaceShareData,
  };

  async function copyShareLinkToClipboard(url) {
    const text = String(url || "");
    if (!text) return false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      ta.style.pointerEvents = "none";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const copied = typeof document.execCommand === "function" && document.execCommand("copy");
      ta.remove();
      return Boolean(copied);
    } catch {
      return false;
    }
  }

  function getShareAppIconSvg(appId) {
    switch (appId) {
      case "whatsapp":
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21"/><path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1"/></svg>';
      case "telegram":
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>';
      case "facebook":
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/></svg>';
      case "x":
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4l11.733 16h4.267l-11.733 -16z"/><path d="M4 20l6.768 -6.768m2.46 -2.46l6.772 -6.772"/></svg>';
      default:
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
    }
  }

  function closePlaceShareDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.close === "function" && dialog.open) {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
    }
  }

  function openPlaceShareDialog(place) {
    const share = buildPlaceShareData(place, window.location.href);
    let dialog = document.getElementById("detail-share-dialog");
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.id = "detail-share-dialog";
      dialog.className = "detail-share-dialog";
      dialog.setAttribute("dir", "rtl");
      dialog.setAttribute("aria-labelledby", "detail-share-title");
      document.body.appendChild(dialog);
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog) {
          closePlaceShareDialog(dialog);
        }
      });
    }

    const supportsNativeShare = typeof navigator.share === "function";
    dialog.innerHTML = `
      <div class="detail-share-dialog__box">
        <div class="detail-share-dialog__head">
          <h2 id="detail-share-title" class="detail-share-dialog__title">مشاركة المكان</h2>
          <button type="button" id="detail-share-close" class="detail-share-dialog__close" aria-label="إغلاق نافذة المشاركة">×</button>
        </div>

        <div class="detail-share-dialog__place">
          <strong>${escapeHtml(share.placeName)}</strong>
          ${share.locationLine ? `<span>${escapeHtml(share.locationLine)}</span>` : ""}
        </div>

        <div class="detail-share-dialog__section">
          <span class="detail-share-dialog__label">مشاركة عبر التطبيقات</span>
          ${
            supportsNativeShare
              ? `<button type="button" id="detail-share-native-btn" class="detail-share-native-btn">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.59 13.51 6.83 3.98"/><path d="m15.41 6.51-6.82 3.98"/></svg>
                  <span>مشاركة عبر تطبيقات الجهاز</span>
                </button>`
              : ""
          }
          <div class="detail-share-apps">
            ${share.apps
              .map(
                (app) => `
                  <a
                    class="detail-share-app detail-share-app--${escapeHtml(app.id)}"
                    href="${escapeHtml(app.href)}"
                    ${app.external ? 'target="_blank" rel="noopener noreferrer"' : ""}
                    data-share-app="${escapeHtml(app.id)}">
                    <span class="detail-share-app__icon">${getShareAppIconSvg(app.id)}</span>
                    <span class="detail-share-app__label">${escapeHtml(app.label)}</span>
                  </a>
                `,
              )
              .join("")}
          </div>
        </div>

        <div class="detail-share-dialog__section">
          <label class="detail-share-dialog__label" for="detail-share-url-input">أو انسخ الرابط فقط</label>
          <div class="detail-share-copy-row">
            <input
              id="detail-share-url-input"
              class="detail-share-url-input"
              type="text"
              dir="ltr"
              readonly
              value="${escapeHtml(share.url)}">
            <button type="button" id="detail-share-copy-btn" class="detail-share-copy-btn">نسخ الرابط</button>
          </div>
          <p id="detail-share-status" class="detail-share-status" role="status" aria-live="polite" hidden></p>
        </div>
      </div>
    `;

    const closeBtn = dialog.querySelector("#detail-share-close");
    closeBtn?.addEventListener("click", () => closePlaceShareDialog(dialog));

    const statusEl = dialog.querySelector("#detail-share-status");
    const nativeBtn = dialog.querySelector("#detail-share-native-btn");
    nativeBtn?.addEventListener("click", async () => {
      try {
        await navigator.share({
          title: share.title,
          text: share.text,
          url: share.url,
        });
      } catch (err) {
        if (err && err.name === "AbortError") return;
        if (statusEl) {
          statusEl.textContent = "اختر تطبيقًا من القائمة بالأسفل أو انسخ الرابط.";
          statusEl.hidden = false;
        }
      }
    });

    const urlInput = dialog.querySelector("#detail-share-url-input");
    urlInput?.addEventListener("focus", () => urlInput.select());

    const copyBtn = dialog.querySelector("#detail-share-copy-btn");
    copyBtn?.addEventListener("click", async () => {
      const ok = await copyShareLinkToClipboard(share.url);
      if (ok) {
        copyBtn.textContent = "تم نسخ الرابط ✓";
        copyBtn.classList.add("is-copied");
        if (statusEl) {
          statusEl.textContent = "تم نسخ رابط الصفحة بنجاح.";
          statusEl.hidden = false;
        }
        window.setTimeout(() => {
          copyBtn.textContent = "نسخ الرابط";
          copyBtn.classList.remove("is-copied");
        }, 2200);
      } else if (statusEl) {
        urlInput?.select?.();
        statusEl.textContent = "حدّد الرابط وانسخه يدويًا.";
        statusEl.hidden = false;
      }
    });

    if (typeof dialog.showModal === "function") {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
  }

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

  function normalizePhoneDigits(raw) {
    return String(raw ?? "")
      .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
      .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
      .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
  }

  function validateSingleEgyptianPhone(rawCandidate) {
    const cleaned = normalizePhoneDigits(rawCandidate).trim();
    if (!cleaned || /[a-zA-Z\u0600-\u06FF]/.test(cleaned)) return null;
    if (/[^+\d\s().\/-]/.test(cleaned)) return null;

    const compact = cleaned.replace(/[\s().\/-]+/g, "");
    if (!compact) return null;
    if (compact.indexOf("+", 1) !== -1) return null;

    let match;
    // Egyptian mobile: 010, 011, 012, 015 + 8 digits, optional +20 or 0020 prefix
    if ((match = /^(?:\+20|0020)0?(1[0125]\d{8})$/.exec(compact))) {
      return { display: cleaned, tel: `+20${match[1]}` };
    }
    if ((match = /^0(1[0125]\d{8})$/.exec(compact))) {
      return { display: cleaned, tel: `+20${match[1]}` };
    }

    // Egyptian landlines: starting 0 (or optional +20 / 0020 prefix)
    // Cairo/Giza 02 + 8 digits, Alexandria 03 + 7 digits, regional 013 / 0[45689]X + 7 digits
    if ((match = /^0(2\d{8}|3\d{7}|(?:13|[45689]\d)\d{7})$/.exec(compact))) {
      return { display: cleaned, tel: `+20${match[1]}` };
    }
    if ((match = /^(?:\+20|0020)0?(2\d{8}|3\d{7}|(?:13|[45689]\d)\d{7})$/.exec(compact))) {
      return { display: cleaned, tel: `+20${match[1]}` };
    }

    return null;
  }

  function parseValidatedPhones(rawPhone) {
    if (!rawPhone || typeof rawPhone !== "string") return [];
    const parts = rawPhone.split(/[;,|]+|\s+-\s+/);
    const out = [];
    const seenTels = new Set();
    for (const part of parts) {
      const validated = validateSingleEgyptianPhone(part);
      if (validated && !seenTels.has(validated.tel)) {
        seenTels.add(validated.tel);
        out.push(validated);
      }
    }
    return out;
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

  const STRICT_BRAND_CHAIN_P31 = new Set([
    "Q431289", // brand
    "Q167270", // trademark
    "Q507619", // chain store
    "Q17156398", // fast food restaurant chain
    "Q18534542", // restaurant chain
    "Q1762621", // coffeehouse chain
    "Q21980538", // supermarket chain
    "Q270791", // retail chain
    "Q10689397", // cafe chain
    "Q30129771", // hotel chain
    "Q166280", // franchise
    "Q15079430", // cinema chain
    "Q20742854", // bookstore chain
    "Q1616075", // department store chain
    "Q12334901", // bakery chain
    "Q112026586", // pizza chain
    "Q108699639", // ice cream parlor chain
  ]);

  const COMPANY_ORG_P31 = new Set([
    "Q4830453", // business
    "Q6881511", // enterprise
    "Q783794", // company
    "Q891723", // public company
    "Q161726", // multinational corporation
    "Q219577", // holding company
    "Q1589009", // subsidiary
    "Q134161", // joint-stock company
    "Q133215", // commercial organization
    "Q43229", // organization
    "Q163740", // nonprofit organization
    "Q721747", // privately held company
    "Q6500733", // corporation
    "Q210167", // limited liability company
    "Q1345691", // LLC
    "Q155076", // juridical person
  ]);

  const BRAND_DESC_EN_RE = /\b(chain|brand|trademark|franchise|multinational|corporation|company|enterprise)\b/i;
  const BRAND_DESC_AR_RE = /(سلسلة|علامة تجارية|شركة|مؤسسة تجارية)/;
  const BRAND_P31_LABEL_RE = /\b(chain|brand|trademark|franchise|company|corporation|enterprise|business|organization)\b/i;

  async function isBrandOrChainWikidataEntity(entity, place) {
    if (!entity || entity.missing !== undefined) return true;
    const claims = entity.claims || {};

    const p31Ids = (claims.P31 || [])
      .map((c) => c?.mainsnak?.datavalue?.value?.id)
      .filter((qid) => typeof qid === "string" && /^Q\d+$/i.test(qid));

    if (p31Ids.some((qid) => STRICT_BRAND_CHAIN_P31.has(qid.toUpperCase()))) {
      return true;
    }

    const coordVal = claims.P625?.[0]?.mainsnak?.datavalue?.value;
    let hasMatchingCoords = false;
    if (
      coordVal &&
      typeof coordVal.latitude === "number" &&
      typeof coordVal.longitude === "number" &&
      typeof place?.lat === "number" &&
      typeof place?.lng === "number"
    ) {
      const distKm = api.haversineKm(place, { lat: coordVal.latitude, lng: coordVal.longitude });
      if (typeof distKm === "number" && distKm > 2) {
        return true;
      }
      if (typeof distKm === "number" && distKm <= 2) {
        hasMatchingCoords = true;
      }
    }

    if (p31Ids.some((qid) => COMPANY_ORG_P31.has(qid.toUpperCase())) && !hasMatchingCoords) {
      return true;
    }

    if (Array.isArray(claims.P159) && claims.P159.length > 0 && !hasMatchingCoords) {
      return true;
    }

    const enDesc = String(entity.descriptions?.en?.value || "");
    const arDesc = String(entity.descriptions?.ar?.value || "");
    if (!hasMatchingCoords && (BRAND_DESC_EN_RE.test(enDesc) || BRAND_DESC_AR_RE.test(arDesc))) {
      return true;
    }

    if (!hasMatchingCoords && p31Ids.length > 0) {
      const p31Data = await fetchJsonWithTimeout(
        `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(p31Ids.slice(0, 10).join("|"))}&props=labels&languages=en&format=json&origin=*`,
      );
      const p31Entities = p31Data?.entities ? Object.values(p31Data.entities) : [];
      if (p31Entities.some((e) => BRAND_P31_LABEL_RE.test(String(e?.labels?.en?.value || "")))) {
        return true;
      }
    }

    return false;
  }

  async function fetchWikidataImage(wikidataId, place) {
    if (!/^Q\d+$/i.test(String(wikidataId || "").trim())) return [];
    const id = String(wikidataId).trim().toUpperCase();
    if (place?.brand_wikidata && id === String(place.brand_wikidata).trim().toUpperCase()) {
      return [];
    }
    const data = await fetchJsonWithTimeout(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(id)}&props=claims|descriptions&languages=en|ar&format=json&origin=*`,
    );
    const entity = data?.entities?.[id];
    if (await isBrandOrChainWikidataEntity(entity, place)) {
      return [];
    }
    const claims = entity?.claims?.P18 || [];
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
      .map((p) => mapCommonsPage(p, place, "صورة من محيط المكان (Wikimedia Commons)"))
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

    const tasks = [];

    // 1) صورة مباشرة مربوطة بعنصر OpenStreetMap نفسه
    if (place.osm_image) {
      const rawOsmImage = String(place.osm_image).trim();
      const directUrl = safeUrl(rawOsmImage);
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
      } else if (/^File:/i.test(rawOsmImage)) {
        tasks.push(fetchCommonsByTitles([rawOsmImage], place, "صورة مسجّلة على OpenStreetMap"));
      }
    }

    // 2) وسوم Wikimedia Commons أو Wikidata المربوطة بالمكان نفسه (بدون كيانات العلامات التجارية)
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

    return results.slice(0, 6);
  }

  async function loadNearbyPhotos(place, excludeUrls = new Set()) {
    if (typeof place.lat !== "number" || typeof place.lng !== "number") return [];
    const results = [];
    const seen = new Set(excludeUrls);
    const pushUnique = (items) => {
      for (const item of items) {
        if (!item || seen.has(item.full)) continue;
        seen.add(item.full);
        results.push(item);
      }
    };

    const near = await fetchCommonsGeosearch(place, 350);
    pushUnique(near);
    if (results.length === 0) {
      const wider = await fetchCommonsGeosearch(place, 1000);
      pushUnique(wider);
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

  function renderPhotoGrid(gridEl, photos, captionBuilder) {
    gridEl.innerHTML = photos
      .map(
        (photo, idx) => `
          <button type="button" class="gps-photo-card" data-photo-idx="${idx}">
            <img src="${escapeHtml(photo.thumb)}" alt="${escapeHtml(photo.title)}" loading="lazy">
            <span class="gps-photo-card__caption">
              <strong>${escapeHtml(photo.title || "صورة موثّقة")}</strong>
              <span>${escapeHtml(captionBuilder(photo))}</span>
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

  async function renderNearbyPhotos(place, excludeUrls) {
    const sectionEl = document.getElementById("nearby-photos-section");
    const gridEl = document.getElementById("nearby-photos-grid");
    const statusEl = document.getElementById("nearby-photos-status");
    if (!sectionEl || !gridEl || !statusEl) return;
    if (typeof place.lat !== "number" || typeof place.lng !== "number") {
      sectionEl.hidden = true;
      return;
    }

    const nearby = await loadNearbyPhotos(place, excludeUrls);
    if (!nearby.length) {
      sectionEl.hidden = true;
      return;
    }

    statusEl.textContent =
      "صور من محيط الإحداثيات على Wikimedia Commons (ليست صورًا للمكان نفسه — اضغط للتكبير):";
    renderPhotoGrid(gridEl, nearby, (photo) =>
      typeof photo.distKm === "number"
        ? `على بُعد ${api.formatDistance(photo.distKm)}`
        : photo.sourceLabel,
    );
    sectionEl.hidden = false;
  }

  async function renderGpsPhotos(place) {
    const gridEl = document.getElementById("gps-photos-grid");
    const statusEl = document.getElementById("gps-photos-status");
    const emptyIconEl = document.getElementById("gps-photos-empty-icon");

    const excludeUrls = new Set(
      Array.isArray(place.images)
        ? place.images.filter((u) => /^https?:\/\//i.test(String(u || "")))
        : [],
    );

    if (gridEl && statusEl) {
      const photos = await loadPlacePhotos(place);
      if (!photos.length) {
        statusEl.textContent =
          "لا توجد صور حرة موثّقة لهذا المكان حاليًا — يمكنك التبديل إلى وضع «قمر صناعي» على الخريطة بالأسفل أو فتح Google Street View للتأكد من شكل المكان.";
        if (emptyIconEl) emptyIconEl.hidden = false;
        gridEl.innerHTML = "";
        gridEl.hidden = true;
      } else {
        if (emptyIconEl) emptyIconEl.hidden = true;
        photos.forEach((p) => excludeUrls.add(p.full));
        statusEl.textContent = `تم العثور على ${photos.length} ${photos.length === 1 ? "صورة موثّقة مرتبطة" : photos.length <= 10 ? "صور موثّقة مرتبطة" : "صورة موثّقة مرتبطة"} بالمكان (اضغط للتكبير):`;
        renderPhotoGrid(gridEl, photos, (photo) => photo.sourceLabel || "صورة مرتبطة بالمكان");
      }
    }

    renderNearbyPhotos(place, excludeUrls);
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
    const validatedPhones = parseValidatedPhones(place.phone);
    if (validatedPhones.length > 0) {
      const phoneLinksHtml = validatedPhones
        .map(
          (item) =>
            `<a href="tel:${escapeHtml(item.tel)}" dir="ltr">${escapeHtml(item.display)}</a>`,
        )
        .join(" · ");
      rows.push(`<div class="detail-row"><dt>التليفون</dt><dd>${phoneLinksHtml}</dd></div>`);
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

    const q = place.quality;
    const manualReviewUrl = safeUrl(
      q?.googleMapsReviewUrl || (api.buildGoogleMapsReviewUrl ? api.buildGoogleMapsReviewUrl(place) : null),
    );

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
            <button type="button" id="detail-fav-btn" class="fav-btn ${isFav ? "is-saved" : ""}" aria-pressed="${isFav}" aria-label="حفظ في المفضلة"><svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg></button>
          </div>
        </div>
      </div>

      <div class="place-detail__body">
        <div class="place-detail__title-row">
          <h1 class="place-detail__title">${escapeHtml(place.name)}</h1>
          <div class="place-detail__title-actions">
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
            <button
              type="button"
              id="detail-share-btn"
              class="detail-share-btn"
              aria-label="مشاركة المكان"
              title="مشاركة المكان"
              aria-haspopup="dialog"
              aria-controls="detail-share-dialog">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="18" cy="5" r="3" />
                <circle cx="6" cy="12" r="3" />
                <circle cx="18" cy="19" r="3" />
                <path d="m8.59 13.51 6.83 3.98" />
                <path d="m15.41 6.51-6.82 3.98" />
              </svg>
            </button>
          </div>
        </div>
        ${place.name_en ? `<p class="place-card__alt-name" dir="ltr" style="margin-top:-12px">${escapeHtml(place.name_en)}</p>` : ""}
        ${hiddenReportNoteHtml}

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
                  <h2 class="detail-map-title">صور المكان</h2>
                  ${
                    typeof place.lat === "number" && typeof place.lng === "number"
                      ? `<a class="streetview-link" href="https://www.google.com/maps/@?api=1&amp;map_action=pano&amp;viewpoint=${encodeURIComponent(`${place.lat},${place.lng}`)}" target="_blank" rel="noopener noreferrer">فتح Google Street View</a>`
                      : ""
                  }
                </div>
                <div class="gps-photos-empty-wrap">
                  <img class="gps-photos-empty__icon" id="gps-photos-empty-icon" src="${escapeHtml(cover)}" alt="${escapeHtml(place.subcategory || meta.label)}" hidden>
                  <p class="gps-photos-status" id="gps-photos-status">جاري التحقق من صور المكان الموثّقة…</p>
                </div>
                <div class="gps-photos-grid" id="gps-photos-grid" hidden></div>
              </div>`
        }

        <div class="gps-photos-section nearby-photos-section" id="nearby-photos-section" hidden>
          <div class="gps-photos-head">
            <h2 class="detail-map-title">محيط المكان</h2>
          </div>
          <p class="gps-photos-status" id="nearby-photos-status"></p>
          <div class="gps-photos-grid" id="nearby-photos-grid"></div>
        </div>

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

        <div class="detail-actions">
          <button type="button" id="detail-post-visit-btn" class="btn-secondary-detail" style="background:#fff6d6;border-color:#ffc21a;color:#74500a;font-weight:800;display:inline-flex;align-items:center;gap:6px;">
            <svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>
            <span>شارك خروجتك بالمكان وسجّل زيارتك (+XP)</span>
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
            reportsApi
              ? `<button type="button" id="detail-report-btn" class="btn-secondary-detail btn-report-hide">الإبلاغ عن مشكلة</button>`
              : ""
          }
        </div>
      </div>
    `;

    els.loading.hidden = true;
    els.card.hidden = false;

    if (isFav) {
      api.saveFavoriteSnapshot?.(place);
    }

    const shareBtn = document.getElementById("detail-share-btn");
    shareBtn?.addEventListener("click", () => {
      openPlaceShareDialog(place);
    });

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

    const postVisitBtn = document.getElementById("detail-post-visit-btn");
    postVisitBtn?.addEventListener("click", () => {
      window.SpotlyAuth?.requireAuth(
        () => {
          const q = new URLSearchParams({
            action: "new-post",
            placeId: String(place.id),
            placeName: String(place.name || ""),
            placeCategory: String(place.category || ""),
            placeAddress: String(place.address || place.district || place.city || ""),
            placeArea: String(place.district || place.city || ""),
            govName: String(place.governorateName || ""),
            placeHours: String(place.openingHours || ""),
          });
          if (Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lng))) {
            q.set("placeLat", String(place.lat));
            q.set("placeLng", String(place.lng));
          }
          window.location.href = `../profile.html?${q.toString()}`;
        },
        {
          title: "شارك خروجتك وسجّل زيارتك",
          message: "سجّل دخولك لنشر تجربتك بهذا المكان وكسب +50 نقطة XP أو حفظها كذكرى خاصة.",
        },
      );
    });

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
