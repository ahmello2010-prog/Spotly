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

  function setSearchStatus(message = "", tone = "exact") {
    if (!addressSearchStatus) return;
    if (!message) {
      addressSearchStatus.textContent = "";
      addressSearchStatus.hidden = true;
      delete addressSearchStatus.dataset.tone;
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

  function cleanArabicStreetFallback(rawAddress) {
    let text = String(rawAddress || "")
      .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
      .replace(/\s+/g, " ")
      .trim();
    text = text.replace(
      /(?:^|\s)(?:بجوار|بجانب|أمام|امام|خلف|ورا|وراء|قرب|بالقرب من|ناصية|تقاطع|مقابل|قبال|فوق|تحت|داخل)\s+.+$/i,
      "",
    );
    text = text
      .replace(/(?:^|\s)(?:عمارة|عقار|برج|فيلا|قطعة|بلوك|دور|الدور|طابق|شقة|محل|مبنى|بوابة)\s*[\d\w\u0621-\u064A/-]{1,16}/gi, " ")
      .replace(/(?:^|\s)(?:ش|ش\.)(?=\s|$)/g, " شارع ")
      .replace(/(?:^|\s)(?:م|م\.)(?=\s|$)/g, " ميدان ")
      .replace(/^\d+[\s\-\/,]*/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return text;
  }

  async function geocodeDirectlyFromBrowser({ addressText, govObj, areaObj }) {
    const areaName = areaObj?.name || "";
    const govName = govObj?.name || "";
    const anchorLat = areaObj?.lat ?? govObj?.lat ?? 30.0444;
    const anchorLng = areaObj?.lng ?? govObj?.lng ?? 31.2357;
    const suffix = [areaName, govName, "مصر"].filter(Boolean).join(", ");
    const cleanedStreet = cleanArabicStreetFallback(addressText);
    const steps = [{ precision: "exact", query: [addressText, suffix].filter(Boolean).join(", ") }];
    if (cleanedStreet && cleanedStreet.length >= 3 && cleanedStreet !== addressText) {
      steps.push({ precision: "street", query: [cleanedStreet, suffix].filter(Boolean).join(", ") });
    }
    if (areaName || govName) {
      steps.push({ precision: "area", query: suffix });
    }

    for (const step of steps) {
      try {
        const nomParams = new URLSearchParams({
          q: step.query,
          format: "jsonv2",
          limit: "3",
          countrycodes: "eg",
          "accept-language": "ar",
        });
        if (govObj?.bbox?.length === 4) {
          nomParams.set("viewbox", `${govObj.bbox[1]},${govObj.bbox[2]},${govObj.bbox[3]},${govObj.bbox[0]}`);
        }
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4500);
        const nomRes = await fetch(`https://nominatim.openstreetmap.org/search?${nomParams.toString()}`, {
          headers: { Accept: "application/json" },
          signal: ctrl.signal,
        }).finally(() => clearTimeout(timer));
        if (nomRes.ok) {
          const items = await nomRes.json();
          const hit = Array.isArray(items)
            ? items.find((i) => {
                const lat = Number(i.lat);
                const lng = Number(i.lon);
                return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 21.5 && lat <= 31.9 && lng >= 24.5 && lng <= 37.2;
              })
            : null;
          if (hit) {
            return {
              ok: true,
              found: true,
              precision: step.precision,
              lat: Number(hit.lat),
              lng: Number(hit.lon),
              zoom: step.precision === "area" ? 14 : step.precision === "exact" ? 17 : 16,
              displayName: hit.display_name || step.query,
            };
          }
        }
      } catch {
        // Ignore network/CORS error and try Photon fallback
      }

      try {
        const phParams = new URLSearchParams({
          q: step.query,
          limit: "3",
          lat: String(anchorLat),
          lon: String(anchorLng),
        });
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4500);
        const phRes = await fetch(`https://photon.komoot.io/api/?${phParams.toString()}`, {
          headers: { Accept: "application/json" },
          signal: ctrl.signal,
        }).finally(() => clearTimeout(timer));
        if (phRes.ok) {
          const payload = await phRes.json();
          const feat = (payload?.features || []).find((f) => {
            const c = f?.geometry?.coordinates;
            return Array.isArray(c) && Number(c[1]) >= 21.5 && Number(c[1]) <= 31.9 && Number(c[0]) >= 24.5 && Number(c[0]) <= 37.2;
          });
          if (feat) {
            const [lng, lat] = feat.geometry.coordinates;
            const p = feat.properties || {};
            return {
              ok: true,
              found: true,
              precision: step.precision,
              lat: Number(lat),
              lng: Number(lng),
              zoom: step.precision === "area" ? 14 : 16,
              displayName: [p.name, p.street, p.district || p.city, p.state].filter(Boolean).join("، ") || step.query,
            };
          }
        }
      } catch {
        // Continue to next fallback step
      }
    }

    if (areaObj || govObj) {
      const target = areaObj || govObj;
      return {
        ok: true,
        found: true,
        precision: "area",
        lat: target.lat,
        lng: target.lng,
        zoom: areaObj ? 14 : 12,
        displayName: [areaName, govName].filter(Boolean).join("، "),
      };
    }

    return {
      ok: true,
      found: false,
      precision: "none",
      message: "تعذر تحديد موقع هذا العنوان تلقائيًا. حرّك الخريطة واضغط لتثبيت الدبوس يدويًا.",
    };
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
      if (btnSpan) btnSpan.textContent = "جاري البحث على الخريطة…";
    }
    setSearchStatus("جاري تحديد أقرب موقع للعنوان على الخريطة…", "exact");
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
        const timer = setTimeout(() => ctrl.abort(), 5500);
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
          data?.message || "لم نجد موقعًا دقيقًا لهذا العنوان. حرّك الخريطة واضغط لتثبيت الدبوس يدويًا.",
          "error",
        );
        return;
      }

      const lat = Number(data.lat);
      const lng = Number(data.lng);
      const zoom = Number(data.zoom) || (data.precision === "area" ? 14 : 16);
      const label = formatShortLocationLabel(data.displayName, [areaObj?.name, govObj?.name].filter(Boolean).join("، "));

      if (map) {
        map.setView([lat, lng], zoom, { animate: true });
      }
      clearPoint("تم تقريب الخريطة — اضغط على النقطة الدقيقة لتثبيت الدبوس.");
      showSearchGuide(lat, lng, data.precision === "area" ? 420 : 120);
      error("map");

      if (data.precision === "exact") {
        setSearchStatus(`تم تقريب الخريطة إلى (${label}). اضغط على الخريطة لتثبيت الدبوس في الموقع الدقيق.`, "exact");
      } else if (data.precision === "street") {
        setSearchStatus(`تم التقريب لأقرب شارع أو معلم قريب (${label}) — اضغط على الخريطة لضبط الدبوس بدقة.`, "street");
      } else {
        setSearchStatus(
          `لم يتطابق رقم العقار بدقة، فتم تقريب الخريطة إلى (${label}) — حرّك الخريطة واضغط لتثبيت الدبوس يدويًا.`,
          "area",
        );
      }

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
    const errors = {
      "name-ar": /[\u0621-\u064A]/.test(value("name-ar")) ? "" : "اكتب اسم المكان بالعربية.",
      category: value("category") ? "" : "اختار تصنيف المكان.",
      phone: /^\+?[\d\s()-]{8,20}$/.test(value("phone")) && value("phone").replace(/\D/g, "").length >= 8 ? "" : "اكتب رقم تليفون صحيحًا.",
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

    submitBtn.disabled = true;
    submitBtn.textContent = "جاري رفع الصور وإرسال الطلب…";

    try {
      const uploadedUrls = await supa.uploadSubmissionPhotos(images.map((item) => item.file));
      const res = await supa.submitPlaceRequest({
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
        images: uploadedUrls,
      });

      if (!res.ok) {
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
        message: `تم إرسال مكان «${value("name-ar")}» لمراجعة الإدارة. احتفظ برقم التتبع التالي لمتابعة حالة الطلب من أي جهاز بدون حساب.`,
        trackingCode: res.tracking_code,
      });

      form.reset();
      area.replaceChildren(new Option("اختار المحافظة أولًا", ""));
      area.disabled = true;
      clearSearchGuide();
      clearPoint();
      setSearchStatus("");
      images.forEach((img) => URL.revokeObjectURL(img.url));
      images = [];
      renderImages();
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
  });
})();
