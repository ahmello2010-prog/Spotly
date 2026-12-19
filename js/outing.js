/* ===== WHAT'S THE PLAN? — Dynamic Outings Loader (data/places.json) ===== */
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

  const TAG_LABELS_AR = {
    egyptian: "أكل مصري",
    popular: "شعبي",
    mid_range: "متوسط",
    burger: "برجر",
    pizza: "بيتزا",
    chicken: "فراخ",
    sandwich: "ساندوتشات",
    american: "أمريكي",
    crepe: "كريب",
    donut: "دونتس",
    cake: "كيك",
    breakfast: "فطار",
    tea: "شاي",
    coffee_shop: "قهوة",
    diner: "داينر",
    wifi: "واي فاي",
    "24/7": "مفتوح 24 ساعة",
    takeaway: "تيك أواي",
    delivery: "دليفري",
    indoor_seating: "جلسة داخلية",
    outdoor_seating: "جلسة خارجية",
    air_conditioning: "تكييف",
    wheelchair_accessible: "مناسب للكراسي المتحركة",
    halal: "حلال",
    cash: "كاش",
    cards: "فيزا/كروت",
    chain: "سلسلة مشهورة",
    theme_park: "ملاهي",
    bowling_alley: "بولينج",
    escape_game: "Escape Room",
    private: "دخول خاص",
  };

  const state = {
    places: [],
    activeCategory: "all",
    search: "",
    hidePrivate: true,
  };

  const els = {
    summary: document.getElementById("places-summary"),
    filterBar: document.getElementById("filter-bar"),
    searchInput: document.getElementById("search-input"),
    hidePrivate: document.getElementById("hide-private"),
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
  const getTagLabel = (tag) => TAG_LABELS_AR[tag] || tag;

  const isPrivatePlace = (place) => Array.isArray(place.tags) && place.tags.includes("private");

  function formatPrice(range) {
    if (!range || typeof range.min !== "number" || typeof range.max !== "number") {
      return "السعر غير متاح";
    }
    if (range.min === 0 && range.max === 0) {
      return "مجاني";
    }
    if (range.min === 0) {
      return `مجاني – ${range.max} ج.م / فرد`;
    }
    if (range.min === range.max) {
      return `${range.min} ج.م / فرد`;
    }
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

  function getBasePlaces() {
    return state.hidePrivate ? state.places.filter((p) => !isPrivatePlace(p)) : state.places;
  }

  function getFilteredPlaces() {
    const query = state.search.trim().toLowerCase();
    return getBasePlaces().filter((place) => {
      if (state.activeCategory !== "all" && place.category !== state.activeCategory) {
        return false;
      }
      if (!query) return true;
      const haystack = [
        place.name,
        place.name_ar,
        place.address,
        place.category,
        getCategoryLabel(place.category),
        place.subcategory,
        ...(Array.isArray(place.tags) ? place.tags.flatMap((t) => [t, getTagLabel(t)]) : []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }

  function renderFilters() {
    const base = getBasePlaces();
    const counts = { all: base.length };
    base.forEach((p) => {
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

  function renderCard(place) {
    const title = place.name_ar || place.name || "مكان بدون اسم";
    const altName = place.name && place.name_ar && place.name !== place.name_ar ? place.name : null;
    const cat = place.category || "cafe";
    const icon = CATEGORY_ICONS[cat] || CATEGORY_ICONS.cafe;
    const privateTag = isPrivatePlace(place);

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
      metaItems.push(`
        <li>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
          <span dir="ltr">${escapeHtml(place.opening_hours)}</span>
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

    const visibleTags = (Array.isArray(place.tags) ? place.tags : [])
      .filter((t) => t !== "private" && t !== "mid_range")
      .slice(0, 4);

    const tagsHtml = visibleTags.length
      ? `<div class="tag-list">${visibleTags
          .map((t) => `<span class="tag-chip">${escapeHtml(getTagLabel(t))}</span>`)
          .join("")}</div>`
      : "";

    const mapUrl =
      typeof place.lat === "number" && typeof place.lng === "number"
        ? `https://www.openstreetmap.org/?mlat=${encodeURIComponent(place.lat)}&mlon=${encodeURIComponent(place.lng)}#map=17/${encodeURIComponent(place.lat)}/${encodeURIComponent(place.lng)}`
        : null;
    const websiteUrl = safeUrl(place.website);

    return `
      <article class="place-card">
        <div class="place-card__banner place-card__banner--${escapeHtml(cat)}">
          <div class="place-card__top-row">
            <span class="cat-badge">${escapeHtml(getCategoryLabel(cat))}</span>
            ${privateTag ? `<span class="private-badge">دخول خاص</span>` : ""}
          </div>
          <div class="place-card__icon-wrap" aria-hidden="true">${icon}</div>
        </div>

        <div class="place-card__body">
          <h2 class="place-card__title">${escapeHtml(title)}</h2>
          ${altName ? `<p class="place-card__alt-name" dir="ltr">${escapeHtml(altName)}</p>` : ""}

          <div class="price-row">
            <span class="price-row__value">${escapeHtml(formatPrice(place.estimated_price_per_person))}</span>
            <span class="price-row__note">تقديري</span>
          </div>

          ${metaItems.length ? `<ul class="meta-list">${metaItems.join("")}</ul>` : ""}
          ${tagsHtml}

          <div class="place-card__footer">
            ${
              mapUrl
                ? `<a class="card-link" href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer">المكان على الخريطة</a>`
                : ""
            }
            ${
              websiteUrl
                ? `<a class="card-link card-link--secondary" href="${escapeHtml(websiteUrl)}" target="_blank" rel="noopener noreferrer">الموقع</a>`
                : ""
            }
          </div>
        </div>
      </article>
    `;
  }

  function render() {
    renderFilters();
    const baseCount = getBasePlaces().length;
    const filtered = getFilteredPlaces();

    els.summary.textContent = `متاح حالياً ${state.places.length} مكان متحدث تلقائيًا من data/places.json (أي مكان جديد بيتضاف بيظهر هنا فورًا).`;
    els.resultsCount.textContent =
      filtered.length === baseCount
        ? `عرض ${filtered.length} مكان`
        : `عرض ${filtered.length} من ${baseCount} مكان`;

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
      els.summary.textContent = "تعذر تحميل قائمة الأماكن حالياً.";
      els.errorMessage.textContent = `حصل خطأ أثناء قراءة data/places.json (${err.message}).`;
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

  els.hidePrivate.addEventListener("change", () => {
    state.hidePrivate = els.hidePrivate.checked;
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
