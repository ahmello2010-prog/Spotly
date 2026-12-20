(() => {
  const byId = (id) => document.getElementById(id);
  const form = byId("add-form");
  const governorate = byId("governorate");
  const area = byId("area");
  const photos = byId("photos");
  const preview = byId("photo-previews");
  const locations = window.WTPEgyptLocations?.GOVERNORATES || [];
  let map = null;
  let marker = null;
  let point = null;
  let images = [];
  let replaceIndex = null;

  function error(id, message = "") {
    const output = byId("error-" + id);
    if (output) output.textContent = message;
    const input = byId(id);
    if (input && input.matches("input, select, textarea")) {
      input.setAttribute("aria-invalid", String(Boolean(message)));
      if (output) input.setAttribute("aria-describedby", output.id);
    }
  }

  for (const gov of locations) governorate.add(new Option(gov.name, gov.id));

  function setPoint(lat, lng) {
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
    point = null;
    if (marker && map) map.removeLayer(marker);
    marker = null;
    byId("coordinates").textContent = "اضغط على الخريطة لتحديد المكان، أو حرّك العلامة بعد وضعها.";
    error("governorate");
    error("area");
  });

  area.addEventListener("change", () => {
    const gov = locations.find((item) => item.id === governorate.value);
    const item = gov?.areas.find((entry) => entry.id === area.value);
    if (item && map) map.setView([item.lat, item.lng], 13);
    error("area");
  });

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

  form.addEventListener("submit", (event) => {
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
    const result = byId("preview-result");
    result.hidden = true;
    if (first) {
      (byId(first) || byId("error-" + first))?.scrollIntoView({ block: "center" });
      byId(first)?.focus();
      return;
    }
    result.textContent = `معاينة الطلب جاهزة لمكان «${value("name-ar")}». هذه نسخة شكلية ولم يُرسل الطلب أو تُحفظ الصور.`;
    result.hidden = false;
    result.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
})();
