/* ===== WHAT'S THE PLAN? — Dynamic Location-Based Outings Controller ===== */
(() => {
  const FAVORITES_KEY = "wtp_favorites";
  const PREFS_KEY = "wtp_user_selection_v1";
  const api = window.WTPOverpass;
  const reportsApi = window.WTPReports;
  const egLoc = window.WTPEgyptLocations;
  if (!api) return;

  function loadUserSelection() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  }

  function saveUserSelection() {
    try {
      const selectedAreaObj =
        state.selectedAreaId && Array.isArray(state.currentGovAreas)
          ? state.currentGovAreas.find((a) => a.id === state.selectedAreaId) || null
          : confirmedManualSelection?.areaObj || null;
      const payload = {
        selectedGovId: state.selectedGovId || confirmedManualSelection?.govId || null,
        selectedAreaId: state.selectedAreaId || confirmedManualSelection?.areaId || null,
        selectedAreaObj: selectedAreaObj
          ? {
              id: selectedAreaObj.id,
              name: selectedAreaObj.name,
              lat: selectedAreaObj.lat,
              lng: selectedAreaObj.lng,
            }
          : null,
        userLocation: state.userLocation
          ? {
              lat: state.userLocation.lat,
              lng: state.userLocation.lng,
              label: state.userLocation.label,
              isManual: Boolean(state.userLocation.isManual),
            }
          : null,
        gpsLocation: state.gpsLocation
          ? {
              lat: state.gpsLocation.lat,
              lng: state.gpsLocation.lng,
              label: state.gpsLocation.label || "موقعك الحالي",
            }
          : null,
        radiusKm: state.radiusKm,
        activeCategory: state.activeCategory,
        search: state.search,
        favoritesOnly: Boolean(state.favoritesOnly),
        verifiedOnly: Boolean(state.verifiedOnly),
      };
      localStorage.setItem(PREFS_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }

  const savedPrefs = loadUserSelection();
  const initialGps =
    savedPrefs?.gpsLocation ||
    (api.getSessionGpsLocation ? api.getSessionGpsLocation() : null);
  if (initialGps && api.saveSessionGpsLocation) {
    api.saveSessionGpsLocation(initialGps);
  }

  const state = {
    gpsLocation: initialGps, // موقع المستخدم الحقيقي (لا يُستبدل عند البحث في محافظة أخرى)
    userLocation: null, // مركز البحث الحالي (قد يكون الموقع الحقيقي أو منطقة مختارة مثل الإسكندرية)
    selectedGovId: null,
    selectedAreaId: null,
    currentGovAreas: [],
    areaFetchToken: 0,
    fetchToken: 0,
    searchAbortController: null,
    bgRefreshTimer: null,
    bgRefreshAttempt: 0,
    isRefreshingInBackground: false,
    radiusKm: 5,
    places: [],
    activeCategory: "all",
    search: "",
    favoritesOnly: false,
    verifiedOnly: false,
    favorites: loadFavorites(),
    favoriteSnapshots: api.loadFavoriteSnapshots ? api.loadFavoriteSnapshots() : {},
    favoritesLoading: false,
    favoritesHydratedIds: new Set(),
    hiddenPlaces: api.loadHiddenPlaces(),
    cloudHiddenIds: new Set(),
    map: null,
    userLayer: null,
    markersLayer: null,
    markersById: new Map(),
    generatedPlans: [],
    lastFetchMeta: null,
  };
  let confirmedManualSelection = null;
  const BG_REFRESH_DELAYS_MS = [15000, 30000, 60000];

  function cancelPendingSearch() {
    if (state.bgRefreshTimer) {
      clearTimeout(state.bgRefreshTimer);
      state.bgRefreshTimer = null;
    }
    state.bgRefreshAttempt = 0;
    state.isRefreshingInBackground = false;
    if (state.searchAbortController) {
      try { state.searchAbortController.abort(); } catch {}
      state.searchAbortController = null;
    }
  }

  function formatTimestampAr(value) {
    if (!value) return null;
    const ms = typeof value === "number" ? value : Date.parse(value);
    if (!Number.isFinite(ms)) return null;
    try {
      return new Intl.DateTimeFormat("ar-EG", {
        dateStyle: "short",
        timeStyle: "short",
      }).format(new Date(ms));
    } catch {
      return new Date(ms).toISOString().slice(0, 16).replace("T", " ");
    }
  }

  const els = {
    summary: document.getElementById("places-summary"),
    locationPanel: document.getElementById("location-panel"),
    locationStatus: document.getElementById("location-status"),
    locateBtn: document.getElementById("locate-btn"),
    idleLocateBtn: document.getElementById("idle-locate-btn"),
    manualWrap: document.getElementById("manual-area-wrap"),
    govPickerToggle: document.getElementById("gov-picker-toggle"),
    govPickerSummary: document.getElementById("gov-picker-summary"),
    areaPickerToggle: document.getElementById("area-picker-toggle"),
    areaPickerSummary: document.getElementById("area-picker-summary"),
    clearLocationBtn: document.getElementById("clear-location-btn"),
    pickerPanel: document.getElementById("location-picker-panel"),
    stepGov: document.getElementById("picker-step-gov"),
    stepArea: document.getElementById("picker-step-area"),
    govSearch: document.getElementById("gov-search-input"),
    govList: document.getElementById("gov-list"),
    backToGovBtn: document.getElementById("picker-back-to-gov"),
    selectedGovTitle: document.getElementById("selected-gov-title"),
    areasCountBadge: document.getElementById("areas-count-badge"),
    areaSearch: document.getElementById("area-search-input"),
    areasLoadingNote: document.getElementById("areas-loading-note"),
    areaList: document.getElementById("area-list"),
    radiusBtns: [...document.querySelectorAll("[data-radius]")],
    filterBar: document.getElementById("filter-bar"),
    searchInput: document.getElementById("search-input"),
    favFilterBtn: document.getElementById("fav-filter-btn"),
    favCount: document.getElementById("fav-count"),
    clearAllBtn: document.getElementById("clear-all-btn"),
    verifiedToggle: document.getElementById("verified-only-toggle"),
    restoreHiddenBtn: document.getElementById("restore-hidden-btn"),
    resultsCount: document.getElementById("results-count"),
    cacheNote: document.getElementById("cache-note"),
    mapCount: document.getElementById("map-count"),
    mapEl: document.getElementById("places-map"),
    mapFallback: document.getElementById("map-fallback"),
    grid: document.getElementById("places-grid"),
    idle: document.getElementById("idle-state"),
    loading: document.getElementById("loading-state"),
    loadingText: document.getElementById("loading-text"),
    error: document.getElementById("error-state"),
    errorMessage: document.getElementById("error-message"),
    empty: document.getElementById("empty-state"),
    emptyTitle: document.getElementById("empty-title"),
    emptyDesc: document.getElementById("empty-desc"),
    refreshBtn: document.getElementById("refresh-btn"),
    retryBtn: document.getElementById("retry-btn"),
    resetBtn: document.getElementById("reset-filters-btn"),
    plannerForm: document.getElementById("planner-form"),
    planBudget: document.getElementById("plan-budget"),
    planPeople: document.getElementById("plan-people"),
    planType: document.getElementById("plan-type"),
    planDistance: document.getElementById("plan-distance"),
    planStops: document.getElementById("plan-stops"),
    plansGrid: document.getElementById("plans-grid"),
    savedPlansWrap: document.getElementById("saved-plans-wrap"),
    savedPlansGrid: document.getElementById("saved-plans-grid"),
  };

  const escapeHtml = (value) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const getCategoryLabel = (cat) => api.CATEGORY_META[cat]?.label || cat;
  const getCategoryColor = (cat) => api.CATEGORY_META[cat]?.color || "#14224a";

  function loadFavorites() {
    try {
      const raw = localStorage.getItem(FAVORITES_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  }

  function persistFavorites() {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify([...state.favorites]));
    } catch {
      // Ignore storage errors
    }
  }

  function toggleFavorite(placeId, placeObj = null) {
    if (!placeId) return;
    if (state.favorites.has(placeId)) {
      state.favorites.delete(placeId);
      delete state.favoriteSnapshots[placeId];
      api.removeFavoriteSnapshot?.(placeId);
    } else {
      state.favorites.add(placeId);
      const found =
        placeObj ||
        state.places.find((p) => p.id === placeId) ||
        state.favoriteSnapshots[placeId] ||
        null;
      if (found) {
        const snap = api.saveFavoriteSnapshot?.(found) || found;
        state.favoriteSnapshots[placeId] = snap;
      }
    }
    persistFavorites();
    render();
  }

  function getFavoritePlaces() {
    const byLiveId = new Map();
    for (const p of state.places) {
      if (p && p.id) byLiveId.set(p.id, p);
    }
    const list = [];
    for (const id of state.favorites) {
      const base = byLiveId.get(id) || state.favoriteSnapshots[id] || null;
      if (base) {
        const hasCoords = typeof base.lat === "number" && typeof base.lng === "number";
        const distanceKm =
          hasCoords && state.userLocation
            ? api.haversineKm(state.userLocation, base)
            : typeof base.distance_km === "number"
              ? base.distance_km
              : null;
        list.push({
          ...base,
          distance_km: typeof distanceKm === "number" ? Number(distanceKm.toFixed(2)) : null,
        });
      } else {
        list.push({
          id,
          name: state.favoritesLoading ? "جارٍ تحميل تفاصيل المكان…" : id,
          category: "attraction",
          subcategory: "مكان مفضل",
          lat: null,
          lng: null,
          distance_km: null,
          image: "img/categories/attraction.svg",
          quality: {
            status: "limited_data",
            statusLabel: state.favoritesLoading ? "جارٍ التحميل" : "غير موثّق",
            verified: false,
            suitableForOuting: true,
          },
          _isPlaceholder: true,
        });
      }
    }
    list.sort((a, b) => {
      const da = typeof a.distance_km === "number" ? a.distance_km : 999999;
      const db = typeof b.distance_km === "number" ? b.distance_km : 999999;
      if (da !== db) return da - db;
      return String(a.name || "").localeCompare(String(b.name || ""), "ar");
    });
    return list;
  }

  async function hydrateMissingFavorites() {
    if (!api.fetchPlacesByIds || state.favorites.size === 0) return;
    // Sync latest snapshots in case another tab/page (like place.html) updated them
    if (api.loadFavoriteSnapshots) {
      state.favoriteSnapshots = {
        ...state.favoriteSnapshots,
        ...api.loadFavoriteSnapshots(),
      };
    }
    const byLiveId = new Map(state.places.map((p) => [p.id, p]));
    const missingIds = [];
    for (const id of state.favorites) {
      const live = byLiveId.get(id);
      if (live) {
        if (!state.favoriteSnapshots[id]) {
          const snap = api.saveFavoriteSnapshot?.(live) || live;
          state.favoriteSnapshots[id] = snap;
        }
        continue;
      }
      if (!state.favoriteSnapshots[id] && !state.favoritesHydratedIds.has(id)) {
        missingIds.push(id);
      }
    }
    if (!missingIds.length) return;
    missingIds.forEach((id) => state.favoritesHydratedIds.add(id));
    state.favoritesLoading = true;
    if (state.favoritesOnly) render();
    try {
      const found = await api.fetchPlacesByIds(missingIds, {
        userLocation: state.userLocation,
      });
      for (const place of found) {
        const snap = api.saveFavoriteSnapshot?.(place) || place;
        state.favoriteSnapshots[place.id] = snap;
      }
    } finally {
      state.favoritesLoading = false;
      if (state.favoritesOnly) render();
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

  function setViewState(mode, message) {
    els.idle.hidden = mode !== "idle";
    els.loading.hidden = mode !== "loading";
    els.error.hidden = mode !== "error";
    els.empty.hidden = mode !== "empty";
    if (mode === "loading" && message) els.loadingText.textContent = message;
    if (mode === "error" && message) els.errorMessage.textContent = message;
    if (mode !== "results") els.grid.innerHTML = "";
  }

  function setLocationStatus(text, tone = "info") {
    els.locationStatus.textContent = text;
    els.locationPanel.classList.toggle("is-warn", tone === "warn");
    els.locationPanel.classList.toggle("is-ready", tone === "ready");
    els.manualWrap.classList.toggle("is-highlighted", tone === "warn");
  }

  function normalizeAr(str) {
    return egLoc?.normalizeArabic ? egLoc.normalizeArabic(str) : String(str || "").trim().toLowerCase();
  }

  function isSearchingDifferentArea() {
    if (!state.userLocation?.isManual) return false;
    if (!state.gpsLocation) return true;
    return api.haversineKm(state.gpsLocation, state.userLocation) > 1;
  }

  // دائمًا نمرّر الموقع الحقيقي فقط لـ Google Maps (ولو مش متاح نسيب origin فارغ فيستخدم Google Maps موقع الجهاز تلقائيًا)
  function getDirectionsOrigin() {
    return state.gpsLocation || null;
  }

  function syncPickerButtons() {
    const gov = egLoc?.getGovernorateById(state.selectedGovId);
    const area = state.currentGovAreas.find((a) => a.id === state.selectedAreaId);

    if (els.govPickerSummary) {
      els.govPickerSummary.textContent = gov
        ? `المحافظة: ${gov.name}`
        : "اختر المحافظة (27 محافظة)";
    }
    if (els.govPickerToggle) {
      els.govPickerToggle.classList.toggle("has-value", Boolean(gov));
    }

    if (els.areaPickerToggle) {
      els.areaPickerToggle.hidden = !gov;
      els.areaPickerToggle.classList.toggle("has-value", Boolean(area));
    }
    if (els.areaPickerSummary) {
      els.areaPickerSummary.textContent = area
        ? `المنطقة: ${area.name}`
        : "اختر المنطقة / المدينة";
    }

    if (els.clearLocationBtn) {
      els.clearLocationBtn.hidden = !gov && !area;
    }
  }

  function closeAllPickers() {
    if (!state.selectedAreaId && confirmedManualSelection) {
      state.areaFetchToken++;
      state.selectedGovId = confirmedManualSelection.govId;
      state.selectedAreaId = confirmedManualSelection.areaId;
      state.currentGovAreas = confirmedManualSelection.areas;
      if (els.areasLoadingNote) els.areasLoadingNote.hidden = true;
      syncPickerButtons();
    }
    if (els.pickerPanel) els.pickerPanel.hidden = true;
    if (els.stepGov) els.stepGov.hidden = true;
    if (els.stepArea) els.stepArea.hidden = true;
    if (els.govPickerToggle) els.govPickerToggle.setAttribute("aria-expanded", "false");
    if (els.areaPickerToggle) els.areaPickerToggle.setAttribute("aria-expanded", "false");
  }

  function openGovDropdown() {
    if (els.pickerPanel) els.pickerPanel.hidden = false;
    if (els.stepGov) els.stepGov.hidden = false;
    if (els.stepArea) els.stepArea.hidden = true;
    if (els.govPickerToggle) els.govPickerToggle.setAttribute("aria-expanded", "true");
    if (els.areaPickerToggle) els.areaPickerToggle.setAttribute("aria-expanded", "false");
    renderGovList();
  }

  function openAreaDropdown() {
    if (!state.selectedGovId) {
      openGovDropdown();
      return;
    }
    if (els.pickerPanel) els.pickerPanel.hidden = false;
    if (els.stepGov) els.stepGov.hidden = true;
    if (els.stepArea) els.stepArea.hidden = false;
    if (els.govPickerToggle) els.govPickerToggle.setAttribute("aria-expanded", "false");
    if (els.areaPickerToggle) els.areaPickerToggle.setAttribute("aria-expanded", "true");
    renderAreaList();
  }

  function renderGovList() {
    if (!els.govList || !egLoc) return;
    const q = normalizeAr(els.govSearch?.value || "");
    const entries = egLoc.GOVERNORATES.map((gov) => {
      const govMatch = !q || normalizeAr(gov.name).includes(q);
      const matchedArea = q && !govMatch
        ? gov.areas.find((a) => normalizeAr(a.name).includes(q))
        : null;
      return { gov, govMatch, matchedArea };
    }).filter((item) => item.govMatch || Boolean(item.matchedArea));

    if (!entries.length) {
      els.govList.innerHTML = `<li class="picker-empty">مفيش محافظة أو مدينة مطابقة لبحثك</li>`;
      return;
    }
    els.govList.innerHTML = entries
      .map(({ gov, matchedArea }) => {
        const selected = gov.id === state.selectedGovId ? "is-selected" : "";
        const hint = matchedArea
          ? ` (${matchedArea.name})`
          : gov.id === "red-sea"
            ? " (الغردقة، الجونة…)"
            : gov.id === "south-sinai"
              ? " (شرم الشيخ، دهب…)"
              : "";
        return `
          <li class="picker-list__item" role="option" aria-selected="${gov.id === state.selectedGovId}">
            <button type="button" class="picker-item-btn ${selected}" data-gov-id="${escapeHtml(gov.id)}">
              <span>${escapeHtml(gov.name)}${hint ? `<small style="display:block;font-size:0.72rem;font-weight:700;opacity:0.72">${escapeHtml(hint.trim())}</small>` : ""}</span>
              <span class="picker-item-meta">${gov.areas.length}+</span>
            </button>
          </li>
        `;
      })
      .join("");
  }

  function renderAreaList() {
    if (!els.areaList) return;
    const q = normalizeAr(els.areaSearch?.value || "");
    const matches = state.currentGovAreas.filter((a) => !q || normalizeAr(a.name).includes(q));
    if (els.areasCountBadge) {
      els.areasCountBadge.textContent = `${state.currentGovAreas.length} منطقة`;
    }
    if (!matches.length) {
      els.areaList.innerHTML = `<li class="picker-empty">مفيش منطقة مطابقة داخل المحافظة</li>`;
      return;
    }
    els.areaList.innerHTML = matches
      .map((area) => {
        const selected = area.id === state.selectedAreaId ? "is-selected" : "";
        return `
          <li class="picker-list__item" role="option" aria-selected="${area.id === state.selectedAreaId}">
            <button type="button" class="picker-item-btn ${selected}" data-area-id="${escapeHtml(area.id)}">
              <span>${escapeHtml(area.name)}</span>
            </button>
          </li>
        `;
      })
      .join("");
  }

  async function selectGovernorate(govId) {
    if (!egLoc) return;
    const gov = egLoc.getGovernorateById(govId);
    if (!gov) return;

    if (state.selectedGovId === gov.id) {
      openAreaDropdown();
      els.areaSearch?.focus();
      return;
    }

    state.selectedGovId = gov.id;
    state.selectedAreaId = null;
    state.currentGovAreas = [...gov.areas];
    if (els.selectedGovTitle) els.selectedGovTitle.textContent = `مناطق محافظة ${gov.name}`;
    if (els.areaSearch) els.areaSearch.value = "";
    syncPickerButtons();
    openAreaDropdown();
    els.areaSearch?.focus();

    // جلب أكبر عدد ممكن من المناطق الحقيقية داخل المحافظة لحظيًا من OpenStreetMap مع الكاش
    const token = ++state.areaFetchToken;
    if (els.areasLoadingNote) els.areasLoadingNote.hidden = false;
    try {
      const merged = await egLoc.fetchOsmAreasForGov(gov);
      if (token !== state.areaFetchToken) return;
      state.currentGovAreas = merged;
      renderAreaList();
    } finally {
      if (token === state.areaFetchToken && els.areasLoadingNote) {
        els.areasLoadingNote.hidden = true;
      }
    }
  }

  function clearManualSelection() {
    confirmedManualSelection = null;
    state.areaFetchToken++;
    if (els.areasLoadingNote) els.areasLoadingNote.hidden = true;
    state.selectedGovId = null;
    state.selectedAreaId = null;
    state.currentGovAreas = [];
    if (els.govSearch) els.govSearch.value = "";
    if (els.areaSearch) els.areaSearch.value = "";
    closeAllPickers();
    syncPickerButtons();

    if (state.gpsLocation) {
      saveUserSelection();
      applyLocation(
        state.gpsLocation.lat,
        state.gpsLocation.lng,
        "موقعك الحالي",
        false,
      );
      saveUserSelection();
    } else {
      cancelPendingSearch();
      state.fetchToken++;
      state.userLocation = null;
      state.places = [];
      state.lastFetchMeta = null;
      saveUserSelection();
      setLocationStatus(
        "تم إلغاء الاختيار. اضغط \"اكتشف أماكن قريبة مني\" أو اختر المحافظة للبحث في أي مكان في مصر.",
        "info",
      );
      els.summary.textContent = "اسمح بالوصول لموقعك أو اختار منطقتك يدويًا لاكتشاف الأماكن الحقيقية حواليك.";
      setViewState("idle");
      render();
    }
  }

  function populateManualAreas() {
    renderGovList();
    syncPickerButtons();
    closeAllPickers(); // كل القوائم مخفية افتراضيًا لحين ضغط المستخدم
  }

  function updateRadiusButtons() {
    els.radiusBtns.forEach((btn) => {
      const r = Number(btn.getAttribute("data-radius"));
      btn.classList.toggle("is-active", r === state.radiusKm);
    });
    if (els.planDistance) els.planDistance.value = String(state.radiusKm);
  }

  /* ---------- Interactive Leaflet + OpenStreetMap ---------- */
  function ensureMap() {
    if (state.map) return state.map;
    if (!window.L || !els.mapEl) {
      els.mapEl.hidden = true;
      els.mapFallback.hidden = false;
      return null;
    }

    try {
      const map = window.L.map(els.mapEl, { scrollWheelZoom: false }).setView(
        [30.015, 31.18],
        11,
      );
      window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
      }).addTo(map);

      state.userLayer = window.L.layerGroup().addTo(map);
      state.markersLayer = window.L.layerGroup().addTo(map);
      state.map = map;
      els.mapFallback.hidden = true;
      return map;
    } catch {
      els.mapEl.hidden = true;
      els.mapFallback.hidden = false;
      return null;
    }
  }

  function highlightCard(placeId) {
    const safeId = CSS.escape(placeId);
    const card = els.grid.querySelector(`[data-place-card="${safeId}"]`);
    if (!card) return;
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    card.classList.remove("is-highlighted");
    void card.offsetWidth;
    card.classList.add("is-highlighted");
    setTimeout(() => card.classList.remove("is-highlighted"), 2000);
  }

  function updateMap(places) {
    const map = ensureMap();
    if (!map || !state.userLayer || !state.markersLayer) return;

    state.userLayer.clearLayers();
    state.markersLayer.clearLayers();
    state.markersById.clear();

    const bounds = [];

    if (state.userLocation) {
      const { lat, lng, label } = state.userLocation;
      const userIcon = window.L.divIcon({
        className: "wtp-user-marker",
        html: `<span class="wtp-user-dot"></span><span class="wtp-user-pulse"></span>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      if (!state.favoritesOnly) {
        window.L.circle([lat, lng], {
          radius: state.radiusKm * 1000,
          color: "#0fb6da",
          weight: 2,
          fillColor: "#19c8e6",
          fillOpacity: 0.08,
        }).addTo(state.userLayer);
      }

      window.L.marker([lat, lng], { icon: userIcon, zIndexOffset: 1000 })
        .bindPopup(`<div class="map-popup" dir="rtl"><strong>${escapeHtml(label || "موقعك الحالي")}</strong><p class="map-popup__loc">${state.favoritesOnly ? "عرض جميع المفضلة من أي منطقة" : `نطاق البحث: ${state.radiusKm} كم`}</p></div>`)
        .addTo(state.userLayer);

      bounds.push([lat, lng]);
    }

    places.forEach((place) => {
      if (typeof place.lat !== "number" || typeof place.lng !== "number") return;
      const color = getCategoryColor(place.category);
      const markerIcon = window.L.divIcon({
        className: "wtp-marker",
        html: `<span class="wtp-marker__pin" style="background:${color}"></span>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        popupAnchor: [0, -11],
      });

      const detailsUrl = `pages/place.html?id=${encodeURIComponent(place.id)}`;
      const dirUrl = api.buildDirectionsUrl(place, getDirectionsOrigin());
      const distText = api.formatDistance(place.distance_km);
      const fromGpsKm =
        isSearchingDifferentArea() && state.gpsLocation
          ? api.haversineKm(state.gpsLocation, place)
          : null;
      const v = place.verification;
      const vBadge = v
        ? `<span class="verify-pill verify-pill--${escapeHtml(v.level)}">${escapeHtml(v.label)}</span>`
        : "";

      const popupEl = document.createElement("div");
      popupEl.className = "map-popup";
      popupEl.setAttribute("dir", "rtl");
      popupEl.innerHTML = `
        <div class="map-popup__top">
          <span class="map-popup__cat">${escapeHtml(place.subcategory || getCategoryLabel(place.category))}</span>
          <span class="map-popup__dist">${escapeHtml(distText)}</span>
        </div>
        <h3 class="map-popup__title">${escapeHtml(place.name)}</h3>
        ${vBadge ? `<div style="margin:4px 0">${vBadge}</div>` : ""}
        ${typeof fromGpsKm === "number" ? `<p class="map-popup__loc" style="color:#087a90">~${escapeHtml(api.formatDistance(fromGpsKm))} من موقعك الحالي</p>` : ""}
        ${place.address ? `<p class="map-popup__loc">${escapeHtml(place.address)}</p>` : ""}
        <div class="map-popup__actions">
          <button type="button" class="map-popup__btn" data-jump-card="${escapeHtml(place.id)}">عرض البطاقة</button>
          <a class="map-popup__link" href="${escapeHtml(detailsUrl)}">التفاصيل</a>
          ${dirUrl ? `<a class="map-popup__link map-popup__link--alt" href="${escapeHtml(dirUrl)}" target="_blank" rel="noopener noreferrer">${isSearchingDifferentArea() ? "المسار من موقعك" : "الاتجاهات"}</a>` : ""}
        </div>
      `;

      popupEl.addEventListener("click", (e) => {
        const jumpBtn = e.target.closest("[data-jump-card]");
        if (jumpBtn) highlightCard(jumpBtn.getAttribute("data-jump-card"));
      });

      const marker = window.L.marker([place.lat, place.lng], { icon: markerIcon }).bindPopup(popupEl);
      state.markersLayer.addLayer(marker);
      state.markersById.set(place.id, marker);
      bounds.push([place.lat, place.lng]);
    });

    els.mapCount.textContent = state.userLocation
      ? `${places.length} مكان حقيقي ضمن ${state.radiusKm} كم — اضغط على أي علامة للتفاصيل`
      : "حدد موقعك أو اختار منطقة لعرض الأماكن القريبة على الخريطة";

    if (bounds.length === 1) {
      map.setView(bounds[0], 13);
    } else if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [32, 32], maxZoom: 15 });
    }
  }

  /* ---------- Filtering & Rendering ---------- */
  function getEligiblePlaces() {
    if (state.favoritesOnly) {
      // في وضع المفضلة نعرض كل الأماكن التي فضّلها المستخدم مهما كان موقعها أو حالة توثيقها
      return getFavoritePlaces();
    }
    return state.places.filter((place) => {
      if (state.hiddenPlaces.has(place.id)) return false;
      if (state.cloudHiddenIds.has(place.id)) return false;
      if (reportsApi?.isHiddenByReports?.(place.id) && !window.SpotlySupabase?.isConfigured?.()) return false;
      // لا نعرض الأماكن المستبعدة أو المحتاجة مراجعة في النتائج الافتراضية
      if (place.quality && place.quality.suitableForOuting === false) return false;
      if (place.quality?.status === "excluded" || place.quality?.status === "needs_review") return false;
      if (state.verifiedOnly && !(place.quality?.status === "verified" || place.verification?.verified)) return false;
      return true;
    });
  }

  function getFilteredPlaces() {
    const query = normalizeAr(state.search);
    return getEligiblePlaces().filter((place) => {
      if (state.favoritesOnly && !state.favorites.has(place.id)) return false;
      if (state.activeCategory !== "all" && place.category !== state.activeCategory) return false;
      if (!query) return true;
      const childTerms = Array.isArray(place.containedVenues)
        ? place.containedVenues.flatMap((v) => [
            v.name,
            v.name_en,
            v.subcategory,
            ...(Array.isArray(v.aliases) ? v.aliases : []),
          ])
        : [];
      const haystack = normalizeAr(
        [
          place.name,
          place.name_ar,
          place.name_en,
          ...(Array.isArray(place.aliases) ? place.aliases : []),
          place.subcategory,
          getCategoryLabel(place.category),
          place.address,
          place.district,
          place.city,
          place.governorateName,
          place.cuisine,
          place.parentPlaceName,
          ...childTerms,
        ]
          .filter(Boolean)
          .join(" "),
      );
      return haystack.includes(query);
    });
  }

  function renderFilters() {
    const eligible = getEligiblePlaces();
    const counts = { all: eligible.length };
    eligible.forEach((p) => {
      counts[p.category] = (counts[p.category] || 0) + 1;
    });

    const categories = Object.keys(api.CATEGORY_META).sort(
      (a, b) => (api.CATEGORY_META[a].order ?? 99) - (api.CATEGORY_META[b].order ?? 99),
    );

    els.filterBar.innerHTML = categories
      .map((cat) => {
        const count = counts[cat] || 0;
        const active = cat === state.activeCategory ? "is-active" : "";
        const emptyCls = cat !== "all" && count === 0 ? "is-empty" : "";
        return `
          <button type="button" class="filter-chip ${active} ${emptyCls}" data-category="${escapeHtml(cat)}" role="tab" aria-selected="${cat === state.activeCategory}">
            <span>${escapeHtml(getCategoryLabel(cat))}</span>
            <span class="filter-chip__count">${count}</span>
          </button>
        `;
      })
      .join("");

    els.favCount.textContent = String(state.favorites.size);
    els.favFilterBtn.classList.toggle("is-active", state.favoritesOnly);
    els.favFilterBtn.setAttribute("aria-pressed", String(state.favoritesOnly));
    if (els.restoreHiddenBtn) {
      els.restoreHiddenBtn.hidden = state.hiddenPlaces.size === 0;
      els.restoreHiddenBtn.textContent = `استعادة المخفية (${state.hiddenPlaces.size})`;
    }
    els.clearAllBtn.hidden =
      state.activeCategory === "all" && !state.search.trim() && !state.favoritesOnly;
  }

  function renderCard(place) {
    const detailsUrl = `pages/place.html?id=${encodeURIComponent(place.id)}`;
    const hasCoords = typeof place.lat === "number" && typeof place.lng === "number";
    const distText = hasCoords
      ? api.formatDistance(place.distance_km)
      : place.areaScoped
        ? `${place.city || place.district || "6 أكتوبر"} · الإحداثيات قيد التأكيد`
        : api.formatDistance(place.distance_km);
    const parentName = place.quality?.parentPlaceName || place.quality?.visitability?.parentPlaceName || place.parentPlaceName || null;
    const categoryText = parentName
      ? `${place.subcategory || getCategoryLabel(place.category)} · داخل ${parentName}`
      : place.subcategory || getCategoryLabel(place.category);
    const entryHint =
      place.quality?.visitability?.status === "unknown" && parentName
        ? " · الدخول يحتاج تأكيدًا"
        : place.quality?.visitability?.status === "restricted"
          ? " · دخول مقيد"
          : "";

    const metaParts = [];
    if (distText) metaParts.push(distText + entryHint);
    if (state.favoritesOnly) {
      const locLabel = [place.city, place.governorateName].filter(Boolean).join("، ");
      if (locLabel && !String(distText || "").includes(locLabel)) metaParts.push(locLabel);
      const qStatus = place.quality?.status;
      const statusText =
        qStatus === "verified" || place.verification?.verified
          ? "موثّق"
          : qStatus === "excluded"
            ? "مستبعد من النتائج العامة"
            : qStatus === "needs_review"
              ? "يحتاج مراجعة"
              : qStatus === "limited_data"
                ? "بيانات محدودة"
                : "غير موثّق";
      metaParts.push(statusText);
    }
    const metaLine = metaParts.join(" · ");
    const isFav = state.favorites.has(place.id);
    const hiddenByReports = Boolean(reportsApi?.isHiddenByReports?.(place.id));

    return `
      <article class="place-card" data-place-card="${escapeHtml(place.id)}">
        <div class="place-card__header">
          <div class="place-card__media">
            <img src="${escapeHtml(place.image)}" alt="" loading="lazy">
          </div>
          <div class="place-card__heading">
            <span class="place-card__category">${escapeHtml(categoryText)}</span>
            <h2 class="place-card__title">${escapeHtml(place.name)}</h2>
            ${metaLine ? `<span class="place-card__distance">${escapeHtml(metaLine)}</span>` : ""}
            ${
              hiddenByReports
                ? `<p class="report-hidden-note report-hidden-note--card">مخفي من البحث والخريطة بسبب البلاغات</p>`
                : ""
            }
          </div>
        </div>

        <div class="place-card__footer">
          <a class="card-link" href="${escapeHtml(detailsUrl)}">التفاصيل</a>
          ${
            state.favoritesOnly
              ? `<button type="button" class="fav-btn ${isFav ? "is-saved" : ""}" data-fav-id="${escapeHtml(place.id)}" aria-pressed="${isFav}" aria-label="${isFav ? "إزالة من المفضلة" : "حفظ في المفضلة"}" title="${isFav ? "إزالة من المفضلة" : "حفظ في المفضلة"}">♥</button>`
              : ""
          }
        </div>
      </article>
    `;
  }

  function render() {
    renderFilters();
    if (!state.userLocation && !state.favoritesOnly) {
      els.resultsCount.textContent = "";
      els.cacheNote.hidden = true;
      updateMap([]);
      return;
    }

    const eligible = getEligiblePlaces();
    const filtered = getFilteredPlaces();
    if (state.favoritesOnly) {
      const loadingHint = state.favoritesLoading ? " · جارٍ تحميل تفاصيل بعض الأماكن المحفوظة…" : "";
      els.resultsCount.textContent =
        filtered.length === eligible.length
          ? `المفضلة (${filtered.length} مكان) — تظهر جميع الأماكن المفضلة من أي منطقة، موثّقة أو غير موثّقة${loadingHint}`
          : `عرض ${filtered.length} من ${eligible.length} مكان في المفضلة${loadingHint}`;
      els.cacheNote.hidden = true;
    } else {
      const excludedCount = state.places.length - eligible.length;
      const excludedSuffix =
        excludedCount > 0 ? ` (تم إخفاء ${excludedCount} عنصر غير مؤكد أو مخفي يدويًا)` : "";

      els.resultsCount.textContent =
        filtered.length === eligible.length
          ? `مرتّبة من الأقرب للأبعد — ${filtered.length} مكان${excludedSuffix}`
          : `عرض ${filtered.length} من ${eligible.length} مكان${excludedSuffix}`;
    }

    if (!state.favoritesOnly && state.lastFetchMeta) {
      const meta = state.lastFetchMeta;
      const realTime = formatTimestampAr(meta.snapshotTimestamp || meta.fetchedAt);
      let baseNote;
      if (state.isRefreshingInBackground) {
        baseNote = meta.isFallback
          ? `تم عرض بيانات محفوظة بسبب تعذر الاتصال${realTime ? ` (آخر لقطة: ${realTime})` : ""} · جاري تحديث النتائج…`
          : `جاري تحديث النتائج…`;
      } else if (meta.isFallback || meta.sourceType === "local-snapshot") {
        baseNote = realTime
          ? `تم عرض بيانات محفوظة بسبب تعذر الاتصال — آخر لقطة: ${realTime}`
          : "تم عرض بيانات محفوظة بسبب تعذر الاتصال";
      } else if (meta.fromCache || meta.sourceType === "cache") {
        baseNote = realTime
          ? `نتائج حية محفوظة مؤقتًا من آخر تحديث (${realTime})`
          : "نتائج حية محفوظة مؤقتًا لتسريع العرض";
      } else {
        baseNote = realTime
          ? `تم تحميل نتائج حية من OpenStreetMap (${realTime})`
          : "تم تحميل نتائج حية من OpenStreetMap";
      }
      const osmMapUrl =
        typeof state.userLocation?.lat === "number" && typeof state.userLocation?.lng === "number"
          ? `https://www.openstreetmap.org/#map=16/${state.userLocation.lat.toFixed(5)}/${state.userLocation.lng.toFixed(5)}`
          : null;
      els.cacheNote.innerHTML = osmMapUrl
        ? `${escapeHtml(baseNote)} · لو في مول أو كافيه لسه مش مضاف، تقدر تضيفه على <a href="${escapeHtml(osmMapUrl)}" target="_blank" rel="noopener noreferrer" style="color:#087a90;font-weight:800;text-decoration:underline">OpenStreetMap</a>`
        : escapeHtml(baseNote);
      els.cacheNote.hidden = false;
    }

    if (filtered.length === 0) {
      if (els.emptyTitle && els.emptyDesc) {
        if (state.favoritesOnly) {
          els.emptyTitle.textContent = "مفيش أماكن محفوظة في المفضلة هنا";
          els.emptyDesc.textContent =
            "افتح تفاصيل أي مكان واضغط على علامة القلب لحفظه في المفضلة.";
        } else if (state.activeCategory !== "all" && !state.search.trim()) {
          const catName = getCategoryLabel(state.activeCategory);
          els.emptyTitle.textContent = `لا يوجد ${catName} في هذه المنطقة`;
          els.emptyDesc.textContent = `لم نجد ${catName} مسجّلة ضمن نطاق ${state.radiusKm} كم حوالين ${state.userLocation.label}. جرب توسّع النطاق إلى 10 أو 20 كم أو اختر تصنيفًا آخر.`;
        } else {
          els.emptyTitle.textContent = "لا توجد أماكن ضمن النطاق المحدد.";
          els.emptyDesc.textContent =
            "جرب توسّع نطاق البحث إلى 10 أو 20 كم، أو غيّر كلمة البحث/التصنيف.";
        }
      }
      setViewState("empty");
    } else {
      setViewState("results");
      els.grid.innerHTML = filtered.map(renderCard).join("");
    }

    const mapPlaces = reportsApi?.isHiddenByReports
      ? filtered.filter((p) => !reportsApi.isHiddenByReports(p.id))
      : filtered;
    updateMap(mapPlaces);
  }

  /* ---------- Data Fetching ---------- */
  function filterStrictRadius(places, targetLocation, targetRadiusKm) {
    return (places || []).filter((p) => {
      if (p?.areaScoped) return true;
      const d = api.haversineKm(targetLocation, p);
      return typeof d === "number" && d <= targetRadiusKm + 0.5;
    });
  }

  async function mergeSupabasePlacesAndHidden(basePlaces, targetLocation, targetRadiusKm) {
    const supa = window.SpotlySupabase;
    if (!supa?.isConfigured?.()) return basePlaces;
    try {
      const [hiddenIds, communityPlaces] = await Promise.all([
        supa.fetchHiddenPlaceIds(),
        supa.fetchActiveCommunityPlaces({ userLocation: targetLocation }),
      ]);
      state.cloudHiddenIds = hiddenIds instanceof Set ? hiddenIds : new Set();
      const map = new Map();
      for (const p of basePlaces || []) {
        if (p?.id && !state.cloudHiddenIds.has(p.id)) map.set(p.id, p);
      }
      for (const cp of communityPlaces || []) {
        if (!cp?.id || state.cloudHiddenIds.has(cp.id)) continue;
        const d = api.haversineKm(targetLocation, cp);
        if (typeof d === "number" && d <= targetRadiusKm + 0.5) {
          map.set(cp.id, cp);
        }
      }
      return [...map.values()].sort((a, b) => (a.distance_km ?? 999) - (b.distance_km ?? 999));
    } catch {
      return basePlaces;
    }
  }

  function scheduleBackgroundLiveRefresh(token, targetLocation, targetRadiusKm) {
    if (token !== state.fetchToken) return;
    if (state.bgRefreshAttempt >= BG_REFRESH_DELAYS_MS.length) return;
    const delayMs = BG_REFRESH_DELAYS_MS[state.bgRefreshAttempt++];
    if (state.bgRefreshTimer) clearTimeout(state.bgRefreshTimer);
    state.bgRefreshTimer = setTimeout(async () => {
      state.bgRefreshTimer = null;
      if (token !== state.fetchToken) return;
      if (typeof document !== "undefined" && document.hidden) {
        scheduleBackgroundLiveRefresh(token, targetLocation, targetRadiusKm);
        return;
      }
      const controller = new AbortController();
      state.searchAbortController = controller;
      state.isRefreshingInBackground = true;
      // لا نمسح النتائج المعروضة أثناء محاولة التحديث في الخلفية
      render();
      try {
        const liveResult = await api.fetchLiveNearbyPlaces(
          targetLocation.lat,
          targetLocation.lng,
          targetRadiusKm,
          { signal: controller.signal },
        );
        if (token !== state.fetchToken) return;
        const strictPlaces = filterStrictRadius(liveResult.places, targetLocation, targetRadiusKm);
        const mergedPlaces = await mergeSupabasePlacesAndHidden(strictPlaces, targetLocation, targetRadiusKm);
        if (token !== state.fetchToken) return;
        state.places = mergedPlaces;
        state.isRefreshingInBackground = false;
        state.bgRefreshAttempt = 0;
        state.lastFetchMeta = {
          fromCache: false,
          isFallback: false,
          sourceType: "live",
          fetchedAt: liveResult.fetchedAt,
          snapshotTimestamp: liveResult.snapshotTimestamp,
        };
        if (api.saveSessionState) api.saveSessionState(mergedPlaces, targetLocation);
        els.summary.textContent = `تم تحميل ${mergedPlaces.length} مكان حي ضمن ${targetRadiusKm} كم من ${targetLocation.label}.`;
        render();
      } catch (err) {
        if (token !== state.fetchToken) return;
        if (api.isAbortError?.(err)) return;
        state.isRefreshingInBackground = false;
        render();
        scheduleBackgroundLiveRefresh(token, targetLocation, targetRadiusKm);
      } finally {
        if (state.searchAbortController === controller) {
          state.searchAbortController = null;
        }
      }
    }, delayMs);
  }

  async function loadNearby({ forceRefresh = false } = {}) {
    cancelPendingSearch();

    if (!state.userLocation) {
      state.fetchToken++;
      state.places = [];
      state.lastFetchMeta = null;
      els.grid.innerHTML = "";
      els.resultsCount.textContent = "";
      els.cacheNote.hidden = true;
      updateMap([]);
      setViewState("idle");
      return;
    }

    const token = ++state.fetchToken;
    const controller = new AbortController();
    state.searchAbortController = controller;
    const targetLocation = { ...state.userLocation };
    const targetRadiusKm = state.radiusKm;

    // نمسح النتائج القديمة فورًا عند تغيير المحافظة أو المنطقة أو المسافة
    state.places = [];
    state.lastFetchMeta = null;
    els.grid.innerHTML = "";
    els.resultsCount.textContent = "";
    els.cacheNote.hidden = true;
    updateMap([]);

    setViewState(
      "loading",
      `جاري البحث عن أماكن محدثة ضمن ${targetRadiusKm} كم حوالين ${targetLocation.label}…`,
    );
    els.refreshBtn.disabled = true;

    try {
      const result = await api.fetchNearbyPlaces(
        targetLocation.lat,
        targetLocation.lng,
        targetRadiusKm,
        { forceRefresh, allowLocalFallback: true, signal: controller.signal },
      );
      // تجاهل أي استجابة قديمة وصلت بعد ما المستخدم غيّر المحافظة أو المنطقة أو المسافة
      if (token !== state.fetchToken) return;

      const strictPlaces = filterStrictRadius(result.places, targetLocation, targetRadiusKm);
      const mergedPlaces = await mergeSupabasePlacesAndHidden(strictPlaces, targetLocation, targetRadiusKm);
      if (token !== state.fetchToken) return;
      state.places = mergedPlaces;
      state.lastFetchMeta = {
        fromCache: Boolean(result.fromCache),
        isFallback: Boolean(result.isFallback),
        sourceType: result.sourceType || (result.isFallback ? "local-snapshot" : result.fromCache ? "cache" : "live"),
        fetchedAt: result.fetchedAt,
        snapshotTimestamp: result.snapshotTimestamp || null,
      };
      if (api.saveSessionState) api.saveSessionState(mergedPlaces, targetLocation);

      if (result.isFallback) {
        els.summary.textContent = `تم عرض ${mergedPlaces.length} مكان من آخر لقطة محفوظة ضمن ${targetRadiusKm} كم من ${targetLocation.label} بسبب تعذر الاتصال المباشر.`;
        scheduleBackgroundLiveRefresh(token, targetLocation, targetRadiusKm);
      } else {
        els.summary.textContent = mergedPlaces.length
          ? `تم تحميل ${mergedPlaces.length} مكان ضمن ${targetRadiusKm} كم من ${targetLocation.label}.`
          : `لا توجد أماكن ضمن ${targetRadiusKm} كم من ${targetLocation.label}.`;
      }
      render();
    } catch (err) {
      if (token !== state.fetchToken || api.isAbortError?.(err)) return;
      state.places = [];
      state.lastFetchMeta = null;
      updateMap([]);
      const msg =
        "تعذر البحث عن الأماكن مؤقتًا بسبب مشكلة في الاتصال بخدمة OpenStreetMap، ولم تتوفر بيانات محفوظة مطابقة في هذه المنطقة. هذا لا يعني عدم وجود أماكن — حاول تاني بعد لحظات.";
      setViewState("error", err.message && !/ملقيناش|لا توجد/.test(err.message) ? `${err.message} هذا لا يعني عدم وجود أماكن في المنطقة — حاول تاني بعد لحظات.` : msg);
      els.summary.textContent = "تعذر البحث عن الأماكن مؤقتًا.";
    } finally {
      if (state.searchAbortController === controller) {
        state.searchAbortController = null;
      }
      if (token === state.fetchToken) {
        els.refreshBtn.disabled = false;
      }
    }
  }

  function applyLocation(lat, lng, label, isManual) {
    state.userLocation = { lat, lng, label, isManual };
    const statusText = isManual
      ? `عرض الأماكن داخل: ${label} (نطاق ${state.radiusKm} كم) — زر "الاتجاهات من موقعك" يفتح المسار والوقت الفعلي على Google Maps من موقعك الحالي.`
      : `تم تحديد موقعك بنجاح (${label}) — عرض الأماكن ضمن ${state.radiusKm} كم.`;
    setLocationStatus(statusText, "ready");
    loadNearby();
  }

  function requestUserLocation({ switchToGps = false } = {}) {
    if (!navigator.geolocation) {
      setLocationStatus(
        "المتصفح لا يدعم تحديد الموقع التلقائي — من فضلك اضغط \"اختر المحافظة\" للبحث يدويًا.",
        "warn",
      );
      if (!state.userLocation) setViewState("idle");
      return;
    }

    setLocationStatus("جاري طلب إذن الموقع الجغرافي وتحديد مكانك…", "info");
    if (!state.userLocation || switchToGps) {
      setViewState("loading", "بنحدد موقعك الحالي عبر المتصفح…");
    }
    els.locateBtn.disabled = true;

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        els.locateBtn.disabled = false;
        const gps = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: "موقعك الحالي",
        };
        state.gpsLocation = gps;
        if (api.saveSessionGpsLocation) api.saveSessionGpsLocation(gps);

        const userAlreadyChoseManual =
          Boolean(state.userLocation?.isManual) ||
          Boolean(state.selectedGovId) ||
          Boolean(state.selectedAreaId) ||
          Boolean(confirmedManualSelection);

        if (switchToGps || !userAlreadyChoseManual) {
          confirmedManualSelection = null;
          state.areaFetchToken++;
          state.selectedGovId = null;
          state.selectedAreaId = null;
          state.currentGovAreas = [];
          closeAllPickers();
          syncPickerButtons();
          applyLocation(gps.lat, gps.lng, "موقعك الحالي", false);
          saveUserSelection();
        } else {
          // المستخدم يبحث بالفعل في محافظة/منطقة أخرى — نحتفظ باختياره ونحدّث فقط موقعه الحقيقي لروابط الاتجاهات
          saveUserSelection();
          if (state.userLocation?.isManual) {
            setLocationStatus(
              `عرض الأماكن داخل: ${state.userLocation.label} (نطاق ${state.radiusKm} كم) — تم حفظ موقعك الحالي لحساب المسار والمدة الفعلية على Google Maps.`,
              "ready",
            );
            if (state.lastFetchMeta) render();
          }
        }
      },
      (err) => {
        els.locateBtn.disabled = false;
        let msg =
          "تعذر تحديد موقعك — اضغط \"اختر المحافظة\" للبحث في أي منطقة في مصر.";
        if (err.code === err.PERMISSION_DENIED) {
          msg =
            "تم رفض إذن الموقع (احترمنا اختيارك). اضغط \"اختر المحافظة\" للبحث يدويًا.";
        } else if (err.code === err.TIMEOUT) {
          msg =
            "انتهى وقت تحديد الموقع — جرب مرة أخرى أو اضغط \"اختر المحافظة\" للبحث يدويًا.";
        }
        setLocationStatus(msg, "warn");
        // لا نفتح القوائم تلقائيًا — تظل مختفية حتى يضغط المستخدم بنفسه على زر اختيار المحافظة
        if (!state.userLocation) setViewState("idle");
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }

  /* ---------- Planner UI ---------- */
  function renderPlanCard(plan, isSavedView = false) {
    const shareText = window.WTPPlanner.formatPlanShareText(plan);
    const waUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
    const budgetClass = plan.overBudget ? "plan-badge--warn" : "plan-badge--ok";
    const budgetLabel = plan.overBudget
      ? `تقدير تقريبي أعلى من الميزانية (~${plan.estimatedGroupCost} / ${plan.budgetTotal} ج.م)`
      : `تقدير تقريبي ضمن الميزانية (~${plan.estimatedGroupCost} / ${plan.budgetTotal} ج.م)`;

    const stopsHtml = plan.stops
      .map((stop, idx) => {
        const legNote =
          idx > 0 && typeof plan.legs?.[idx - 1] === "number"
            ? `<span class="stop-leg">يبعد ~${plan.legs[idx - 1]} كم عن المحطة السابقة</span>`
            : `<span class="stop-leg">يبعد ${api.formatDistance(stop.distance_km)} عن موقعك</span>`;
        return `
          <li class="plan-stop">
            <span class="plan-stop__num">${idx + 1}</span>
            <div class="plan-stop__info">
              <a href="pages/place.html?id=${encodeURIComponent(stop.id)}">${escapeHtml(stop.name)}</a>
              <p>${escapeHtml(stop.subcategory || getCategoryLabel(stop.category))} · السعر غير متوفر من المصدر</p>
              ${legNote}
            </div>
          </li>
        `;
      })
      .join("");

    const altHtml =
      Array.isArray(plan.alternatives) && plan.alternatives.length
        ? `<div class="plan-alts">
            <strong>بدائل قريبة أوفر (تقدير فئة فقط):</strong>
            <ul>
              ${plan.alternatives
                .map(
                  (alt) =>
                    `<li>بدل <b>${escapeHtml(alt.replaceName)}</b> جرب <b>${escapeHtml(alt.withPlace.name)}</b></li>`,
                )
                .join("")}
            </ul>
          </div>`
        : "";

    return `
      <article class="plan-card">
        <div class="plan-card__head">
          <div>
            <h3 class="plan-card__title">${escapeHtml(plan.title)}</h3>
            <p class="plan-card__sub">${escapeHtml(plan.subtitle)}</p>
          </div>
          <span class="plan-badge ${budgetClass}">${escapeHtml(budgetLabel)}</span>
        </div>

        <div class="plan-stats">
          <span>المدة: ~${escapeHtml(plan.totalDurationHours)} س</span>
          <span>المسافة بين المحطات: ~${escapeHtml(plan.totalDistanceKm)} كم</span>
          <span>${escapeHtml(plan.people)} أشخاص</span>
        </div>

        <ol class="plan-stops">${stopsHtml}</ol>
        ${altHtml}

        <div class="plan-actions">
          ${
            isSavedView
              ? `<button type="button" class="card-link card-link--secondary" data-delete-plan="${escapeHtml(plan.savedId)}">حذف</button>`
              : `<button type="button" class="card-link" data-save-plan-id="${escapeHtml(plan.id)}">احفظ الخطة</button>`
          }
          <a class="card-link card-link--secondary" href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer">شارك واتساب</a>
          <button type="button" class="card-link card-link--secondary" data-copy-plan="${escapeHtml(shareText)}">نسخ</button>
        </div>
      </article>
    `;
  }

  function renderSavedPlans() {
    if (!window.WTPPlanner) return;
    const saved = window.WTPPlanner.loadSavedPlans();
    if (!saved.length) {
      els.savedPlansWrap.hidden = true;
      els.savedPlansGrid.innerHTML = "";
      return;
    }
    els.savedPlansWrap.hidden = false;
    els.savedPlansGrid.innerHTML = saved.map((p) => renderPlanCard(p, true)).join("");
  }

  /* ---------- Events ---------- */
  els.locateBtn.addEventListener("click", () => requestUserLocation({ switchToGps: true }));
  els.idleLocateBtn.addEventListener("click", () => requestUserLocation({ switchToGps: true }));

  if (els.govPickerToggle) {
    els.govPickerToggle.addEventListener("click", () => {
      const isOpen = els.govPickerToggle.getAttribute("aria-expanded") === "true";
      if (isOpen) closeAllPickers();
      else {
        openGovDropdown();
        els.govSearch?.focus();
      }
    });
  }

  if (els.areaPickerToggle) {
    els.areaPickerToggle.addEventListener("click", () => {
      const isOpen = els.areaPickerToggle.getAttribute("aria-expanded") === "true";
      if (isOpen) closeAllPickers();
      else {
        openAreaDropdown();
        els.areaSearch?.focus();
      }
    });
  }

  if (els.clearLocationBtn) {
    els.clearLocationBtn.addEventListener("click", clearManualSelection);
  }

  if (els.govSearch) {
    els.govSearch.addEventListener("input", renderGovList);
  }

  if (els.areaSearch) {
    els.areaSearch.addEventListener("input", renderAreaList);
  }

  if (els.backToGovBtn) {
    els.backToGovBtn.addEventListener("click", openGovDropdown);
  }

  if (els.govList) {
    els.govList.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-gov-id]");
      if (!btn) return;
      selectGovernorate(btn.getAttribute("data-gov-id"));
    });
  }

  if (els.areaList) {
    els.areaList.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-area-id]");
      if (!btn) return;
      const areaId = btn.getAttribute("data-area-id");
      const area = state.currentGovAreas.find((a) => a.id === areaId);
      const gov = egLoc?.getGovernorateById(state.selectedGovId);
      if (!area || !gov) return;
      state.selectedAreaId = area.id;
      confirmedManualSelection = {
        govId: state.selectedGovId,
        areaId: area.id,
        areaObj: area,
        areas: state.currentGovAreas,
      };
      const fullLabel = `${area.name}، ${gov.name}`;
      syncPickerButtons();
      closeAllPickers(); // تنغلق كل القوائم محتفظة باختيار المستخدم
      applyLocation(area.lat, area.lng, fullLabel, true);
      saveUserSelection();
      els.areaPickerToggle?.focus();
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !els.pickerPanel || els.pickerPanel.hidden) return;
    const activeToggle = els.areaPickerToggle?.getAttribute("aria-expanded") === "true"
      ? els.areaPickerToggle
      : els.govPickerToggle;
    closeAllPickers();
    activeToggle?.focus();
  });

  document.addEventListener("click", (event) => {
    if (!els.pickerPanel || els.pickerPanel.hidden) return;
    if (els.pickerPanel.contains(event.target) || els.manualWrap.contains(event.target)) return;
    closeAllPickers();
  });

  els.radiusBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = Number(btn.getAttribute("data-radius"));
      if (next === state.radiusKm) return;
      state.radiusKm = next;
      updateRadiusButtons();
      saveUserSelection();
      if (state.userLocation) {
        setLocationStatus(
          state.userLocation.isManual
            ? `يتم البحث حول المنطقة المختارة يدويًا: ${state.userLocation.label} (نطاق ${state.radiusKm} كم).`
            : `تم تحديد موقعك بنجاح — عرض الأماكن ضمن ${state.radiusKm} كم.`,
          "ready",
        );
        loadNearby();
      }
    });
  });

  els.filterBar.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-category]");
    if (!btn) return;
    state.activeCategory = btn.getAttribute("data-category") || "all";
    saveUserSelection();
    render();
  });

  els.grid.addEventListener("click", (e) => {
    const favBtn = e.target.closest("[data-fav-id]");
    if (favBtn) {
      toggleFavorite(favBtn.getAttribute("data-fav-id"));
    }
  });

  if (reportsApi?.STORAGE_KEY) {
    window.addEventListener("storage", (e) => {
      if (e.key === reportsApi.STORAGE_KEY) render();
    });
  }

  if (els.verifiedToggle) {
    els.verifiedToggle.addEventListener("change", () => {
      state.verifiedOnly = els.verifiedToggle.checked;
      saveUserSelection();
      render();
    });
  }

  if (els.restoreHiddenBtn) {
    els.restoreHiddenBtn.addEventListener("click", () => {
      state.hiddenPlaces = api.restoreHiddenPlaces();
      render();
    });
  }

  els.searchInput.addEventListener("input", () => {
    state.search = els.searchInput.value;
    saveUserSelection();
    render();
  });

  els.favFilterBtn.addEventListener("click", () => {
    state.favoritesOnly = !state.favoritesOnly;
    if (state.favoritesOnly) {
      state.activeCategory = "all";
      state.favorites = loadFavorites();
      if (api.loadFavoriteSnapshots) {
        state.favoriteSnapshots = api.loadFavoriteSnapshots();
      }
      hydrateMissingFavorites();
    }
    saveUserSelection();
    render();
  });

  const resetFilters = () => {
    state.activeCategory = "all";
    state.search = "";
    state.favoritesOnly = false;
    els.searchInput.value = "";
    saveUserSelection();
    render();
  };
  els.clearAllBtn.addEventListener("click", resetFilters);
  els.resetBtn.addEventListener("click", resetFilters);

  els.refreshBtn.addEventListener("click", () => loadNearby({ forceRefresh: true }));
  els.retryBtn.addEventListener("click", () => loadNearby({ forceRefresh: true }));

  els.plannerForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!state.userLocation || !getEligiblePlaces().length) {
      els.plansGrid.innerHTML = `<p class="section-note">حدد موقعك الأول أو اختار منطقة يدويًا عشان نقدر نقترحلك خطة من الأماكن القريبة الموثّقة.</p>`;
      return;
    }
    const maxDist = Number(els.planDistance.value) || state.radiusKm;
    if (maxDist > state.radiusKm) {
      state.radiusKm = maxDist;
      updateRadiusButtons();
      loadNearby().then(() => runPlanner(maxDist));
      return;
    }
    runPlanner(maxDist);
  });

  function runPlanner(maxDist) {
    state.generatedPlans = window.WTPPlanner.generatePlans(
      getEligiblePlaces(),
      state.userLocation,
      {
        budget: els.planBudget.value,
        people: els.planPeople.value,
        type: els.planType.value,
        maxDistanceKm: maxDist,
        stops: els.planStops.value,
      },
    );
    if (!state.generatedPlans.length) {
      els.plansGrid.innerHTML = `<p class="section-note">مفيش أماكن كافية في نطاق ${maxDist} كم — جرب توسّع المسافة إلى 10 أو 20 كم.</p>`;
      return;
    }
    els.plansGrid.innerHTML = state.generatedPlans
      .map((p) => renderPlanCard(p, false))
      .join("");
  }

  function handlePlanActions(container) {
    container.addEventListener("click", async (e) => {
      const saveBtn = e.target.closest("[data-save-plan-id]");
      if (saveBtn) {
        const found = state.generatedPlans.find(
          (p) => p.id === saveBtn.getAttribute("data-save-plan-id"),
        );
        if (found) {
          window.WTPPlanner.savePlan(found);
          saveBtn.textContent = "تم الحفظ ✓";
          renderSavedPlans();
        }
        return;
      }

      const deleteBtn = e.target.closest("[data-delete-plan]");
      if (deleteBtn) {
        window.WTPPlanner.deleteSavedPlan(deleteBtn.getAttribute("data-delete-plan"));
        renderSavedPlans();
        return;
      }

      const copyBtn = e.target.closest("[data-copy-plan]");
      if (copyBtn && navigator.clipboard) {
        try {
          await navigator.clipboard.writeText(copyBtn.getAttribute("data-copy-plan") || "");
          const orig = copyBtn.textContent;
          copyBtn.textContent = "تم النسخ ✓";
          setTimeout(() => {
            copyBtn.textContent = orig;
          }, 1500);
        } catch {
          // Ignore clipboard errors
        }
      }
    });
  }

  handlePlanActions(els.plansGrid);
  handlePlanActions(els.savedPlansGrid);

  /* ---------- Init ---------- */
  // استعادة اختيارات المستخدم المحفوظة على الجهاز (لا تتغير بالريفريش إلا بقرار يدوي)
  if (savedPrefs) {
    if ([5, 10, 20].includes(Number(savedPrefs.radiusKm))) {
      state.radiusKm = Number(savedPrefs.radiusKm);
    }
    if (typeof savedPrefs.activeCategory === "string" && savedPrefs.activeCategory) {
      state.activeCategory = savedPrefs.activeCategory;
    }
    if (typeof savedPrefs.search === "string") {
      state.search = savedPrefs.search;
      if (els.searchInput) els.searchInput.value = state.search;
    }
    if (typeof savedPrefs.favoritesOnly === "boolean") {
      state.favoritesOnly = savedPrefs.favoritesOnly;
    }
    if (typeof savedPrefs.verifiedOnly === "boolean") {
      state.verifiedOnly = savedPrefs.verifiedOnly;
    }
    if (els.verifiedToggle) els.verifiedToggle.checked = state.verifiedOnly;
  }

  // قراءة التصنيف القادم من رابط الصفحة (مثل روابط أقسام الصفحة الرئيسية والفوتر)
  try {
    const urlCategory = new URLSearchParams(window.location.search).get("category");
    if (urlCategory && (urlCategory === "all" || Object.prototype.hasOwnProperty.call(api.CATEGORY_META, urlCategory))) {
      state.activeCategory = urlCategory;
      state.favoritesOnly = false;
    }
    const urlSearch = new URLSearchParams(window.location.search).get("search");
    if (urlSearch !== null) {
      state.search = urlSearch.trim().slice(0, 200);
      els.searchInput.value = state.search;
      state.activeCategory = "all";
      state.favoritesOnly = false;
      state.verifiedOnly = false;
      if (els.verifiedToggle) els.verifiedToggle.checked = false;
    }
  } catch {
    // Ignore invalid URL search strings
  }

  let restoredLocation = false;
  if (
    savedPrefs?.userLocation &&
    typeof savedPrefs.userLocation.lat === "number" &&
    typeof savedPrefs.userLocation.lng === "number"
  ) {
    if (savedPrefs.userLocation.isManual && savedPrefs.selectedGovId && egLoc) {
      const gov = egLoc.getGovernorateById(savedPrefs.selectedGovId);
      if (gov) {
        const merged = [...gov.areas];
        if (
          savedPrefs.selectedAreaObj &&
          savedPrefs.selectedAreaObj.id &&
          !merged.some((a) => a.id === savedPrefs.selectedAreaObj.id)
        ) {
          merged.push(savedPrefs.selectedAreaObj);
        }
        state.selectedGovId = gov.id;
        state.selectedAreaId = savedPrefs.selectedAreaId || savedPrefs.selectedAreaObj?.id || null;
        state.currentGovAreas = merged;
        confirmedManualSelection = {
          govId: gov.id,
          areaId: state.selectedAreaId,
          areaObj: savedPrefs.selectedAreaObj || merged.find((a) => a.id === state.selectedAreaId) || null,
          areas: merged,
        };
      }
    }
    restoredLocation = true;
  }

  populateManualAreas();
  updateRadiusButtons();
  ensureMap();
  renderFilters();
  renderSavedPlans();
  if (state.favoritesOnly) {
    render();
    hydrateMissingFavorites();
  }

  window.addEventListener("spotly:location-ready", (e) => {
    const lat = Number(e?.detail?.lat);
    const lng = Number(e?.detail?.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng) && (!state.userLocation || !state.userLocation.isManual)) {
      applyLocation(lat, lng, "موقعك الحالي", false);
    }
  });

  const firstVisitHandled = (() => {
    try {
      return Boolean(localStorage.getItem("spotly_first_visit_prompt_v1"));
    } catch {
      return true;
    }
  })();

  if (restoredLocation) {
    applyLocation(
      savedPrefs.userLocation.lat,
      savedPrefs.userLocation.lng,
      savedPrefs.userLocation.label || "موقعك المحفوظ",
      Boolean(savedPrefs.userLocation.isManual),
    );
    // تحديث موقع الـ GPS في الخلفية بصمت فقط إذا كان الإذن ممنوحًا دون المساس بالاختيار المحفوظ
    if (
      savedPrefs.userLocation.isManual &&
      navigator.permissions &&
      navigator.permissions.query
    ) {
      navigator.permissions
        .query({ name: "geolocation" })
        .then((perm) => {
          if (perm.state === "granted") {
            requestUserLocation({ switchToGps: false });
          }
        })
        .catch(() => {});
    }
  } else if (navigator.permissions && navigator.permissions.query) {
    // Trigger Geolocation politely on load if browser supports it and user hasn't explicitly denied before
    navigator.permissions
      .query({ name: "geolocation" })
      .then((perm) => {
        if (perm.state === "denied") {
          setLocationStatus(
            "إذن الموقع مرفوض حاليًا في المتصفح — اختار المدينة أو المنطقة يدويًا من القائمة لاكتشاف الأماكن القريبة.",
            "warn",
          );
        } else if (perm.state === "granted" || firstVisitHandled) {
          requestUserLocation();
        }
      })
      .catch(() => {
        if (firstVisitHandled) requestUserLocation();
      });
  } else if (firstVisitHandled) {
    requestUserLocation();
  }
})();
