/* ===== SPOTLY — Community Feed, Composer & Multi-Image Upload ===== */
import { searchPlaces } from "./search-matching.js";

(() => {
  const supa = window.SpotlySupabase;
  const auth = window.SpotlyAuth;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const sanitizeUrl = supa?.sanitizeUrl || ((u) => String(u || ""));

  const byId = (id) => document.getElementById(id);

  const els = {
    newPostBtn: byId("comm-new-post-btn"),
    composer: byId("comm-composer"),
    composerTitle: byId("comm-composer-title"),
    composerCancel: byId("comm-composer-cancel"),
    form: byId("comm-post-form"),
    titleInput: byId("comm-post-title"),
    contentInput: byId("comm-post-content"),
    placeSearch: byId("comm-place-search"),
    addCustomPlaceBtn: byId("comm-add-custom-place"),
    placeResults: byId("comm-place-results"),
    selectedPlaces: byId("comm-selected-places"),
    photosField: byId("comm-photos-field"),
    photosInput: byId("comm-post-photos"),
    photoPreviews: byId("comm-photo-previews"),
    feedback: byId("comm-form-feedback"),
    submitBtn: byId("comm-submit-btn"),
    loading: byId("comm-loading"),
    empty: byId("comm-empty"),
    feed: byId("comm-feed"),
    lightbox: byId("comm-lightbox"),
    lightboxImg: byId("comm-lightbox-img"),
    lightboxClose: byId("comm-lightbox-close"),
  };

  let editingPostId = null;
  let selectedPlaces = [];
  let selectedFiles = [];
  let searchIndexPromise = null;
  let cachedPosts = [];
  let deleteConfirmModal = null;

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

  function formatDateAr(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    try {
      return new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
    } catch {
      return new Date(ms).toLocaleDateString("ar-EG");
    }
  }

  async function loadSearchIndex() {
    if (!searchIndexPromise) {
      searchIndexPromise = fetch("data/search-index.json")
        .then((res) => (res.ok ? res.json() : []))
        .catch(() => []);
    }
    return searchIndexPromise;
  }

  function renderSelectedPlaces() {
    if (!els.selectedPlaces) return;
    els.selectedPlaces.innerHTML = selectedPlaces
      .map(
        (p, idx) => `
          <span class="comm-place-tag">
            <span>📍 ${escapeHtml(p.name)}</span>
            <button type="button" data-remove-place="${idx}" aria-label="إزالة المكان">×</button>
          </span>
        `,
      )
      .join("");
  }

  function addPlaceItem(place) {
    const cleanName = String(place?.name || "").trim().slice(0, 120);
    if (!cleanName) return;
    if (selectedPlaces.length >= 6) {
      setFeedback("الحد الأقصى 6 أماكن مرتبطة بالمنشور الواحد.");
      return;
    }
    const id = place.id ? String(place.id) : `custom:${cleanName}`;
    if (selectedPlaces.some((p) => p.id === id || p.name === cleanName)) return;
    selectedPlaces.push({
      id: place.id || null,
      name: cleanName,
      category: place.category || "",
      area: place.district || place.city || place.governorateName || "",
    });
    renderSelectedPlaces();
  }

  function renderPhotoPreviews() {
    if (!els.photoPreviews) return;
    els.photoPreviews.innerHTML = selectedFiles
      .map((file, idx) => {
        const url = URL.createObjectURL(file);
        return `
          <div class="comm-photo-thumb">
            <img src="${url}" alt="معاينة صورة ${idx + 1}" />
            <button type="button" data-remove-photo="${idx}" aria-label="حذف الصورة">×</button>
          </div>
        `;
      })
      .join("");
  }

  function resetComposer() {
    editingPostId = null;
    selectedPlaces = [];
    selectedFiles = [];
    els.form?.reset();
    if (els.composerTitle) els.composerTitle.textContent = "شارك خروجتك";
    if (els.submitBtn) els.submitBtn.textContent = "نشر في المجتمع";
    if (els.photosField) els.photosField.hidden = false;
    if (els.placeResults) els.placeResults.hidden = true;
    renderSelectedPlaces();
    renderPhotoPreviews();
    setFeedback("");
  }

  function openComposerForCreate() {
    resetComposer();
    els.composer.hidden = false;
    els.composer.scrollIntoView({ behavior: "smooth", block: "nearest" });
    els.titleInput?.focus();
  }

  function openComposerForEdit(post) {
    resetComposer();
    editingPostId = post.id;
    els.composerTitle.textContent = "تعديل المنشور";
    els.submitBtn.textContent = "حفظ التعديلات";
    els.titleInput.value = post.title || "";
    els.contentInput.value = post.content || "";
    selectedPlaces = Array.isArray(post.places) ? post.places.map((p) => ({ ...p })) : [];
    // Hide photo upload input when editing text/places to keep existing post_images intact
    els.photosField.hidden = true;
    renderSelectedPlaces();
    els.composer.hidden = false;
    els.composer.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function ensureDeleteConfirmModal() {
    if (deleteConfirmModal) return deleteConfirmModal;
    deleteConfirmModal = document.createElement("dialog");
    deleteConfirmModal.className = "spotly-auth-dialog";
    deleteConfirmModal.innerHTML = `
      <div class="spotly-auth-dialog__head">
        <div>
          <h2 class="spotly-auth-dialog__title">حذف المنشور</h2>
          <p class="spotly-auth-dialog__msg">هل أنت متأكد من حذف هذا المنشور؟ سيتم حذف صوره وتعليقاته أيضًا ولا يمكن التراجع.</p>
        </div>
        <button type="button" class="spotly-auth-dialog__close" data-del-cancel aria-label="إغلاق">×</button>
      </div>
      <div class="spotly-confirm-actions">
        <button type="button" class="spotly-confirm-danger" id="comm-del-confirm">نعم، احذف المنشور</button>
        <button type="button" class="spotly-confirm-cancel" data-del-cancel>إلغاء</button>
      </div>
    `;
    document.body.appendChild(deleteConfirmModal);
    deleteConfirmModal.querySelectorAll("[data-del-cancel]").forEach((btn) => {
      btn.addEventListener("click", () => deleteConfirmModal.close());
    });
    deleteConfirmModal.addEventListener("click", (e) => {
      if (e.target === deleteConfirmModal) deleteConfirmModal.close();
    });
    return deleteConfirmModal;
  }

  function confirmDeletePost(postId) {
    const dialog = ensureDeleteConfirmModal();
    const confirmBtn = dialog.querySelector("#comm-del-confirm");
    const cloned = confirmBtn.cloneNode(true);
    confirmBtn.replaceWith(cloned);
    cloned.addEventListener("click", async () => {
      cloned.disabled = true;
      try {
        const client = supa.getClient();
        const { error } = await client.from("posts").delete().eq("id", postId);
        if (error) throw error;
        dialog.close();
        await loadFeed();
      } catch (err) {
        setFeedback(err?.message || "تعذر حذف المنشور.");
        dialog.close();
      } finally {
        cloned.disabled = false;
      }
    });
    dialog.showModal();
  }

  async function uploadPostPhotos(userId, postId, files) {
    const client = supa.getClient();
    const allowed = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
    const records = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const ext = allowed[file.type];
      if (!ext || file.size > 5 * 1024 * 1024) {
        throw new Error("الصور المسموح بها JPG أو PNG أو WebP وبحد أقصى 5 ميجابايت لكل صورة.");
      }
      const path = `${userId}/${postId}/${Date.now()}-${i + 1}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error: uploadErr } = await client.storage.from("community-images").upload(path, file, {
        contentType: file.type,
        cacheControl: "3600",
        upsert: false,
      });
      if (uploadErr) {
        throw new Error(`تعذر رفع الصورة ${i + 1}: ${uploadErr.message}`);
      }
      const { data: pub } = client.storage.from("community-images").getPublicUrl(path);
      if (pub?.publicUrl) {
        records.push({
          post_id: postId,
          user_id: userId,
          image_url: pub.publicUrl,
          storage_path: path,
          sort_order: i,
        });
      }
    }

    if (records.length) {
      const { error: insertErr } = await client.from("post_images").insert(records);
      if (insertErr) throw insertErr;
    }
  }

  function renderFeed(posts) {
    const currentUid = auth?.getState()?.user?.id || null;
    if (!posts.length) {
      els.empty.hidden = false;
      els.feed.innerHTML = "";
      return;
    }
    els.empty.hidden = true;

    els.feed.innerHTML = posts
      .map((post) => {
        const author = post.profiles || {};
        const authorName = author.display_name || "مستكشف Spotly";
        const authorHandle = author.username ? `@${author.username}` : "";
        const avatarUrl = sanitizeUrl(author.avatar_url || "");
        const initial = escapeHtml((authorName || "S").trim().charAt(0).toUpperCase());
        const avatarHtml = avatarUrl
          ? `<img class="comm-author__avatar" src="${escapeHtml(avatarUrl)}" alt="" />`
          : `<span class="comm-author__avatar" aria-hidden="true">${initial}</span>`;

        const images = (post.post_images || [])
          .slice()
          .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
          .map((img) => sanitizeUrl(img.image_url))
          .filter(Boolean);

        const places = Array.isArray(post.places) ? post.places : [];
        const placesHtml = places.length
          ? `<div class="comm-place-tags">
              ${places
                .map((pl) => {
                  if (pl.id && !String(pl.id).startsWith("custom:")) {
                    return `<a class="comm-place-tag" href="pages/place.html?id=${encodeURIComponent(pl.id)}">📍 ${escapeHtml(pl.name)}</a>`;
                  }
                  return `<span class="comm-place-tag">📍 ${escapeHtml(pl.name)}</span>`;
                })
                .join("")}
            </div>`
          : "";

        const galleryHtml = images.length
          ? `<div class="comm-gallery">
              ${images.map((url) => `<img src="${escapeHtml(url)}" alt="${escapeHtml(post.title)}" loading="lazy" data-zoom-src="${escapeHtml(url)}" />`).join("")}
            </div>`
          : "";

        const publishedCommentsCount = Array.isArray(post.post_comments)
          ? post.post_comments.filter((c) => c.status === "published").length
          : 0;
        const isOwner = Boolean(currentUid && post.user_id === currentUid);

        return `
          <article class="comm-card" data-post-id="${escapeHtml(post.id)}">
            <div class="comm-card__top">
              <div class="comm-author">
                ${avatarHtml}
                <div>
                  <div class="comm-author__name">${escapeHtml(authorName)}</div>
                  <div class="comm-author__meta">
                    ${authorHandle ? `<span dir="ltr">${escapeHtml(authorHandle)}</span> · ` : ""}${escapeHtml(formatDateAr(post.created_at))}
                  </div>
                </div>
              </div>
            </div>

            <h2 class="comm-card__title">
              <a href="post.html?id=${encodeURIComponent(post.id)}">${escapeHtml(post.title)}</a>
            </h2>

            <p class="comm-card__body">${escapeHtml(post.content)}</p>

            ${placesHtml}
            ${galleryHtml}

            <div class="comm-card__foot">
              <div class="comm-card__actions">
                <a class="comm-btn comm-btn--cyan" href="post.html?id=${encodeURIComponent(post.id)}">
                  💬 التعليقات (${publishedCommentsCount})
                </a>
              </div>
              ${
                isOwner
                  ? `<div class="comm-card__actions">
                      <button type="button" class="comm-btn comm-btn--ghost" data-edit-post="${escapeHtml(post.id)}">تعديل</button>
                      <button type="button" class="comm-btn comm-btn--danger" data-delete-post="${escapeHtml(post.id)}">حذف</button>
                    </div>`
                  : ""
              }
            </div>
          </article>
        `;
      })
      .join("");
  }

  async function loadFeed() {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) {
      els.loading.hidden = true;
      els.empty.hidden = false;
      return;
    }
    els.loading.hidden = false;
    try {
      const { data, error } = await client
        .from("posts")
        .select(
          "id, user_id, title, content, places, created_at, updated_at, profiles(display_name, username, avatar_url), post_images(id, image_url, sort_order), post_comments(id, status)",
        )
        .eq("is_public", true)
        .eq("is_deleted", false)
        .order("created_at", { ascending: false })
        .limit(40);

      if (error) throw error;
      cachedPosts = Array.isArray(data) ? data : [];
      renderFeed(cachedPosts);
    } catch (err) {
      console.error("[Community] Feed load error:", err);
      els.empty.hidden = false;
      els.empty.querySelector("h2").textContent = "تعذر تحميل المنشورات حاليًا";
      els.empty.querySelector("p").textContent = err?.message || "تحقق من اتصالك بالإنترنت ثم أعد المحاولة.";
    } finally {
      els.loading.hidden = true;
    }
  }

  /* ---------- Event Bindings ---------- */
  els.newPostBtn?.addEventListener("click", () => {
    auth.requireAuth(() => openComposerForCreate(), {
      title: "شارك خروجتك مع مجتمع Spotly",
      message: "سجّل دخولك أو أنشئ حسابًا مجانيًا لنشر خروجاتك وصورك ومشاركتها مع الآخرين.",
    });
  });

  els.composerCancel?.addEventListener("click", () => {
    resetComposer();
    els.composer.hidden = true;
  });

  let placeTimer = null;
  els.placeSearch?.addEventListener("input", () => {
    clearTimeout(placeTimer);
    const query = els.placeSearch.value.trim();
    if (query.length < 2) {
      els.placeResults.hidden = true;
      return;
    }
    placeTimer = setTimeout(async () => {
      const index = await loadSearchIndex();
      const matches = searchPlaces(index, query, 8);
      if (!matches.length) {
        els.placeResults.innerHTML = `<li style="padding:8px 10px;color:#5b678c;font-size:0.86rem;">لم يُعثر على اسم مطابق في الدليل — يمكنك الضغط على «إضافة بالاسم».</li>`;
        els.placeResults.hidden = false;
        return;
      }
      els.placeResults.innerHTML = matches
        .map(
          (pl) => `
            <li>
              <button type="button" data-pick-place='${escapeHtml(JSON.stringify({ id: pl.id, name: pl.name, category: pl.category, district: pl.district || pl.city || "" }))}'>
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
    const btn = e.target.closest("[data-pick-place]");
    if (!btn) return;
    try {
      const item = JSON.parse(btn.getAttribute("data-pick-place"));
      addPlaceItem(item);
      els.placeSearch.value = "";
      els.placeResults.hidden = true;
    } catch {
      // Ignore parse error
    }
  });

  els.addCustomPlaceBtn?.addEventListener("click", () => {
    const val = els.placeSearch.value.trim();
    if (!val) return;
    addPlaceItem({ id: null, name: val });
    els.placeSearch.value = "";
    els.placeResults.hidden = true;
  });

  els.selectedPlaces?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-place]");
    if (!btn) return;
    const idx = Number(btn.getAttribute("data-remove-place"));
    selectedPlaces.splice(idx, 1);
    renderSelectedPlaces();
  });

  els.photosInput?.addEventListener("change", () => {
    const incoming = Array.from(els.photosInput.files || []);
    selectedFiles = [...selectedFiles, ...incoming].slice(0, 6);
    renderPhotoPreviews();
  });

  els.photoPreviews?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-photo]");
    if (!btn) return;
    const idx = Number(btn.getAttribute("data-remove-photo"));
    selectedFiles.splice(idx, 1);
    renderPhotoPreviews();
  });

  els.form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    setFeedback("");

    await auth.requireAuth(
      async (_session, user) => {
        const title = els.titleInput.value.trim();
        const content = els.contentInput.value.trim();
        if (title.length < 2) {
          setFeedback("اكتب عنوانًا واضحًا للخروجة (حرفين على الأقل).");
          return;
        }
        if (content.length < 2) {
          setFeedback("احكي تجربتك في نص المنشور قبل النشر.");
          return;
        }

        const client = supa.getClient();
        els.submitBtn.disabled = true;
        els.submitBtn.textContent = editingPostId ? "جاري حفظ التعديل…" : "جاري النشر…";

        try {
          if (editingPostId) {
            const { error } = await client
              .from("posts")
              .update({
                title,
                content,
                places: selectedPlaces,
                updated_at: new Date().toISOString(),
              })
              .eq("id", editingPostId)
              .eq("user_id", user.id);
            if (error) throw error;
          } else {
            const { data: created, error } = await client
              .from("posts")
              .insert({
                user_id: user.id,
                title,
                content,
                places: selectedPlaces,
                is_public: true,
              })
              .select("id")
              .single();
            if (error) throw error;

            if (selectedFiles.length && created?.id) {
              await uploadPostPhotos(user.id, created.id, selectedFiles);
            }
          }

          resetComposer();
          els.composer.hidden = true;
          await loadFeed();
        } catch (err) {
          setFeedback(err?.message || "تعذر حفظ المنشور. حاول مرة أخرى.");
        } finally {
          els.submitBtn.disabled = false;
          els.submitBtn.textContent = editingPostId ? "حفظ التعديلات" : "نشر في المجتمع";
        }
      },
      {
        title: "أنشئ حساب Spotly للمشاركة",
        message: "سجّل دخولك لنشر تجربتك في المجتمع.",
      },
    );
  });

  els.feed?.addEventListener("click", (e) => {
    const zoomImg = e.target.closest("[data-zoom-src]");
    if (zoomImg && els.lightbox) {
      els.lightboxImg.src = zoomImg.getAttribute("data-zoom-src");
      els.lightbox.showModal();
      return;
    }

    const editBtn = e.target.closest("[data-edit-post]");
    if (editBtn) {
      const id = editBtn.getAttribute("data-edit-post");
      const post = cachedPosts.find((p) => p.id === id);
      if (post) openComposerForEdit(post);
      return;
    }

    const delBtn = e.target.closest("[data-delete-post]");
    if (delBtn) {
      const id = delBtn.getAttribute("data-delete-post");
      confirmDeletePost(id);
    }
  });

  els.lightboxClose?.addEventListener("click", () => els.lightbox?.close());
  els.lightbox?.addEventListener("click", (e) => {
    if (e.target === els.lightbox) els.lightbox.close();
  });

  async function init() {
    await auth?.init?.();
    await loadFeed();
    auth?.onAuthStateChange?.(() => {
      renderFeed(cachedPosts);
    });
  }

  init();
})();
