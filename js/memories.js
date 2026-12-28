/* ===== SPOTLY — Private Personal Memories (Owner-Only RLS + Signed Private Storage) ===== */
import { searchPlaces } from "./search-matching.js";

(() => {
  const supa = window.SpotlySupabase;
  const auth = window.SpotlyAuth;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const byId = (id) => document.getElementById(id);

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
  };

  let editingMemoryId = null;
  let chosenPlace = null;
  let chosenFiles = [];
  let searchIndexPromise = null;
  let cachedMemories = [];
  let deleteModal = null;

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

  async function loadSearchIndex() {
    if (!searchIndexPromise) {
      searchIndexPromise = fetch("data/search-index.json")
        .then((r) => (r.ok ? r.json() : []))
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
        <span>📍 ${escapeHtml(chosenPlace.name)}</span>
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
        return `
          <div class="comm-photo-thumb">
            <img src="${url}" alt="معاينة" />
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

  async function uploadPrivateImages(userId, files) {
    const client = supa.getClient();
    const allowed = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
    const paths = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const ext = allowed[file.type];
      if (!ext || file.size > 5 * 1024 * 1024) {
        throw new Error("الصور يجب أن تكون JPG أو PNG أو WebP وبحد أقصى 5 ميجابايت.");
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
        const imgs = (Array.isArray(m.images) ? m.images : [])
          .map((p) => (/^https?:\/\//i.test(p) ? p : signedMap.get(p) || ""))
          .filter(Boolean);

        return `
          <article class="comm-card">
            <div class="comm-card__top">
              <div>
                <h3 class="comm-card__title">${escapeHtml(m.title)}</h3>
                <div class="comm-author__meta">
                  📅 ${escapeHtml(m.visited_on || "")} · 📍 ${
                    m.place_id && !String(m.place_id).startsWith("custom:")
                      ? `<a href="pages/place.html?id=${encodeURIComponent(m.place_id)}" style="color:#087a90;font-weight:800;">${escapeHtml(m.place_name)}</a>`
                      : `<strong>${escapeHtml(m.place_name)}</strong>`
                  }
                </div>
              </div>
              <span class="comment-status-badge" style="background:#f3efff;color:#462a9d;">ذكرى خاصة 🔒</span>
            </div>

            ${m.description ? `<p class="comm-card__body">${escapeHtml(m.description)}</p>` : ""}

            ${
              imgs.length
                ? `<div class="comm-gallery">
                    ${imgs.map((u) => `<img src="${escapeHtml(u)}" alt="${escapeHtml(m.title)}" loading="lazy" />`).join("")}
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
    chosenFiles = [...chosenFiles, ...Array.from(els.photosInput.files || [])].slice(0, 5);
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
        const uploadedPaths = chosenFiles.length ? await uploadPrivateImages(uid, chosenFiles) : [];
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
    }
  });
})();
