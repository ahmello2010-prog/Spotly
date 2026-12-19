/* ===== WHAT'S THE PLAN? — Dynamic Outings Loader (Google Places data/places.json) ===== */
(() => {
  const DATA_URL = "data/places.json";

  const CATEGORY_META = {
    all: { label: "الكل", order: 0 },
    cafe: { label: "كافيهات", order: 1 },
    restaurant: { label: "مطاعم", order: 2 },
    fast_food: { label: "فاست فود", order: 3 },
    cinema: { label: "سينمات", order: 4 },
    entertainment: { label: "ملاهي وألعاب", order: 5 },
    park: { label: "حدائق", order: 6 },
    mall: { label: "مولات", order: 7 },
  };

  const CATEGORY_ICONS = {
    cafe: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><line x1="6" y1="2" x2="6" y2="4"/><line x1="10" y1="2" x2="10" y2="4"/><line x1="14" y1="2" x2="14" y2="4"/></svg>`,
    restaurant: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>`,
    fast_food: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11a9 9 0 0 1 18 0Z"/><path d="M2 15h20"/><path d="M4 19h16a2 2 0 0 0 2-2v-2H2v2a2 2 0 0 0 2 2Z"/></svg>`,
    cinema: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M17 9h5M2 15h5M17 15h5"/></svg>`,
    entertainment: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l2.9 5.88L21 8.8l-4.5 4.38 1.06 6.2L12 16.45l-5.56 2.93 1.06-6.2L3 8.8l6.1-.92Z"/></svg>`,
    park: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22v-7"/><path d="M12 3a5 5 0 0 0-4.9 6A4 4 0 0 0 8 17h8a4 4 0 0 0 .9-8A5 5 0 0 0 12 3Z"/></svg>`,
    mall: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>`,
  };

  const state = {
    places: [],
    activeCategory: "all",
    search: "",
  };

  const els = {
    summary: document.getElementById("places-summary"),
    updated: document.getElementById("data-updated"),
    filterBar: document.getElementById("filter-bar"),
    searchInput: document.getElementById("search-input"),
    resultsCount: document.getElementById("results-count"),
    grid: document.getElementById("places-grid"),
    loading: document.getElementById("loading-state"),
    error: document.getElementById("error-state"),
    errorMessage: document.getElementById("error-message"),
    empty: document.getElementById("empty-state"),
    refreshBtn: document.getElementById("refresh-btn"),
    retryBtn: document.getElementById("retry-btn"),
    resetBtn: document.getElementById("reset-filters-btn"),
  };

  const escapeHtml = (value) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const getCategoryLabel = (cat) => CATEGORY_META[cat]?.label || cat;

  function formatPrice(range) {
    if (!range || typeof range.min !== "number" || typeof range.max !== "number") {
      return "السعر غير متاح";
    }
    if (range.min === 0 && range.max === 0) return "مجاني";
    if (range.min === 0) return `مجاني – ${range.max} ج.م / فرد`;
    if (range.min === range.max) return `${range.min} ج.م / فرد`;
    return `${range.min} – ${range.max} ج.م / فرد`;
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

  function renderLastUpdated() {
    const timestamps = state.places
      .map((p) => p.fetched_at)
      .filter(Boolean)
      .map((ts) => new Date(ts).getTime())
      .filter((ms) => !Number.isNaN(ms));

    if (!timestamps.length) {
      els.updated.hidden = true;
      return;
    }

    const latest = new Date(Math.max(...timestamps)).toISOString();
    const formatted = formatArabicDate(latest);
    if (!formatted) {
      els.updated.hidden = true;
      return;
    }
    els.updated.textContent = `آخر تحديث للداتا: ${formatted}`;
    els.updated.hidden = false;
  }

  function getFilteredPlaces() {
    const query = state.search.trim().toLowerCase();
    return state.places.filter((place) => {
      if (state.activeCategory !== "all" && place.category !== state.activeCategory) {
        return false;
      }
      if (!query) return true;
      const haystack = [
        place.name,
        place.address,
        place.category,
        getCategoryLabel(place.category),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }

  function renderFilters() {
    const counts = { all: state.places.length };
    state.places.forEach((p) => {
      counts[p.category] = (counts[p.category] || 0) + 1;
    });

    const categories = Object.keys(counts).sort((a, b) => {
      const orderA = CATEGORY_META[a]?.order ?? 99;
      const orderB = CATEGORY_META[b]?.order ?? 99;
      return orderA - orderB || a.localeCompare(b);
    });

    if (state.activeCategory !== "all" && !counts[state.activeCategory]) {
      state.activeCategory = "all";
    }

    els.filterBar.innerHTML = categories
      .map((cat) => {
        const active = cat === state.activeCategory ? "is-active" : "";
        return `
          <button type="button" class="filter-chip ${active}" data-category="${escapeHtml(cat)}" role="tab" aria-selected="${cat === state.activeCategory}">
            <span>${escapeHtml(getCategoryLabel(cat))}</span>
            <span class="filter-chip__count">${counts[cat]}</span>
          </button>
        `;
      })
      .join("");
  }

  function renderRating(place) {
    if (typeof place.rating !== "number") return "";
    const countText =
      typeof place.rating_count === "number"
        ? ` (${place.rating_count.toLocaleString("ar-EG")} تقييم)`
        : "";
    return `
      <span class="rating-badge" aria-label="التقييم ${escapeHtml(place.rating)} من 5">
        <span aria-hidden="true">★</span>
        <span>${escapeHtml(place.rating.toFixed(1))}${escapeHtml(countText)}</span>
      </span>
    `;
  }

  function renderCard(place) {
    const title = place.name || "مكان بدون اسم";
    const cat = place.category || "cafe";
    const icon = CATEGORY_ICONS[cat] || CATEGORY_ICONS.cafe;
    const ratingHtml = renderRating(place);

    const metaItems = [];
    if (place.address) {
      metaItems.push(`
        <li>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z"/><circle cx="12" cy="10" r="3"/></svg>
          <span>${escapeHtml(place.address)}</span>
        </li>
      `);
    }
    if (place.opening_hours) {
      const shortHours = String(place.opening_hours).split("|")[0].trim();
      metaItems.push(`
        <li>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
          <span>${escapeHtml(shortHours)}</span>
        </li>
      `);
    }
    if (place.phone) {
      const telHref = `tel:${String(place.phone).replace(/[^\d+]/g, "")}`;
      metaItems.push(`
        <li>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92Z"/></svg>
          <a href="${escapeHtml(telHref)}" dir="ltr">${escapeHtml(place.phone)}</a>
        </li>
      `);
    }

    const detailsUrl = `pages/place.html?id=${encodeURIComponent(place.id)}`;
    const mapsUrl = buildGoogleMapsUrl(place);

    return `
      <article class="place-card">
        <div class="place-card__banner place-card__banner--${escapeHtml(cat)}">
          <div class="place-card__top-row">
            <span class="cat-badge">${escapeHtml(getCategoryLabel(cat))}</span>
            ${ratingHtml}
          </div>
          <div class="place-card__icon-wrap" aria-hidden="true">${icon}</div>
        </div>

        <div class="place-card__body">
          <h2 class="place-card__title">${escapeHtml(title)}</h2>

          <div class="price-row">
            <span class="price-row__value">${escapeHtml(formatPrice(place.estimated_price_per_person))}</span>
            <span class="price-row__note">تقديري</span>
          </div>

          ${metaItems.length ? `<ul class="meta-list">${metaItems.join("")}</ul>` : ""}

          <div class="place-card__footer">
            <a class="card-link" href="${escapeHtml(detailsUrl)}">التفاصيل</a>
            ${
              mapsUrl
                ? `<a class="card-link card-link--secondary" href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener noreferrer">Google Maps</a>`
                : ""
            }
          </div>
        </div>
      </article>
    `;
  }

  function render() {
    renderFilters();
    renderLastUpdated();
    const filtered = getFilteredPlaces();

    els.summary.textContent = `متاح حالياً ${state.places.length} مكان من Google Maps (أي تحديث جديد في data/places.json بيظهر هنا فورًا).`;
    els.resultsCount.textContent =
      filtered.length === state.places.length
        ? `عرض ${filtered.length} مكان`
        : `عرض ${filtered.length} من ${state.places.length} مكان`;

    if (filtered.length === 0) {
      els.grid.innerHTML = "";
      els.empty.hidden = false;
    } else {
      els.empty.hidden = true;
      els.grid.innerHTML = filtered.map(renderCard).join("");
    }
  }

  async function loadPlaces() {
    els.loading.hidden = false;
    els.error.hidden = true;
    els.empty.hidden = true;
    els.grid.innerHTML = "";
    els.refreshBtn.disabled = true;

    try {
      const response = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      if (!Array.isArray(data)) {
        throw new Error("صيغة ملف data/places.json غير متوقعة");
      }
      state.places = data;
      els.loading.hidden = true;
      render();
    } catch (err) {
      els.loading.hidden = true;
      els.error.hidden = false;
      els.updated.hidden = true;
      els.summary.textContent = "تعذر تحميل قائمة الأماكن حالياً.";
      els.errorMessage.innerHTML =
        `لسه مفيش ملف <code>data/places.json</code> متاح (${escapeHtml(err.message)}). ` +
        `شغّل <code>scripts/fetch_google_places.py</code> وبعدها <code>scripts/build_places.py</code>.`;
    } finally {
      els.refreshBtn.disabled = false;
    }
  }

  els.filterBar.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-category]");
    if (!btn) return;
    state.activeCategory = btn.getAttribute("data-category") || "all";
    render();
  });

  els.searchInput.addEventListener("input", () => {
    state.search = els.searchInput.value;
    render();
  });

  els.refreshBtn.addEventListener("click", loadPlaces);
  els.retryBtn.addEventListener("click", loadPlaces);
  els.resetBtn.addEventListener("click", () => {
    state.activeCategory = "all";
    state.search = "";
    els.searchInput.value = "";
    render();
  });

  loadPlaces();
})();
