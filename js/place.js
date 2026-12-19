/* ===== WHAT'S THE PLAN? — Place Details Page (Google Maps static link, no browser key) ===== */
(() => {
  const DATA_URL = "../data/places.json";

  const CATEGORY_META = {
    cafe: "كافيهات",
    restaurant: "مطاعم",
    fast_food: "فاست فود",
    cinema: "سينمات",
    entertainment: "ملاهي وألعاب",
    park: "حدائق",
    mall: "مولات",
  };

  const CATEGORY_ICONS = {
    cafe: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><line x1="6" y1="2" x2="6" y2="4"/><line x1="10" y1="2" x2="10" y2="4"/><line x1="14" y1="2" x2="14" y2="4"/></svg>`,
    restaurant: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>`,
    fast_food: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11a9 9 0 0 1 18 0Z"/><path d="M2 15h20"/><path d="M4 19h16a2 2 0 0 0 2-2v-2H2v2a2 2 0 0 0 2 2Z"/></svg>`,
    cinema: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M17 9h5M2 15h5M17 15h5"/></svg>`,
    entertainment: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l2.9 5.88L21 8.8l-4.5 4.38 1.06 6.2L12 16.45l-5.56 2.93 1.06-6.2L3 8.8l6.1-.92Z"/></svg>`,
    park: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22v-7"/><path d="M12 3a5 5 0 0 0-4.9 6A4 4 0 0 0 8 17h8a4 4 0 0 0 .9-8A5 5 0 0 0 12 3Z"/></svg>`,
    mall: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>`,
  };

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

  function safeUrl(raw) {
    if (!raw || typeof raw !== "string") return null;
    try {
      const parsed = new URL(raw);
      return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
    } catch {
      return null;
    }
  }

  function buildGoogleMapsUrl(place) {
    const direct = safeUrl(place.google_maps_url);
    if (direct) return direct;
    if (typeof place.lat === "number" && typeof place.lng === "number") {
      const query = encodeURIComponent(`${place.lat},${place.lng}`);
      const placeId = place.id ? `&query_place_id=${encodeURIComponent(place.id)}` : "";
      return `https://www.google.com/maps/search/?api=1&query=${query}${placeId}`;
    }
    return null;
  }

  function formatPrice(range) {
    if (!range || typeof range.min !== "number" || typeof range.max !== "number") {
      return "السعر غير متاح";
    }
    if (range.min === 0 && range.max === 0) return "مجاني";
    if (range.min === 0) return `مجاني – ${range.max} ج.م / فرد`;
    if (range.min === range.max) return `${range.min} ج.م / فرد`;
    return `${range.min} – ${range.max} ج.م / فرد`;
  }

  function formatArabicDate(isoString) {
    if (!isoString) return null;
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleDateString("ar-EG", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  }

  function renderPlace(place) {
    document.title = `${place.name} — WHAT'S THE PLAN?`;
    const cat = place.category || "cafe";
    const catLabel = CATEGORY_META[cat] || cat;
    const icon = CATEGORY_ICONS[cat] || CATEGORY_ICONS.cafe;
    const mapsUrl = buildGoogleMapsUrl(place);
    const websiteUrl = safeUrl(place.website);
    const updatedDate = formatArabicDate(place.fetched_at);

    const ratingHtml =
      typeof place.rating === "number"
        ? `
          <span class="rating-badge rating-badge--lg">
            <span aria-hidden="true">★</span>
            <span>${escapeHtml(place.rating.toFixed(1))}${
              typeof place.rating_count === "number"
                ? ` (${escapeHtml(place.rating_count.toLocaleString("ar-EG"))} مراجعة)`
                : ""
            }</span>
          </span>
        `
        : "";

    const infoRows = [];
    if (place.address) {
      infoRows.push(`<div class="detail-row"><dt>العنوان</dt><dd>${escapeHtml(place.address)}</dd></div>`);
    }
    if (place.phone) {
      const telHref = `tel:${String(place.phone).replace(/[^\d+]/g, "")}`;
      infoRows.push(
        `<div class="detail-row"><dt>التليفون</dt><dd><a href="${escapeHtml(telHref)}" dir="ltr">${escapeHtml(place.phone)}</a></dd></div>`,
      );
    }
    if (place.opening_hours) {
      const hoursList = String(place.opening_hours)
        .split("|")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => `<li>${escapeHtml(line)}</li>`)
        .join("");
      infoRows.push(`<div class="detail-row"><dt>مواعيد العمل</dt><dd><ul class="hours-list">${hoursList}</ul></dd></div>`);
    }
    if (updatedDate) {
      infoRows.push(`<div class="detail-row"><dt>آخر تحديث للداتا</dt><dd>${escapeHtml(updatedDate)}</dd></div>`);
    }

    els.card.innerHTML = `
      <div class="place-detail__banner place-card__banner--${escapeHtml(cat)}">
        <div class="place-card__top-row">
          <span class="cat-badge">${escapeHtml(catLabel)}</span>
          ${ratingHtml}
        </div>
        <div class="place-detail__icon" aria-hidden="true">${icon}</div>
      </div>

      <div class="place-detail__body">
        <h1 class="place-detail__title">${escapeHtml(place.name)}</h1>

        <div class="price-row price-row--lg">
          <span class="price-row__value">${escapeHtml(formatPrice(place.estimated_price_per_person))}</span>
          <span class="price-row__note">تقديري</span>
        </div>

        ${infoRows.length ? `<dl class="detail-list">${infoRows.join("")}</dl>` : ""}

        <div class="detail-actions">
          ${
            mapsUrl
              ? `<a class="btn-google-maps" href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener noreferrer">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z"/><circle cx="12" cy="10" r="3"/></svg>
                  <span>افتح في Google Maps</span>
                </a>`
              : ""
          }
          ${
            websiteUrl
              ? `<a class="btn-secondary-detail" href="${escapeHtml(websiteUrl)}" target="_blank" rel="noopener noreferrer">الموقع الإلكتروني</a>`
              : ""
          }
        </div>
      </div>
    `;

    els.loading.hidden = true;
    els.card.hidden = false;
  }

  async function init() {
    const params = new URLSearchParams(window.location.search);
    const placeId = params.get("id");
    if (!placeId) {
      els.loading.hidden = true;
      els.error.hidden = false;
      els.errorMsg.textContent = "معرّف المكان غير موجود في الرابط.";
      return;
    }

    try {
      const response = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const places = await response.json();
      const found = Array.isArray(places) ? places.find((p) => p.id === placeId) : null;
      if (!found) {
        els.loading.hidden = true;
        els.error.hidden = false;
        els.errorMsg.textContent = "لم نتمكن من العثور على هذا المكان في data/places.json.";
        return;
      }
      renderPlace(found);
    } catch (err) {
      els.loading.hidden = true;
      els.error.hidden = false;
      els.errorMsg.textContent = `تعذر تحميل بيانات المكان (${err.message}).`;
    }
  }

  init();
})();
