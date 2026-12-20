/* ===== WHAT'S THE PLAN? — Live Place Details (OSM / Overpass + Leaflet) ===== */
(() => {
  const FAVORITES_KEY = "wtp_favorites";
  const api = window.WTPOverpass;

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
    try {
      const parsed = new URL(raw);
      return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
    } catch {
      return null;
    }
  }

  function initDetailMap(place, userLocation, catColor) {
    const mapEl = document.getElementById("detail-map");
    if (!mapEl) return;
    if (!window.L || typeof place.lat !== "number" || typeof place.lng !== "number") {
      mapEl.innerHTML = `<p class="detail-map-fallback">الخريطة غير متاحة مؤقتًا — يمكنك فتح الاتجاهات مباشرة على Google Maps.</p>`;
      return;
    }

    const map = window.L.map(mapEl, { scrollWheelZoom: false }).setView(
      [place.lat, place.lng],
      15,
    );
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);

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

  function renderPlace(place) {
    document.title = `${place.name} — WHAT'S THE PLAN?`;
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
    const cover = `../${(place.image || `img/categories/${place.category}.svg`).replace(/^\/+/, "")}`;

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
      `<div class="detail-row"><dt>الأسعار والتقييم</dt><dd>غير متوفرين من OpenStreetMap (لا نعرض أي معلومات غير مؤكدة).</dd></div>`,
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

    const v = place.verification;
    const osmUrl = safeUrl(place.osm_url);
    const verifyCardHtml = v
      ? `<div class="verify-box verify-box--${escapeHtml(v.level)}">
          <div class="verify-box__head">
            <span class="verify-pill verify-pill--${escapeHtml(v.level)}">${escapeHtml(v.label)}</span>
            <span class="verify-box__score">درجة الأدلة: ${escapeHtml(v.score)}</span>
          </div>
          ${
            v.reasons?.length
              ? `<p class="verify-box__line"><strong>أدلة التحقق:</strong> ${escapeHtml(v.reasons.join(" · "))}</p>`
              : `<p class="verify-box__line">لا توجد أدلة تحقق كافية لهذا المكان على OpenStreetMap — يُنصح بالتأكد منه على Google Maps قبل الذهاب.</p>`
          }
          ${
            v.missing?.length
              ? `<p class="verify-box__line verify-box__missing"><strong>بيانات ناقصة:</strong> ${escapeHtml(v.missing.join(" · "))}</p>`
              : ""
          }
        </div>`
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
        <h1 class="place-detail__title">${escapeHtml(place.name)}</h1>
        ${place.name_en ? `<p class="place-card__alt-name" dir="ltr" style="margin-top:-12px">${escapeHtml(place.name_en)}</p>` : ""}
        ${verifyCardHtml}

        <dl class="detail-list">${rows.join("")}</dl>

        <div class="detail-map-section">
          <h2 class="detail-map-title">المكان على الخريطة (OpenStreetMap)</h2>
          <div id="detail-map" class="detail-map"></div>
        </div>

        <div class="detail-actions">
          ${
            dirUrl
              ? `<a class="btn-google-maps" href="${escapeHtml(dirUrl)}" target="_blank" rel="noopener noreferrer">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z"/><circle cx="12" cy="10" r="3"/></svg>
                  <span>${isDifferentArea ? "الاتجاهات من موقعك (Google Maps)" : "الاتجاهات على Google Maps"}</span>
                </a>`
              : ""
          }
          ${
            websiteUrl
              ? `<a class="btn-secondary-detail" href="${escapeHtml(websiteUrl)}" target="_blank" rel="noopener noreferrer">الموقع الإلكتروني</a>`
              : ""
          }
          ${
            osmUrl
              ? `<a class="btn-secondary-detail" href="${escapeHtml(osmUrl)}" target="_blank" rel="noopener noreferrer">مراجعة المصدر على OSM</a>`
              : ""
          }
          <button type="button" id="detail-hide-btn" class="btn-secondary-detail btn-report-hide">إبلاغ / إخفاء هذا المكان</button>
          <a class="btn-secondary-detail" href="../outing.html">العودة للنتائج</a>
        </div>
      </div>
    `;

    els.loading.hidden = true;
    els.card.hidden = false;

    const favBtn = document.getElementById("detail-fav-btn");
    favBtn?.addEventListener("click", () => {
      const next = loadFavorites();
      if (next.has(place.id)) next.delete(place.id);
      else next.add(place.id);
      saveFavorites(next);
      const saved = next.has(place.id);
      favBtn.classList.toggle("is-saved", saved);
      favBtn.setAttribute("aria-pressed", String(saved));
    });

    const hideBtn = document.getElementById("detail-hide-btn");
    hideBtn?.addEventListener("click", () => {
      api.hidePlace(place.id);
      window.location.href = "../outing.html";
    });

    initDetailMap(place, gpsLocation, meta.color);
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

    const cached = api.getSessionPlace(placeId);
    if (cached) {
      renderPlace(cached);
      return;
    }

    try {
      const fetched = await api.fetchPlaceById(placeId);
      if (!fetched) {
        els.loading.hidden = true;
        els.error.hidden = false;
        els.errorMsg.textContent = "لم يتم العثور على هذا المكان في OpenStreetMap.";
        return;
      }
      renderPlace(fetched);
    } catch (err) {
      els.loading.hidden = true;
      els.error.hidden = false;
      els.errorMsg.textContent = err.message || "تعذر تحميل بيانات المكان حاليًا.";
    }
  }

  init();
})();
