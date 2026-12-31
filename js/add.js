(() => {
  const byId = (id) => document.getElementById(id);
  const form = byId("add-form");
  const governorate = byId("governorate");
  const area = byId("area");
  const photos = byId("photos");
  const preview = byId("photo-previews");
  const submitBtn = byId("submit-btn");
  const result = byId("preview-result");
  const locations = window.WTPEgyptLocations?.GOVERNORATES || [];
  const addressInput = byId("address");
  const locateAddressBtn = byId("locate-address-btn");
  const addressSearchStatus = byId("address-search-status");
  const addressSearchCandidates = byId("address-search-candidates");
  let map = null;
  let marker = null;
  let searchGuideLayer = null;
  let point = null;
  let images = [];
  let replaceIndex = null;
  let activeSearchSeq = 0;

  function error(id, message = "") {
    const output = byId("error-" + id);
    if (output) output.textContent = message;
    const input = byId(id);
    if (input && input.matches("input, select, textarea")) {
      input.setAttribute("aria-invalid", String(Boolean(message)));
      if (output) input.setAttribute("aria-describedby", output.id);
    }
  }

  function renderAddressCandidates(candidates = [], activeIdx = 0, onPick = null) {
    if (!addressSearchCandidates) return;
    addressSearchCandidates.replaceChildren();
    if (!Array.isArray(candidates) || candidates.length <= 1) {
      addressSearchCandidates.hidden = true;
      return;
    }
    const heading = document.createElement("span");
    heading.className = "address-candidates__label";
    heading.textContent = "نتائج قريبة مطابقة لما كتبت:";
    addressSearchCandidates.append(heading);
    candidates.forEach((cand, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `address-candidate-btn${idx === activeIdx ? " is-active" : ""}`;
      btn.textContent = formatShortLocationLabel(cand.displayName, `نتيجة ${idx + 1}`);
      btn.addEventListener("click", () => {
        if (typeof onPick === "function") onPick(cand, idx);
      });
      addressSearchCandidates.append(btn);
    });
    addressSearchCandidates.hidden = false;
  }

  function setSearchStatus(message = "", tone = "exact") {
    if (!addressSearchStatus) return;
    if (!message) {
      addressSearchStatus.textContent = "";
      addressSearchStatus.hidden = true;
      delete addressSearchStatus.dataset.tone;
      renderAddressCandidates([]);
      return;
    }
    addressSearchStatus.dataset.tone = tone;
    addressSearchStatus.textContent = message;
    addressSearchStatus.hidden = false;
  }

  function clearSearchGuide() {
    if (searchGuideLayer && map) {
      map.removeLayer(searchGuideLayer);
    }
    searchGuideLayer = null;
  }

  function showSearchGuide(lat, lng, radiusMeters) {
    clearSearchGuide();
    if (!map || !window.L) return;
    searchGuideLayer = L.circle([lat, lng], {
      radius: radiusMeters,
      color: "#087a90",
      weight: 2,
      dashArray: "6 6",
      fillColor: "#19c8e6",
      fillOpacity: 0.14,
      interactive: false,
    }).addTo(map);
  }

  function clearPoint(hintText = "اضغط على الخريطة لتحديد المكان، أو حرّك العلامة بعد وضعها.") {
    point = null;
    if (marker && map) map.removeLayer(marker);
    marker = null;
    byId("coordinates").textContent = hintText;
  }

  for (const gov of locations) governorate.add(new Option(gov.name, gov.id));

  function setPoint(lat, lng) {
    clearSearchGuide();
    point = { lat, lng };
    byId("coordinates").textContent = `خط العرض ${lat.toFixed(6)} · خط الطول ${lng.toFixed(6)}`;
    error("map");
    if (!map) return;
    if (!marker) {
      marker = L.marker([lat, lng], { draggable: true }).addTo(map);
      marker.on("dragend", () => {
        const pos = marker.getLatLng();
        setPoint(pos.lat, pos.lng);
      });
    } else {
      marker.setLatLng([lat, lng]);
    }
  }

  if (window.L) {
    map = L.map("add-map").setView([30.0444, 31.2357], 11);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);
    map.on("click", (event) => setPoint(event.latlng.lat, event.latlng.lng));
  } else {
    byId("add-map").textContent = "تعذر تحميل الخريطة. أعد تحميل الصفحة للمحاولة.";
  }

  governorate.addEventListener("change", () => {
    const gov = locations.find((item) => item.id === governorate.value);
    area.replaceChildren(new Option(gov ? "اختار المدينة أو المنطقة" : "اختار المحافظة أولًا", ""));
    area.disabled = !gov;
    if (gov) {
      for (const item of gov.areas) area.add(new Option(item.name, item.id));
      if (map) map.setView([gov.lat, gov.lng], 11);
    }
    clearSearchGuide();
    clearPoint();
    setSearchStatus("");
    error("governorate");
    error("area");
  });

  area.addEventListener("change", () => {
    const gov = locations.find((item) => item.id === governorate.value);
    const item = gov?.areas.find((entry) => entry.id === area.value);
    if (item && map) map.setView([item.lat, item.lng], 13);
    clearSearchGuide();
    setSearchStatus("");
    error("area");
  });

  function formatShortLocationLabel(rawLabel, fallbackLabel) {
    const source = String(rawLabel || fallbackLabel || "").trim();
    if (!source) return fallbackLabel || "الموقع المقرّب";
    const parts = source
      .split(/[،,]/)
      .map((s) => s.trim())
      .filter((s) => s && s !== "مصر" && s.toLowerCase() !== "egypt");
    const compact = (parts.slice(0, 3).join("، ") || source).trim();
    return compact.length > 90 ? `${compact.slice(0, 87)}…` : compact;
  }

  function normalizeArabicClient(text) {
    return String(text || "")
      .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .replace(/[^\u0621-\u064Aa-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  const CLIENT_STOPWORDS = new Set([
    "شارع", "ش", "طريق", "محور", "ميدان", "م", "كورنيش", "بجوار", "بجانب", "امام", "خلف", "ورا",
    "وراء", "قرب", "بالقرب", "من", "ناصيه", "ناصية", "تقاطع", "مقابل", "قبال", "فوق", "تحت", "داخل",
    "اول", "اخر", "عند", "الي", "على", "في", "عماره", "عمارة", "عقار", "برج", "فيلا", "قطعه", "قطعة",
    "بلوك", "منزل", "بيت", "دور", "الدور", "طابق", "شقه", "شقة", "محل", "مبني", "مبنى", "بوابه", "بوابة",
    "رقم", "حي", "مدينه", "مدينة", "منطقه", "منطقة", "محافظه", "محافظة", "مصر", "egypt", "st", "street",
  ]);

  function extractWrittenTokensClient(text) {
    const words = normalizeArabicClient(text).split(" ").filter(Boolean);
    const out = words.filter((w) => {
      if (w.length < 2 || /^\d+$/.test(w) || CLIENT_STOPWORDS.has(w)) return false;
      const bare = w.startsWith("ال") && w.length > 4 ? w.slice(2) : w;
      return !CLIENT_STOPWORDS.has(bare);
    });
    return [...new Set(out)];
  }

  function extractWrittenPhrasesClient(rawAddress, govName = "") {
    let text = String(rawAddress || "")
      .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
      .replace(/(?:^|\s)(?:ش|ش\.)(?=\s|$)/g, " شارع ")
      .replace(/(?:^|\s)(?:م|م\.)(?=\s|$)/g, " ميدان ")
      .replace(/\s+/g, " ")
      .trim();

    const stripNoise = (part) =>
      String(part || "")
        .replace(/(?:^|\s)(?:عمارة|عماره|عقار|برج|فيلا|قطعة|قطعه|بلوك|دور|الدور|طابق|شقة|شقه|محل|مبنى|مبني|بوابة|بوابه|رقم)\s*[\d\w\u0621-\u064A/-]{1,16}/gi, " ")
        .replace(/^\d+[\s\-\/,]*/g, " ")
        .replace(/[،,؛;|]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    const landmarkMatch = text.match(
      /(?:^|\s)(?:بجوار|بجانب|أمام|امام|خلف|ورا|وراء|قرب|بالقرب من|ناصية|ناصيه|تقاطع|مقابل|قبال|فوق|تحت|داخل|عند)\s+(.+)$/i,
    );
    const mainStreet = stripNoise(landmarkMatch ? text.slice(0, landmarkMatch.index) : text);
    const landmark = landmarkMatch ? stripNoise(landmarkMatch[1]) : "";
    const clauses = text
      .split(/[،,\n؛;|]+|(?:\s-\s)/)
      .map(stripNoise)
      .filter((c) => c.length >= 3);

    const queries = [];
    const seen = new Set();
    const push = (precision, base, withGov) => {
      if (!base || extractWrittenTokensClient(base).length === 0) return;
      const q = withGov && govName && !normalizeArabicClient(base).includes(normalizeArabicClient(govName))
        ? `${base}, ${govName}`
        : base;
      const key = normalizeArabicClient(q);
      if (!key || seen.has(key)) return;
      seen.add(key);
      queries.push({ precision, query: q });
    };

    if (mainStreet) {
      push("exact", mainStreet, true);
      push("street", mainStreet, false);
    }
    for (const c of clauses) {
      push("street", c, true);
      push("street", c, false);
    }
    if (landmark) {
      push("street", landmark, true);
      push("street", landmark, false);
    }
    push("exact", text, true);
    push("exact", text, false);
    return queries.slice(0, 7);
  }

  function scoreWrittenCandidateClient(cand, writtenTokens, govObj, anchorLat, anchorLng) {
    if (!cand || !Number.isFinite(cand.lat) || !Number.isFinite(cand.lng)) return null;
    if (cand.lat < 21.5 || cand.lat > 31.9 || cand.lng < 24.5 || cand.lng > 37.2) return null;

    const primaryNorm = normalizeArabicClient([cand.primaryName, cand.streetName].filter(Boolean).join(" "));
    const fullNorm = normalizeArabicClient([cand.primaryName, cand.streetName, cand.displayName].filter(Boolean).join(" "));
    const words = new Set(fullNorm.split(" ").filter(Boolean));
    const pWords = new Set(primaryNorm.split(" ").filter(Boolean));

    let matchedCount = 0;
    let primaryMatchedCount = 0;
    for (const tok of writtenTokens) {
      const alt = tok.startsWith("ال") && tok.length > 4 ? tok.slice(2) : `ال${tok}`;
      if (words.has(tok) || words.has(alt) || (tok.length >= 4 && fullNorm.includes(tok))) {
        matchedCount += 1;
        if (pWords.has(tok) || pWords.has(alt) || (tok.length >= 4 && primaryNorm.includes(tok))) {
          primaryMatchedCount += 1;
        }
      }
    }
    if (writtenTokens.length > 0 && matchedCount === 0) return null;

    let insideBox = 0;
    if (govObj?.bbox?.length === 4) {
      const [s, w, n, e] = govObj.bbox;
      if (cand.lat >= s && cand.lat <= n && cand.lng >= w && cand.lng <= e) insideBox = 1;
    }
    const d2 = Number.isFinite(anchorLat) && Number.isFinite(anchorLng)
      ? (cand.lat - anchorLat) ** 2 + (cand.lng - anchorLng) ** 2
      : 100;
    const prox = 1 / (1 + d2 * 25);
    const isPoiOrRoad = Boolean(cand.streetName) || ["highway", "building", "amenity", "shop", "tourism", "leisure"].includes(cand.class);
    const score = primaryMatchedCount * 12 + matchedCount * 6 + (isPoiOrRoad ? 4 : 0) + insideBox * 2.5 + prox * 2;
    return { ...cand, matchedCount, primaryMatchedCount, score };
  }

  async function geocodeDirectlyFromBrowser({ addressText, govObj, areaObj }) {
    const govName = govObj?.name || "";
    const anchorLat = areaObj?.lat ?? govObj?.lat ?? 30.0444;
    const anchorLng = areaObj?.lng ?? govObj?.lng ?? 31.2357;
    const writtenTokens = extractWrittenTokensClient(addressText);
    const steps = extractWrittenPhrasesClient(addressText, govName);

    const pool = [];
    const seenCoords = new Set();
    const collect = (rawList, stepPrecision) => {
      for (const cand of rawList) {
        const scored = scoreWrittenCandidateClient(cand, writtenTokens, govObj, anchorLat, anchorLng);
        if (!scored) continue;
        const key = `${scored.lat.toFixed(4)},${scored.lng.toFixed(4)}`;
        if (seenCoords.has(key)) continue;
        seenCoords.add(key);
        pool.push({ ...scored, stepPrecision });
      }
    };

    for (const step of steps) {
      const nomReq = (async () => {
        const nomParams = new URLSearchParams({
          q: step.query,
          format: "jsonv2",
          addressdetails: "1",
          limit: "6",
          countrycodes: "eg",
          "accept-language": "ar",
        });
        if (govObj?.bbox?.length === 4) {
          nomParams.set("viewbox", `${govObj.bbox[1]},${govObj.bbox[2]},${govObj.bbox[3]},${govObj.bbox[0]}`);
        }
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4500);
        const res = await fetch(`https://nominatim.openstreetmap.org/search?${nomParams.toString()}`, {
          headers: { Accept: "application/json" },
          signal: ctrl.signal,
        }).finally(() => clearTimeout(timer));
        if (!res.ok) return [];
        const items = await res.json();
        return Array.isArray(items)
          ? items.map((i) => {
              const a = i.address || {};
              const streetName = a.road || a.pedestrian || a.neighbourhood || "";
              return {
                lat: Number(i.lat),
                lng: Number(i.lon),
                primaryName: String(i.name || a.amenity || a.shop || streetName || a.suburb || "").trim(),
                streetName: String(streetName).trim(),
                displayName: String(i.display_name || "").trim(),
                class: i.class || i.category || "",
                type: i.type || "",
              };
            })
          : [];
      })().catch(() => []);

      const photonReq = (async () => {
        const phParams = new URLSearchParams({
          q: step.query,
          limit: "6",
          lat: String(anchorLat),
          lon: String(anchorLng),
          location_bias_scale: "0.35",
          bbox: "24.5,21.5,37.2,31.9",
        });
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4500);
        const res = await fetch(`https://photon.komoot.io/api/?${phParams.toString()}`, {
          headers: { Accept: "application/json" },
          signal: ctrl.signal,
        }).finally(() => clearTimeout(timer));
        if (!res.ok) return [];
        const payload = await res.json();
        return (payload?.features || []).map((f) => {
          const [lng, lat] = f?.geometry?.coordinates || [];
          const p = f?.properties || {};
          return {
            lat: Number(lat),
            lng: Number(lng),
            primaryName: String(p.name || p.street || p.district || "").trim(),
            streetName: String(p.street || "").trim(),
            displayName: [p.name, p.street, p.district || p.city, p.state].filter(Boolean).join("، "),
            class: p.osm_key || "",
            type: p.osm_value || "",
          };
        });
      })().catch(() => []);

      const [nomHits, phHits] = await Promise.all([nomReq, photonReq]);
      collect([...nomHits, ...phHits], step.precision);

      const bestSoFar = [...pool].sort((a, b) => b.score - a.score)[0];
      if (bestSoFar && bestSoFar.primaryMatchedCount >= Math.min(2, writtenTokens.length)) {
        break;
      }
    }

    pool.sort((a, b) => b.score - a.score);
    const best = pool[0];
    if (best) {
      const candidates = pool.slice(0, 3).map((item) => ({
        lat: Number(item.lat.toFixed(6)),
        lng: Number(item.lng.toFixed(6)),
        zoom: item.class === "building" || item.class === "amenity" ? 17 : 16,
        precision: item.stepPrecision === "exact" && (item.class === "building" || item.class === "amenity") ? "exact" : "street",
        displayName: item.displayName || item.primaryName || addressText,
      }));
      return {
        ok: true,
        found: true,
        precision: candidates[0].precision,
        lat: candidates[0].lat,
        lng: candidates[0].lng,
        zoom: candidates[0].zoom,
        displayName: candidates[0].displayName,
        candidates,
      };
    }

    return {
      ok: true,
      found: false,
      precision: "none",
      message: `لم نجد شارعًا أو معلمًا مطابقًا لـ «${addressText.slice(0, 60)}». جرّب كتابة اسم الشارع الرئيسي أو أقرب معلم مشهور، أو حرّك الخريطة واضغط لتثبيت الدبوس يدويًا.`,
    };
  }

  function applyLocatedScope(target, allCandidates, activeIdx) {
    const lat = Number(target.lat);
    const lng = Number(target.lng);
    const zoom = Number(target.zoom) || 16;
    const label = formatShortLocationLabel(target.displayName, addressInput?.value?.trim() || "الموقع المقرّب");

    if (map) {
      map.setView([lat, lng], zoom, { animate: true });
    }
    clearPoint("تم تقريب الخريطة لنطاق العنوان المكتوب — اضغط على النقطة الدقيقة لتثبيت الدبوس.");
    showSearchGuide(lat, lng, target.precision === "exact" ? 110 : 180);
    error("map");

    if (target.precision === "exact") {
      setSearchStatus(`تم تقريب الخريطة إلى (${label}). اضغط على الخريطة لتثبيت الدبوس في الموقع الدقيق.`, "exact");
    } else {
      setSearchStatus(`تم تحديد نطاق العنوان حول (${label}) — اضغط على الخريطة لتثبيت الدبوس في الموقع الدقيق.`, "street");
    }

    renderAddressCandidates(allCandidates, activeIdx, (picked, pickedIdx) => {
      applyLocatedScope(picked, allCandidates, pickedIdx);
    });
  }

  async function locateAddressOnMap() {
    const addressText = addressInput ? addressInput.value.trim() : "";
    const govObj = locations.find((item) => item.id === governorate.value);
    const areaObj = govObj?.areas?.find((entry) => entry.id === area.value);

    if (!addressText) {
      setSearchStatus("اكتب الشارع أو العنوان التفصيلي أولًا، ثم اضغط البحث لتقريب الخريطة.", "error");
      addressInput?.focus();
      return;
    }

    const seq = ++activeSearchSeq;
    const defaultLabel = "بحث عن العنوان على الخريطة";
    const btnSpan = locateAddressBtn?.querySelector("span");
    if (locateAddressBtn) {
      locateAddressBtn.disabled = true;
      if (btnSpan) btnSpan.textContent = "جاري قراءة العنوان والبحث…";
    }
    renderAddressCandidates([]);
    setSearchStatus("جاري قراءة العنوان المكتوب والبحث في النطاق المحيط…", "exact");
    error("address");

    try {
      const params = new URLSearchParams({ address: addressText });
      if (areaObj?.name) params.set("area", areaObj.name);
      if (govObj?.name) params.set("governorate", govObj.name);
      if (govObj?.bbox?.length === 4) params.set("bbox", govObj.bbox.join(","));
      const anchorLat = areaObj?.lat ?? govObj?.lat;
      const anchorLng = areaObj?.lng ?? govObj?.lng;
      if (Number.isFinite(anchorLat) && Number.isFinite(anchorLng)) {
        params.set("lat", String(anchorLat));
        params.set("lng", String(anchorLng));
      }

      let data = null;
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 6500);
        const res = await fetch(`/api/geocode?${params.toString()}`, {
          headers: { Accept: "application/json" },
          signal: ctrl.signal,
        }).finally(() => clearTimeout(timer));
        const ct = res.headers.get("content-type") || "";
        if (res.ok && ct.includes("application/json")) {
          data = await res.json();
        }
      } catch {
        data = null;
      }

      if (!data || data.ok === false) {
        data = await geocodeDirectlyFromBrowser({ addressText, govObj, areaObj });
      }

      if (seq !== activeSearchSeq) return;

      if (!data?.found || !Number.isFinite(Number(data.lat)) || !Number.isFinite(Number(data.lng))) {
        setSearchStatus(
          data?.message || "لم نجد موقعًا مطابقًا للعنوان المكتوب. حرّك الخريطة واضغط لتثبيت الدبوس يدويًا.",
          "error",
        );
        return;
      }

      const candidates = Array.isArray(data.candidates) && data.candidates.length
        ? data.candidates
        : [{ lat: data.lat, lng: data.lng, zoom: data.zoom, precision: data.precision, displayName: data.displayName }];

      applyLocatedScope(candidates[0], candidates, 0);
      byId("add-map")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } catch {
      if (seq === activeSearchSeq) {
        setSearchStatus("تعذر البحث عن العنوان حاليًا. تقدر تحرك الخريطة وتضغط لتثبيت الدبوس يدويًا.", "error");
      }
    } finally {
      if (seq === activeSearchSeq && locateAddressBtn) {
        locateAddressBtn.disabled = false;
        if (btnSpan) btnSpan.textContent = defaultLabel;
      }
    }
  }

  locateAddressBtn?.addEventListener("click", locateAddressOnMap);

  byId("gps-btn").addEventListener("click", () => {
    if (!navigator.geolocation) {
      error("map", "تحديد الموقع غير متاح. اختار النقطة على الخريطة.");
      return;
    }
    const button = byId("gps-btn");
    button.disabled = true;
    button.textContent = "جاري تحديد الموقع…";
    const finish = () => {
      button.disabled = false;
      button.textContent = "استخدم موقعي الحالي";
    };
    navigator.geolocation.getCurrentPosition((position) => {
      const { latitude, longitude } = position.coords;
      setPoint(latitude, longitude);
      if (map) map.setView([latitude, longitude], 15);
      finish();
    }, () => {
      error("map", "تعذر تحديد موقعك. تقدر تختار النقطة على الخريطة يدويًا.");
      finish();
    }, { timeout: 10000 });
  });

  function renderImages() {
    preview.replaceChildren();
    images.forEach((image, index) => {
      const card = document.createElement("div");
      card.className = "photo-preview";
      const picture = document.createElement("img");
      picture.src = image.url;
      picture.alt = `معاينة الصورة ${index + 1}`;
      const replace = document.createElement("button");
      replace.type = "button";
      replace.className = "photo-action";
      replace.textContent = "استبدال";
      replace.addEventListener("click", () => {
        replaceIndex = index;
        photos.click();
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "photo-action";
      remove.textContent = "حذف";
      remove.addEventListener("click", () => {
        URL.revokeObjectURL(image.url);
        images.splice(index, 1);
        renderImages();
      });
      card.append(picture, replace, remove);
      preview.append(card);
    });
  }

  photos.addEventListener("change", () => {
    const files = [...photos.files];
    let message = "";
    for (const file of files) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
        message = "اختار صور JPG أو PNG أو WebP بحجم لا يزيد عن 5 ميجابايت.";
        continue;
      }
      if (replaceIndex === null && images.length >= 5) {
        message = "الحد الأقصى 5 صور.";
        break;
      }
      const image = { file, url: URL.createObjectURL(file) };
      if (replaceIndex !== null && images[replaceIndex]) {
        URL.revokeObjectURL(images[replaceIndex].url);
        images[replaceIndex] = image;
        break;
      }
      images.push(image);
    }
    replaceIndex = null;
    photos.value = "";
    error("photos", message);
    renderImages();
  });
  photos.addEventListener("cancel", () => { replaceIndex = null; });

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function resetAddForm() {
    form.reset();
    area.replaceChildren(new Option("اختار المحافظة أولًا", ""));
    area.disabled = true;
    clearSearchGuide();
    clearPoint();
    setSearchStatus("");
    images.forEach((img) => URL.revokeObjectURL(img.url));
    images = [];
    renderImages();
    ["name-ar", "name-en", "category", "phone", "governorate", "area", "address", "map", "photos", "website"].forEach((id) => error(id, ""));
  }

  function resolvePlaceCardUrl(match) {
    if (match?.placeUrl) return match.placeUrl;
    const id = String(match?.id || "").trim();
    if (!id) return "main.html";
    if (id.startsWith("spotly/") || id.startsWith("curated/")) {
      return `pages/place.html?id=${encodeURIComponent(id)}`;
    }
    return `pages/place.html?id=${encodeURIComponent(id)}&source=directory`;
  }

  function renderDuplicateRejected(match) {
    const placeUrl = resolvePlaceCardUrl(match);
    const placeLabel = [match?.name, match?.area || match?.address].filter(Boolean).join(" — ");

    result.style.background = "#fff1f4";
    result.style.color = "#a51b4f";
    result.style.border = "1px solid #f7bfd0";
    result.innerHTML = `
      <div class="duplicate-alert">
        <p class="duplicate-alert__title">المكان متضاف اصلا قبل كدة يا صديقي</p>
        ${placeLabel ? `<p class="duplicate-alert__place">المكان المسجل: ${escapeHtml(placeLabel)}</p>` : ""}
        <div class="duplicate-alert__actions">
          <a href="${escapeHtml(placeUrl)}" id="duplicate-place-card-link" class="duplicate-place-btn">عرض كارت المكان</a>
          <button type="button" id="duplicate-reset-btn" class="duplicate-reset-btn">إعادة ملء بيانات جديدة</button>
        </div>
        <p class="duplicate-alert__prompt">تم رفض الطلب لأن هذا المكان موجود بالفعل على Spotly. من فضلك أعد ملء بيانات مكان جديد غير مضاف مسبقًا.</p>
      </div>
    `;
    result.hidden = false;
    result.scrollIntoView({ block: "nearest", behavior: "smooth" });

    byId("duplicate-reset-btn")?.addEventListener("click", () => {
      resetAddForm();
      result.hidden = true;
      byId("name-ar")?.focus();
    });
  }

  function renderResultMessage({ type, title, message, trackingCode = "" }) {
    const isErr = type === "error";
    result.style.background = isErr ? "#fff1f4" : "#eaf8fb";
    result.style.color = isErr ? "#a51b4f" : "#14224a";
    result.style.border = isErr ? "1px solid #f7bfd0" : "1px solid #19c8e6";

    if (trackingCode) {
      const trackUrl = `track.html?code=${encodeURIComponent(trackingCode)}`;
      result.innerHTML = `
        <strong style="display:block;font-size:1.05rem;margin-bottom:6px;">${escapeHtml(title)}</strong>
        <p style="margin:0 0 12px;font-weight:600;line-height:1.7;">${escapeHtml(message)}</p>
        <div style="background:#fff;border:2px dashed #19c8e6;border-radius:12px;padding:12px;margin-bottom:12px;text-align:center;">
          <span style="display:block;font-size:0.78rem;color:#56647a;margin-bottom:4px;">رقم التتبع الخاص بك (احتفظ به)</span>
          <code id="tracking-code-output" dir="ltr" style="display:inline-block;font-size:1.05rem;font-weight:900;color:#14224a;letter-spacing:0.04em;word-break:break-all;">${escapeHtml(trackingCode)}</code>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
          <button type="button" id="copy-tracking-btn" class="add-primary" style="padding:10px 18px;font-size:0.9rem;">نسخ رقم التتبع</button>
          <a href="${escapeHtml(trackUrl)}" class="add-secondary" style="text-decoration:none;padding:10px 18px;font-size:0.9rem;border-color:#14224a;">متابعة الطلب الآن</a>
        </div>
      `;
      const copyBtn = byId("copy-tracking-btn");
      copyBtn?.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(trackingCode);
          copyBtn.textContent = "تم النسخ";
          setTimeout(() => { copyBtn.textContent = "نسخ رقم التتبع"; }, 2000);
        } catch {
          copyBtn.textContent = "انسخ الرقم يدويًا";
        }
      });
    } else {
      result.innerHTML = `<strong style="display:block;margin-bottom:4px;">${escapeHtml(title)}</strong><span>${escapeHtml(message)}</span>`;
    }
    result.hidden = false;
    result.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const value = (id) => byId(id).value.trim();
    const phoneVal = value("phone");
    const errors = {
      "name-ar": /[\u0621-\u064A]/.test(value("name-ar")) ? "" : "اكتب اسم المكان بالعربية.",
      category: value("category") ? "" : "اختار تصنيف المكان.",
      phone:
        !phoneVal || (/^\+?[\d\s()-]{8,20}$/.test(phoneVal) && phoneVal.replace(/\D/g, "").length >= 8)
          ? ""
          : "اكتب رقم تليفون صحيحًا.",
      governorate: value("governorate") ? "" : "اختار المحافظة.",
      area: value("area") ? "" : "اختار المدينة أو المنطقة.",
      address: value("address") ? "" : "اكتب العنوان التفصيلي.",
      map: point ? "" : "حدد نقطة المكان على الخريطة.",
      photos: images.length >= 2 ? "" : "أضف صورتين على الأقل.",
      website: "",
    };
    if (value("website")) {
      try {
        const url = new URL(value("website"));
        if (!["http:", "https:"].includes(url.protocol)) throw new Error();
      } catch {
        errors.website = "اكتب رابطًا كاملًا يبدأ بـ https:// أو http://.";
      }
    }
    Object.entries(errors).forEach(([id, message]) => error(id, message));
    const first = Object.keys(errors).find((id) => errors[id]);
    result.hidden = true;
    if (first) {
      (byId(first) || byId("error-" + first))?.scrollIntoView({ block: "center" });
      byId(first)?.focus();
      return;
    }

    const supa = window.SpotlySupabase;
    if (!supa?.isConfigured?.()) {
      renderResultMessage({
        type: "error",
        title: "الاتصال بـ Supabase غير مفعّل بعد",
        message: "ضع Project URL و Publishable Key في ملف js/supabase-config.js حتى يتم حفظ الطلب ورفع الصور وإصدار رقم تتبع.",
      });
      return;
    }

    const govObj = locations.find((item) => item.id === value("governorate"));
    const areaObj = govObj?.areas?.find((item) => item.id === value("area"));

    const executeSubmission = async () => {
      submitBtn.disabled = true;
      submitBtn.textContent = "جاري التحقق من بيانات المكان…";

      const placeInput = {
        nameAr: value("name-ar"),
        nameEn: value("name-en"),
        category: value("category"),
        governorateId: value("governorate"),
        governorateName: govObj?.name || value("governorate"),
        areaId: value("area"),
        areaName: areaObj?.name || value("area"),
        address: value("address"),
        lat: point.lat,
        lng: point.lng,
        phone: value("phone"),
        website: value("website"),
        openingHours: value("hours"),
      };

      try {
        if (typeof supa.checkDuplicatePlace === "function") {
          const dupCheck = await supa.checkDuplicatePlace(placeInput);
          if (dupCheck?.isDuplicate && dupCheck.match) {
            renderDuplicateRejected(dupCheck.match);
            return;
          }
        }

        submitBtn.textContent = "جاري رفع الصور وإرسال الطلب…";
        const uploadedUrls = await supa.uploadSubmissionPhotos(images.map((item) => item.file));
        const res = await supa.submitPlaceRequest({
          ...placeInput,
          images: uploadedUrls,
        });

        if (!res.ok) {
          if (res.code === "duplicate_place" && res.match) {
            renderDuplicateRejected(res.match);
            return;
          }
          renderResultMessage({
            type: "error",
            title: "تعذر إرسال الطلب",
            message: res.message || "حدث خطأ غير متوقع أثناء حفظ الطلب.",
          });
          return;
        }

        renderResultMessage({
          type: "success",
          title: "تم استلام طلبك بنجاح!",
          message: `تم إرسال مكان «${placeInput.nameAr}» لمراجعة الإدارة. احتفظ برقم التتبع التالي لمتابعة حالة الطلب عبر حسابك في Spotly.`,
          trackingCode: res.tracking_code,
        });

        resetAddForm();
      } catch (err) {
        renderResultMessage({
          type: "error",
          title: "حدث خطأ أثناء الإرسال",
          message: err?.message || "تأكد من اتصالك بالإنترنت وصلاحيات التخزين في Supabase.",
        });
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "إرسال الطلب للمراجعة";
      }
    };

    const auth = window.SpotlyAuth;
    if (auth?.requireAuth) {
      await auth.requireAuth(executeSubmission, {
        mode: "login",
        title: "سجّل دخولك أو أنشئ حسابًا لإرسال المكان",
        message:
          "لربط المكان بحسابك واحتسابه في عداد الأماكن وأوسمة شريك وسفير Spotly، سجّل دخولك أو أنشئ حسابًا الآن وسيُرسل طلبك تلقائيًا.",
        continueAfterAuth: true,
      });
      return;
    }

    await executeSubmission();
  });
})();
