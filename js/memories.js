/* ===== SPOTLY — Private Personal Memories + Live Monthly Recap Carousel ===== */
import { searchPlaces } from "./search-matching.js";

(() => {
  const supa = window.SpotlySupabase;
  const auth = window.SpotlyAuth;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const sanitizeUrl = supa?.sanitizeUrl || ((u) => String(u || ""));
  const byId = (id) => document.getElementById(id);

  const PIN_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z"/><circle cx="12" cy="10" r="3"/></svg>`;
  const LOCK_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`;
  const SPARKLES_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>`;
  const CAL_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`;
  const PAUSE_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>`;
  const PLAY_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>`;

  const ALLOWED_MEDIA = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
  };
  const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

  const els = {
    newBtn: byId("mem-new-btn"),
    composer: byId("mem-composer"),
    formTitle: byId("mem-form-title"),
    cancelBtn: byId("mem-cancel-btn"),
    form: byId("mem-form"),
    placeSearch: byId("mem-place-search"),
    setCustomBtn: byId("mem-set-custom-place"),
    placeResults: byId("mem-place-results"),
    selectedPlace: byId("mem-selected-place"),
    titleInput: byId("mem-title"),
    dateInput: byId("mem-date"),
    descInput: byId("mem-desc"),
    photosWrap: byId("mem-photos-wrap"),
    photosInput: byId("mem-photos"),
    photoPreviews: byId("mem-photo-previews"),
    feedback: byId("mem-feedback"),
    submitBtn: byId("mem-submit-btn"),
    list: byId("mem-list"),
    recapOpenBtn: byId("mem-recap-open-btn"),
    recapPanel: byId("mem-recap-panel"),
    recapHeading: byId("mem-recap-heading"),
    recapPlayBtn: byId("mem-recap-play-btn"),
    recapCloseBtn: byId("mem-recap-close-btn"),
    recapTrack: byId("mem-recap-track"),
    recapPrev: byId("mem-recap-prev"),
    recapNext: byId("mem-recap-next"),
    recapDots: byId("mem-recap-dots"),
    recapSummary: byId("mem-recap-summary"),
    recapFeedback: byId("mem-recap-feedback"),
    recapToPostBtn: byId("mem-recap-to-post-btn"),
  };

  let editingMemoryId = null;
  let chosenPlace = null;
  let chosenFiles = [];
  let searchIndexPromise = null;
  let cachedMemories = [];
  let deleteModal = null;

  // Monthly carousel state
  let recapSlides = [];
  let recapPlaces = [];
  let recapIndex = 0;
  let recapTimer = null;
  let recapPlaying = true;
  let handledMonthlyDeepLink = false;

  function isVideoUrl(url) {
    return /\.(mp4|webm|mov|m4v)(\?|$)/i.test(String(url || ""));
  }

  function isVideoFile(file) {
    return Boolean(file && String(file.type || "").startsWith("video/"));
  }

  function setFeedback(msg = "", type = "error") {
    if (!els.feedback) return;
    if (!msg) {
      els.feedback.hidden = true;
      els.feedback.textContent = "";
      return;
    }
    els.feedback.hidden = false;
    els.feedback.className = `auth-feedback auth-feedback--${type}`;
    els.feedback.textContent = msg;
  }

  function setRecapFeedback(msg = "", type = "error") {
    if (!els.recapFeedback) return;
    if (!msg) {
      els.recapFeedback.hidden = true;
      els.recapFeedback.textContent = "";
      return;
    }
    els.recapFeedback.hidden = false;
    els.recapFeedback.className = `auth-feedback auth-feedback--${type}`;
    els.recapFeedback.textContent = msg;
  }

  async function loadSearchIndex() {
    if (!searchIndexPromise) {
      searchIndexPromise = fetch("data/search-index.json")
        .then((r) => (r.ok ? r.json() : []))
        .then((data) => (Array.isArray(data) ? data : Array.isArray(data?.places) ? data.places : []))
        .catch(() => []);
    }
    return searchIndexPromise;
  }

  function renderSelectedPlace() {
    if (!els.selectedPlace) return;
    if (!chosenPlace) {
      els.selectedPlace.innerHTML = "";
      return;
    }
    els.selectedPlace.innerHTML = `
      <span class="comm-place-tag">
        <span style="display:inline-flex;align-items:center;gap:5px;">${PIN_SVG}<span>${escapeHtml(chosenPlace.name)}</span></span>
        <button type="button" id="mem-clear-place" aria-label="تغيير المكان">×</button>
      </span>
    `;
    byId("mem-clear-place")?.addEventListener("click", () => {
      chosenPlace = null;
      renderSelectedPlace();
    });
  }

  function renderPhotoPreviews() {
    if (!els.photoPreviews) return;
    els.photoPreviews.innerHTML = chosenFiles
      .map((f, idx) => {
        const url = URL.createObjectURL(f);
        const mediaEl = isVideoFile(f)
          ? `<video src="${url}" muted playsinline preload="metadata"></video>`
          : `<img src="${url}" alt="معاينة" />`;
        return `
          <div class="comm-photo-thumb">
            ${mediaEl}
            <button type="button" data-mem-remove-photo="${idx}" aria-label="إزالة">×</button>
          </div>
        `;
      })
      .join("");
  }

  function resetForm() {
    editingMemoryId = null;
    chosenPlace = null;
    chosenFiles = [];
    els.form?.reset();
    if (els.dateInput) els.dateInput.value = new Date().toISOString().slice(0, 10);
    if (els.formTitle) els.formTitle.textContent = "ذكرى جديدة";
    if (els.submitBtn) els.submitBtn.textContent = "حفظ الذكرى الخاصة";
    if (els.photosWrap) els.photosWrap.hidden = false;
    renderSelectedPlace();
    renderPhotoPreviews();
    setFeedback("");
  }

  function openForCreate(prefillPlace = null) {
    resetForm();
    if (prefillPlace?.name) {
      chosenPlace = prefillPlace;
      renderSelectedPlace();
    }
    els.composer.hidden = false;
    els.titleInput?.focus();
  }

  function openForEdit(mem) {
    resetForm();
    editingMemoryId = mem.id;
    chosenPlace = {
      id: mem.place_id,
      name: mem.place_name,
      category: mem.place_category || "",
      address: mem.place_address || "",
    };
    renderSelectedPlace();
    els.formTitle.textContent = "تعديل الذكرى الخاصة";
    els.submitBtn.textContent = "حفظ التعديل";
    els.titleInput.value = mem.title || "";
    els.dateInput.value = mem.visited_on || new Date().toISOString().slice(0, 10);
    els.descInput.value = mem.description || "";
    els.photosWrap.hidden = true;
    els.composer.hidden = false;
    els.composer.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function uploadPrivateMedia(userId, files) {
    const client = supa.getClient();
    const paths = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const ext = ALLOWED_MEDIA[file.type];
      if (!ext || file.size > MAX_MEDIA_BYTES) {
        throw new Error("الملفات المسموح بها: صور (JPG / PNG / WebP) أو فيديو (MP4 / WebM / MOV) بحد أقصى 25 ميجابايت.");
      }
      const path = `${userId}/${Date.now()}-${i + 1}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error } = await client.storage.from("memories-images").upload(path, file, {
        contentType: file.type,
        cacheControl: "3600",
        upsert: false,
      });
      if (error) throw error;
      paths.push(path);
    }
    return paths;
  }

  async function resolveSignedUrls(paths) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client || !paths.length) return new Map();
    const map = new Map();
    const { data } = await client.storage.from("memories-images").createSignedUrls(paths, 3600);
    if (Array.isArray(data)) {
      data.forEach((item) => {
        if (item?.path && item?.signedUrl) map.set(item.path, item.signedUrl);
      });
    }
    return map;
  }

  /* ---------- End-of-Month Live Horizontal RTL Carousel Recap ---------- */
  function stopCarouselTimer() {
    if (recapTimer) {
      clearInterval(recapTimer);
      recapTimer = null;
    }
  }

  function updateCarouselPosition() {
    if (!els.recapTrack || !recapSlides.length) return;
    const total = recapSlides.length;
    recapIndex = ((recapIndex % total) + total) % total;
    // Track viewport is direction:ltr while slides are direction:rtl,
    // so translating -recapIndex*100% glides each card smoothly from RIGHT to LEFT!
    els.recapTrack.style.transform = `translate3d(-${recapIndex * 100}%, 0, 0)`;

    if (els.recapDots) {
      els.recapDots.querySelectorAll(".mem-carousel__dot").forEach((dot, idx) => {
        dot.classList.toggle("is-active", idx === recapIndex);
      });
    }
  }

  function startCarouselTimer() {
    stopCarouselTimer();
    if (!recapPlaying || recapSlides.length <= 1) return;
    recapTimer = setInterval(() => {
      recapIndex = (recapIndex + 1) % recapSlides.length;
      updateCarouselPosition();
    }, 3600);
  }

  function formatMonthLabelAr(date = new Date()) {
    try {
      return new Intl.DateTimeFormat("ar-EG", { month: "long", year: "numeric" }).format(date);
    } catch {
      return "هذا الشهر";
    }
  }

  function formatShortDateAr(isoOrYmd) {
    const ms = Date.parse(isoOrYmd);
    if (!Number.isFinite(ms)) return String(isoOrYmd || "");
    try {
      return new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "short" }).format(new Date(ms));
    } catch {
      return String(isoOrYmd || "");
    }
  }

  async function openMonthlyRecap() {
    if (!els.recapPanel) return;
    setRecapFeedback("");
    stopCarouselTimer();

    const uid = auth?.getState()?.user?.id;
    const client = supa?.getClient ? supa.getClient() : null;
    if (!uid || !client) return;

    els.recapPanel.hidden = false;
    els.recapTrack.innerHTML = `<div class="mem-carousel__slide"><div class="mem-carousel__media">جاري تجهيز ملخص خروجات الشهر…</div></div>`;
    els.recapDots.innerHTML = "";

    const monthCutoff = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();
    const [postsRes, memRes] = await Promise.all([
      client
        .from("posts")
        .select("id, title, content, places, created_at, post_images(image_url, sort_order)")
        .eq("user_id", uid)
        .eq("is_deleted", false)
        .gte("created_at", monthCutoff)
        .order("created_at", { ascending: true }),
      client
        .from("memories")
        .select("*")
        .eq("user_id", uid)
        .gte("created_at", monthCutoff)
        .order("visited_on", { ascending: true }),
    ]);

    const monthlyPosts = Array.isArray(postsRes.data) ? postsRes.data : [];
    const monthlyMems = Array.isArray(memRes.data) ? memRes.data : [];

    const memPaths = monthlyMems.flatMap((m) => (Array.isArray(m.images) ? m.images : [])).filter((p) => !/^https?:\/\//i.test(p));
    const signedMap = await resolveSignedUrls(memPaths);

    const combined = [];
    const uniquePlacesMap = new Map();

    monthlyPosts.forEach((p) => {
      const sortedMedia = (p.post_images || [])
        .slice()
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map((i) => sanitizeUrl(i.image_url))
        .filter(Boolean);
      const places = Array.isArray(p.places) ? p.places : [];
      places.forEach((pl) => {
        if (pl?.name && !uniquePlacesMap.has(pl.name)) {
          uniquePlacesMap.set(pl.name, pl);
        }
      });
      combined.push({
        sourceLabel: "منشور مجتمع",
        dateIso: p.created_at,
        title: p.title || places[0]?.name || "خروجة في Spotly",
        placeName: places.map((x) => x.name).filter(Boolean).join("، "),
        excerpt: String(p.content || "").slice(0, 140),
        mediaUrl: sortedMedia[0] || "",
      });
    });

    monthlyMems.forEach((m) => {
      const imgs = (Array.isArray(m.images) ? m.images : [])
        .map((p) => (/^https?:\/\//i.test(p) ? p : signedMap.get(p) || ""))
        .filter(Boolean);
      if (m.place_name && !uniquePlacesMap.has(m.place_name)) {
        uniquePlacesMap.set(m.place_name, {
          id: m.place_id || null,
          name: m.place_name,
          category: m.place_category || "",
          area: m.place_address || "",
        });
      }
      combined.push({
        sourceLabel: "ذكرى خاصة",
        isPrivateMemory: true,
        dateIso: m.visited_on || m.created_at,
        title: m.title || m.place_name || "ذكرى خروجة",
        placeName: m.place_name || "",
        excerpt: String(m.description || "").slice(0, 140),
        mediaUrl: imgs[0] || "",
      });
    });

    combined.sort((a, b) => (Date.parse(a.dateIso) || 0) - (Date.parse(b.dateIso) || 0));
    recapSlides = combined;
    recapPlaces = Array.from(uniquePlacesMap.values());
    recapIndex = 0;

    const monthName = formatMonthLabelAr(new Date());
    if (els.recapHeading) {
      els.recapHeading.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px;">${SPARKLES_SVG}<span>ملخص خروجات ${escapeHtml(monthName)}</span></span>`;
    }

    if (!recapSlides.length) {
      els.recapTrack.innerHTML = `
        <div class="mem-carousel__slide">
          <div class="mem-carousel__media">ابدأ بتوثيق خروجاتك هذا الشهر ليظهر هنا عرض حي لذكرياتك</div>
          <h4>لا توجد خروجات مسجّلة خلال آخر 30 يومًا</h4>
          <p>أضف ذكرى خاصة أو انشر بوست بخروجة جديدة ليتم تجميعها تلقائيًا في ملخص نهاية الشهر.</p>
        </div>
      `;
      els.recapDots.innerHTML = "";
      els.recapSummary.value = `ملخص خروجاتي خلال ${monthName} على Spotly\nمستعد لبداية شهر جديد مليان أماكن وخروجات حلوة!`;
      return;
    }

    els.recapTrack.innerHTML = recapSlides
      .map((slide) => {
        const mediaHtml = slide.mediaUrl
          ? isVideoUrl(slide.mediaUrl)
            ? `<video src="${escapeHtml(slide.mediaUrl)}" controls muted playsinline preload="metadata"></video>`
            : `<img src="${escapeHtml(slide.mediaUrl)}" alt="${escapeHtml(slide.title)}" />`
          : `<span style="display:inline-flex;align-items:center;gap:8px;">${SPARKLES_SVG}<span>${escapeHtml(slide.title)}</span></span>`;

        return `
          <div class="mem-carousel__slide">
            <div class="mem-carousel__media">${mediaHtml}</div>
            <div class="mem-carousel__slide-meta">
              <span style="display:inline-flex;align-items:center;gap:5px;">${escapeHtml(formatShortDateAr(slide.dateIso))}${slide.placeName ? ` · ${PIN_SVG}<span>${escapeHtml(slide.placeName)}</span>` : ""}</span>
              <span class="comment-status-badge" style="background:#eef4ff;color:#14224a;display:inline-flex;align-items:center;gap:4px;">${slide.isPrivateMemory ? LOCK_SVG : ""}<span>${escapeHtml(slide.sourceLabel)}</span></span>
            </div>
            <h4>${escapeHtml(slide.title)}</h4>
            ${slide.excerpt ? `<p>${escapeHtml(slide.excerpt)}${slide.excerpt.length >= 140 ? "…" : ""}</p>` : ""}
          </div>
        `;
      })
      .join("");

    els.recapDots.innerHTML = recapSlides
      .map(
        (_, idx) =>
          `<button type="button" class="mem-carousel__dot ${idx === 0 ? "is-active" : ""}" data-recap-dot="${idx}" aria-label="شريحة ${idx + 1}"></button>`,
      )
      .join("");

    // Auto-generate monthly recap summary caption
    const placeNamesList = recapPlaces.map((p) => p.name).slice(0, 8);
    const lines = [
      `ملخص خروجاتي في ${monthName} على Spotly!`,
      `طلعت ${recapSlides.length} خروجة هذا الشهر${placeNamesList.length ? ` وزرنا أماكن جميلة مثل: ${placeNamesList.join("، ")}` : ""}.`,
    ];
    const highlights = recapSlides
      .slice(0, 4)
      .map((s) => `• ${s.title}${s.placeName && s.placeName !== s.title ? ` (${s.placeName})` : ""}`);
    if (highlights.length) {
      lines.push("");
      lines.push("أبرز لحظات الشهر:");
      lines.push(...highlights);
    }
    lines.push("");
    lines.push("#Spotly #ملخص_الشهر #خروجات");

    els.recapSummary.value = lines.join("\n");
    recapPlaying = true;
    if (els.recapPlayBtn) els.recapPlayBtn.innerHTML = `${PAUSE_SVG}<span>إيقاف مؤقت</span>`;
    updateCarouselPosition();
    startCarouselTimer();
    els.recapPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function loadMemories() {
    const client = supa?.getClient ? supa.getClient() : null;
    const uid = auth?.getState()?.user?.id;
    if (!client || !uid || !els.list) return;

    const { data, error } = await client
      .from("memories")
      .select("*")
      .eq("user_id", uid)
      .order("visited_on", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) {
      els.list.innerHTML = `<div class="state-box state-box--error"><p>${escapeHtml(error.message)}</p></div>`;
      return;
    }

    cachedMemories = Array.isArray(data) ? data : [];
    if (!cachedMemories.length) {
      els.list.innerHTML = `<div class="state-box"><h3>لا توجد ذكريات مسجّلة بعد</h3><p>سجّل ذكرياتك الخاصة مع الأماكن التي تحبها لتظل محفوظة لك وحدك.</p></div>`;
      return;
    }

    const allPaths = cachedMemories.flatMap((m) => (Array.isArray(m.images) ? m.images : [])).filter((p) => !/^https?:\/\//i.test(p));
    const signedMap = await resolveSignedUrls(allPaths);

    els.list.innerHTML = cachedMemories
      .map((m) => {
        const media = (Array.isArray(m.images) ? m.images : [])
          .map((p) => (/^https?:\/\//i.test(p) ? p : signedMap.get(p) || ""))
          .filter(Boolean);

        return `
          <article class="comm-card">
            <div class="comm-card__top">
              <div>
                <h3 class="comm-card__title">${escapeHtml(m.title)}</h3>
                <div class="comm-author__meta" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  ${CAL_SVG}<span>${escapeHtml(m.visited_on || "")}</span> · ${PIN_SVG}${
                    m.place_id && !String(m.place_id).startsWith("custom:")
                      ? `<a href="pages/place.html?id=${encodeURIComponent(m.place_id)}" style="color:#087a90;font-weight:800;">${escapeHtml(m.place_name)}</a>`
                      : `<strong>${escapeHtml(m.place_name)}</strong>`
                  }
                </div>
              </div>
              <span class="comment-status-badge" style="background:#f3efff;color:#462a9d;display:inline-flex;align-items:center;gap:4px;">${LOCK_SVG}<span>ذكرى خاصة</span></span>
            </div>

            ${m.description ? `<p class="comm-card__body">${escapeHtml(m.description)}</p>` : ""}

            ${
              media.length
                ? window.SpotlyMediaCarousel?.buildGalleryHtml
                  ? window.SpotlyMediaCarousel.buildGalleryHtml(media, {
                      altText: m.title,
                      zoomable: false,
                    })
                  : `<div class="comm-gallery">
                      ${media
                        .map((u) =>
                          isVideoUrl(u)
                            ? `<video src="${escapeHtml(u)}" controls playsinline preload="metadata"></video>`
                            : `<img src="${escapeHtml(u)}" alt="${escapeHtml(m.title)}" loading="lazy" />`,
                        )
                        .join("")}
                    </div>`
                : ""
            }

            <div class="comm-card__foot">
              <div class="comm-card__actions">
                <button type="button" class="comm-btn comm-btn--ghost" data-edit-mem="${escapeHtml(m.id)}">تعديل</button>
                <button type="button" class="comm-btn comm-btn--danger" data-delete-mem="${escapeHtml(m.id)}">حذف</button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
    window.SpotlyMediaCarousel?.initAll?.(els.list);
  }

  function ensureDeleteModal() {
    if (deleteModal) return deleteModal;
    deleteModal = document.createElement("dialog");
    deleteModal.className = "spotly-auth-dialog";
    deleteModal.innerHTML = `
      <div class="spotly-auth-dialog__head">
        <div>
          <h2 class="spotly-auth-dialog__title">حذف الذكرى الخاصة</h2>
          <p class="spotly-auth-dialog__msg">هل تريد حذف هذه الذكرى الخاصة نهائيًا؟</p>
        </div>
        <button type="button" class="spotly-auth-dialog__close" data-md-close aria-label="إغلاق">×</button>
      </div>
      <div class="spotly-confirm-actions">
        <button type="button" class="spotly-confirm-danger" id="mem-del-confirm">نعم، احذف الذكرى</button>
        <button type="button" class="spotly-confirm-cancel" data-md-close>إلغاء</button>
      </div>
    `;
    document.body.appendChild(deleteModal);
    deleteModal.querySelectorAll("[data-md-close]").forEach((b) => b.addEventListener("click", () => deleteModal.close()));
    deleteModal.addEventListener("click", (e) => {
      if (e.target === deleteModal) deleteModal.close();
    });
    return deleteModal;
  }

  function confirmDeleteMemory(memId) {
    const dlg = ensureDeleteModal();
    const oldBtn = dlg.querySelector("#mem-del-confirm");
    const btn = oldBtn.cloneNode(true);
    oldBtn.replaceWith(btn);
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        const client = supa.getClient();
        await client.from("memories").delete().eq("id", memId);
        dlg.close();
        await loadMemories();
      } finally {
        btn.disabled = false;
      }
    });
    dlg.showModal();
  }

  /* ---------- Events ---------- */
  els.newBtn?.addEventListener("click", () => openForCreate());
  els.cancelBtn?.addEventListener("click", () => {
    resetForm();
    els.composer.hidden = true;
  });

  els.recapOpenBtn?.addEventListener("click", () => openMonthlyRecap());
  els.recapCloseBtn?.addEventListener("click", () => {
    stopCarouselTimer();
    els.recapPanel.hidden = true;
  });
  els.recapPlayBtn?.addEventListener("click", () => {
    recapPlaying = !recapPlaying;
    els.recapPlayBtn.innerHTML = recapPlaying ? `${PAUSE_SVG}<span>إيقاف مؤقت</span>` : `${PLAY_SVG}<span>تشغيل العرض</span>`;
    if (recapPlaying) startCarouselTimer();
    else stopCarouselTimer();
  });
  els.recapPrev?.addEventListener("click", () => {
    recapIndex -= 1;
    updateCarouselPosition();
    if (recapPlaying) startCarouselTimer();
  });
  els.recapNext?.addEventListener("click", () => {
    recapIndex += 1;
    updateCarouselPosition();
    if (recapPlaying) startCarouselTimer();
  });
  els.recapDots?.addEventListener("click", (e) => {
    const dot = e.target.closest("[data-recap-dot]");
    if (!dot) return;
    recapIndex = Number(dot.getAttribute("data-recap-dot"));
    updateCarouselPosition();
    if (recapPlaying) startCarouselTimer();
  });

  els.recapToPostBtn?.addEventListener("click", () => {
    const summaryText = els.recapSummary?.value?.trim() || "";
    if (summaryText.length < 2) {
      setRecapFeedback("اكتب ملخصًا قصيرًا أولًا قبل التحويل إلى بوست.");
      return;
    }
    stopCarouselTimer();
    els.recapPanel.hidden = true;
    document.dispatchEvent(
      new CustomEvent("spotly:open-post-prefill", {
        detail: {
          text: summaryText,
          places: recapPlaces.slice(0, 6),
        },
      }),
    );
  });

  let timer = null;
  els.placeSearch?.addEventListener("input", () => {
    clearTimeout(timer);
    const q = els.placeSearch.value.trim();
    if (q.length < 2) {
      els.placeResults.hidden = true;
      return;
    }
    timer = setTimeout(async () => {
      const idx = await loadSearchIndex();
      const matches = searchPlaces(idx, q, 8);
      if (!matches.length) {
        els.placeResults.innerHTML = `<li style="padding:8px 10px;color:#5b678c;font-size:0.84rem;">اضغط «اعتماد الاسم» لحفظ اسم المكان كما كتبته.</li>`;
        els.placeResults.hidden = false;
        return;
      }
      els.placeResults.innerHTML = matches
        .map(
          (pl) => `
            <li>
              <button type="button" data-mem-pick='${escapeHtml(JSON.stringify({ id: pl.id, name: pl.name, category: pl.category, address: pl.address || "" }))}'>
                <strong>${escapeHtml(pl.name)}</strong>
                <span style="font-size:0.78rem;color:#5b678c;">${escapeHtml(pl.address || pl.governorateName || "")}</span>
              </button>
            </li>
          `,
        )
        .join("");
      els.placeResults.hidden = false;
    }, 180);
  });

  els.placeResults?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-mem-pick]");
    if (!btn) return;
    chosenPlace = JSON.parse(btn.getAttribute("data-mem-pick"));
    els.placeSearch.value = "";
    els.placeResults.hidden = true;
    renderSelectedPlace();
  });

  els.setCustomBtn?.addEventListener("click", () => {
    const val = els.placeSearch.value.trim();
    if (!val) return;
    chosenPlace = { id: `custom:${val}`, name: val, category: "", address: "" };
    els.placeSearch.value = "";
    els.placeResults.hidden = true;
    renderSelectedPlace();
  });

  els.photosInput?.addEventListener("change", () => {
    chosenFiles = [...chosenFiles, ...Array.from(els.photosInput.files || [])].slice(0, 6);
    renderPhotoPreviews();
  });

  els.photoPreviews?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-mem-remove-photo]");
    if (!btn) return;
    chosenFiles.splice(Number(btn.getAttribute("data-mem-remove-photo")), 1);
    renderPhotoPreviews();
  });

  els.form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    setFeedback("");
    const uid = auth?.getState()?.user?.id;
    const client = supa?.getClient ? supa.getClient() : null;
    if (!uid || !client) return;

    if (!chosenPlace && els.placeSearch.value.trim()) {
      const name = els.placeSearch.value.trim();
      chosenPlace = { id: `custom:${name}`, name };
    }
    if (!chosenPlace?.name) {
      setFeedback("اختر المكان المرتبط بالذكرى أو اكتب اسمه.");
      return;
    }

    const title = els.titleInput.value.trim();
    const visitedOn = els.dateInput.value || new Date().toISOString().slice(0, 10);
    const description = els.descInput.value.trim();
    if (!title) {
      setFeedback("اكتب عنوانًا للذكرى.");
      return;
    }

    els.submitBtn.disabled = true;
    els.submitBtn.textContent = "جاري الحفظ…";
    try {
      if (editingMemoryId) {
        const { error } = await client
          .from("memories")
          .update({
            place_id: chosenPlace.id || `custom:${chosenPlace.name}`,
            place_name: chosenPlace.name,
            place_category: chosenPlace.category || null,
            place_address: chosenPlace.address || null,
            title,
            description: description || null,
            visited_on: visitedOn,
            updated_at: new Date().toISOString(),
          })
          .eq("id", editingMemoryId)
          .eq("user_id", uid);
        if (error) throw error;
      } else {
        const uploadedPaths = chosenFiles.length ? await uploadPrivateMedia(uid, chosenFiles) : [];
        const { error } = await client.from("memories").insert({
          user_id: uid,
          place_id: chosenPlace.id || `custom:${chosenPlace.name}`,
          place_name: chosenPlace.name,
          place_category: chosenPlace.category || null,
          place_address: chosenPlace.address || null,
          title,
          description: description || null,
          images: uploadedPaths,
          visited_on: visitedOn,
        });
        if (error) throw error;
      }

      resetForm();
      els.composer.hidden = true;
      await loadMemories();
    } catch (err) {
      setFeedback(err?.message || "تعذر حفظ الذكرى الخاصة.");
    } finally {
      els.submitBtn.disabled = false;
      els.submitBtn.textContent = editingMemoryId ? "حفظ التعديل" : "حفظ الذكرى الخاصة";
    }
  });

  els.list?.addEventListener("click", (e) => {
    const editBtn = e.target.closest("[data-edit-mem]");
    if (editBtn) {
      const mem = cachedMemories.find((m) => m.id === editBtn.getAttribute("data-edit-mem"));
      if (mem) openForEdit(mem);
      return;
    }
    const delBtn = e.target.closest("[data-delete-mem]");
    if (delBtn) {
      confirmDeleteMemory(delBtn.getAttribute("data-delete-mem"));
    }
  });

  window.SpotlyMemories = {
    load: loadMemories,
    openForCreate,
    openMonthlyRecap,
  };

  document.addEventListener("spotly:profile-ready", async () => {
    await loadMemories();
    const params = new URLSearchParams(window.location.search);
    if (params.get("action") === "add-memory") {
      openForCreate({
        id: params.get("placeId") || `custom:${params.get("placeName") || ""}`,
        name: params.get("placeName") || "",
        category: params.get("placeCategory") || "",
        address: params.get("placeAddress") || "",
      });
    } else if (!handledMonthlyDeepLink && params.get("recap") === "monthly") {
      handledMonthlyDeepLink = true;
      await openMonthlyRecap();
    }
  });
})();
