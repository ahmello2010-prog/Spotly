/* ===== SPOTLY — Profile Controller (Flowing View, Sidebar Drawer, Post Composer + XP Rewards) ===== */
import { searchPlaces } from "./search-matching.js";

(() => {
  const supa = window.SpotlySupabase;
  const auth = window.SpotlyAuth;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const sanitizeUrl = supa?.sanitizeUrl || ((u) => String(u || ""));
  const byId = (id) => document.getElementById(id);

  const els = {
    loading: byId("profile-loading"),
    guestGate: byId("profile-guest-gate"),
    shell: byId("profile-shell"),
    openLoginBtn: byId("profile-open-login-btn"),
    sidebarToggle: byId("prof-sidebar-toggle"),
    sidebarBackdrop: byId("prof-sidebar-backdrop"),
    sidebar: byId("prof-sidebar"),
    sidebarClose: byId("prof-sidebar-close"),
    sidebarAvatar: byId("prof-sidebar-avatar"),
    sidebarName: byId("prof-sidebar-name"),
    sidebarUsername: byId("prof-sidebar-username"),
    logoutBtn: byId("prof-logout-btn"),
    avatarBox: byId("prof-avatar-box"),
    editAvatarBox: byId("prof-edit-avatar-box"),
    avatarInput: byId("prof-avatar-input"),
    displayName: byId("prof-display-name"),
    username: byId("prof-username"),
    editForm: byId("prof-edit-form"),
    inputName: byId("prof-input-name"),
    inputUsername: byId("prof-input-username"),
    inputBio: byId("prof-input-bio"),
    editFeedback: byId("prof-edit-feedback"),
    editSave: byId("prof-edit-save"),
    editCancel: byId("prof-edit-cancel"),
    postsHead: byId("prof-posts-head"),
    newPostBtn: byId("prof-new-post-btn"),
    postsRewardBanner: byId("prof-posts-reward-banner"),
    postsList: byId("prof-posts-list"),
    postComposer: byId("prof-post-composer"),
    postComposerTitle: byId("prof-post-composer-title"),
    postCancel: byId("prof-post-cancel"),
    postForm: byId("prof-post-form"),
    postPlaceSearch: byId("prof-post-place-search"),
    postAddCustom: byId("prof-post-add-custom"),
    postPlaceResults: byId("prof-post-place-results"),
    postSelectedPlaces: byId("prof-post-selected-places"),
    postTitle: byId("prof-post-title"),
    postContent: byId("prof-post-content"),
    postPhotosField: byId("prof-post-photos-field"),
    postPhotos: byId("prof-post-photos"),
    postPhotoPreviews: byId("prof-post-photo-previews"),
    postRewardsOptions: byId("prof-post-rewards-options"),
    postHiddenSpot: byId("prof-post-hidden-spot"),
    postHiddenNoteWrap: byId("prof-post-hidden-note-wrap"),
    postHiddenNote: byId("prof-post-hidden-note"),
    postSaveMemory: byId("prof-post-save-memory"),
    postFeedback: byId("prof-post-feedback"),
    postSubmit: byId("prof-post-submit"),
    lightbox: byId("prof-lightbox"),
    lightboxImg: byId("prof-lightbox-img"),
    lightboxClose: byId("prof-lightbox-close"),
  };

  let cachedPosts = [];
  let editingPostId = null;
  let selectedPlaces = [];
  let selectedFiles = [];
  let searchIndexPromise = null;
  let deleteConfirmModal = null;
  let handledInitialAction = false;

  /* ---------- Sidebar Drawer Controls ---------- */
  function openSidebar() {
    if (!els.sidebar) return;
    els.sidebarBackdrop.hidden = false;
    els.sidebar.hidden = false;
    requestAnimationFrame(() => {
      els.sidebar.classList.add("is-open");
    });
    els.sidebarToggle?.setAttribute("aria-expanded", "true");
  }

  function closeSidebar() {
    if (!els.sidebar) return;
    els.sidebar.classList.remove("is-open");
    els.sidebarBackdrop.hidden = true;
    els.sidebarToggle?.setAttribute("aria-expanded", "false");
    setTimeout(() => {
      if (!els.sidebar.classList.contains("is-open")) {
        els.sidebar.hidden = true;
      }
    }, 240);
  }

  function switchView(viewName) {
    const valid = ["posts", "edit", "memories", "passport", "premium"].includes(viewName) ? viewName : "posts";
    document.querySelectorAll("[data-profile-view]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-profile-view") === valid);
    });
    byId("panel-prof-posts").hidden = valid !== "posts";
    byId("panel-prof-edit").hidden = valid !== "edit";
    byId("panel-prof-memories").hidden = valid !== "memories";
    byId("panel-prof-passport").hidden = valid !== "passport";
    const premiumEl = byId("panel-prof-premium");
    if (premiumEl) premiumEl.hidden = valid !== "premium";
    closeSidebar();
  }

  function setEditFeedback(msg = "", type = "error") {
    if (!els.editFeedback) return;
    if (!msg) {
      els.editFeedback.hidden = true;
      els.editFeedback.textContent = "";
      return;
    }
    els.editFeedback.hidden = false;
    els.editFeedback.className = `auth-feedback auth-feedback--${type}`;
    els.editFeedback.textContent = msg;
  }

  function setPostFeedback(msg = "", type = "error") {
    if (!els.postFeedback) return;
    if (!msg) {
      els.postFeedback.hidden = true;
      els.postFeedback.textContent = "";
      return;
    }
    els.postFeedback.hidden = false;
    els.postFeedback.className = `auth-feedback auth-feedback--${type}`;
    els.postFeedback.textContent = msg;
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

  function renderAvatarElement(targetEl, avatarUrl, name, clsName) {
    if (!targetEl) return null;
    const id = targetEl.id;
    const initial = escapeHtml((name || "S").trim().charAt(0).toUpperCase());
    if (avatarUrl) {
      targetEl.outerHTML = `<img id="${id}" class="${clsName}" src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(name)}" />`;
    } else {
      targetEl.outerHTML = `<div id="${id}" class="${clsName}">${initial}</div>`;
    }
    return byId(id);
  }

  function renderProfileHeader(st) {
    const name = st.displayName || "مستكشف Spotly";
    const uname = st.username ? `@${st.username}` : "@spotly";
    const avatarUrl = sanitizeUrl(st.avatarUrl || "");

    els.displayName.textContent = name;
    els.username.textContent = uname;
    els.sidebarName.textContent = name;
    els.sidebarUsername.textContent = uname;

    els.inputName.value = name;
    els.inputUsername.value = st.username || "";
    els.inputBio.value = st.profile?.bio || "";

    els.avatarBox = renderAvatarElement(els.avatarBox, avatarUrl, name, "prof-avatar");
    els.editAvatarBox = renderAvatarElement(els.editAvatarBox, avatarUrl, name, "prof-avatar");
    els.sidebarAvatar = renderAvatarElement(els.sidebarAvatar, avatarUrl, name, "prof-sidebar__mini-avatar");
  }

  /* ---------- Post Composer Helpers ---------- */
  async function loadSearchIndex() {
    if (!searchIndexPromise) {
      searchIndexPromise = fetch("data/search-index.json")
        .then((res) => (res.ok ? res.json() : []))
        .catch(() => []);
    }
    return searchIndexPromise;
  }

  function renderSelectedPlaces() {
    if (!els.postSelectedPlaces) return;
    els.postSelectedPlaces.innerHTML = selectedPlaces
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
      setPostFeedback("الحد الأقصى 6 أماكن مرتبطة بالمنشور الواحد.");
      return;
    }
    const id = place.id ? String(place.id) : `custom:${cleanName}`;
    if (selectedPlaces.some((p) => (p.id || `custom:${p.name}`) === id || p.name === cleanName)) return;
    selectedPlaces.push({
      id: place.id || null,
      name: cleanName,
      category: place.category || "",
      area: place.district || place.city || place.area || "",
      governorateName: place.governorateName || "",
    });
    renderSelectedPlaces();
  }

  function renderPhotoPreviews() {
    if (!els.postPhotoPreviews) return;
    els.postPhotoPreviews.innerHTML = selectedFiles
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

  function resetPostComposer() {
    editingPostId = null;
    selectedPlaces = [];
    selectedFiles = [];
    els.postForm?.reset();
    if (els.postComposerTitle) els.postComposerTitle.textContent = "شارك خروجتك واكسب نقاط";
    if (els.postSubmit) els.postSubmit.textContent = "نشر الخروجة وحساب النقاط";
    if (els.postPhotosField) els.postPhotosField.hidden = false;
    if (els.postRewardsOptions) els.postRewardsOptions.hidden = false;
    if (els.postHiddenNoteWrap) els.postHiddenNoteWrap.hidden = true;
    if (els.postPlaceResults) els.postPlaceResults.hidden = true;
    renderSelectedPlaces();
    renderPhotoPreviews();
    setPostFeedback("");
  }

  function openComposerForCreate(prefillPlace = null) {
    switchView("posts");
    resetPostComposer();
    if (prefillPlace?.name) {
      addPlaceItem(prefillPlace);
    }
    els.postComposer.hidden = false;
    els.postComposer.scrollIntoView({ behavior: "smooth", block: "nearest" });
    els.postTitle?.focus();
  }

  function openComposerForEdit(post) {
    switchView("posts");
    resetPostComposer();
    editingPostId = post.id;
    els.postComposerTitle.textContent = "تعديل المنشور";
    els.postSubmit.textContent = "حفظ التعديلات";
    els.postTitle.value = post.title || "";
    els.postContent.value = post.content || "";
    selectedPlaces = Array.isArray(post.places) ? post.places.map((p) => ({ ...p })) : [];
    els.postPhotosField.hidden = true;
    els.postRewardsOptions.hidden = true;
    renderSelectedPlaces();
    els.postComposer.hidden = false;
    els.postComposer.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function uploadPostPhotos(userId, postId, files, alsoSavePrivate) {
    const client = supa.getClient();
    const allowed = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
    const publicRecords = [];
    const privatePaths = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const ext = allowed[file.type];
      if (!ext || file.size > 5 * 1024 * 1024) {
        throw new Error("الصور المسموح بها JPG أو PNG أو WebP وبحد أقصى 5 ميجابايت لكل صورة.");
      }
      const uniqueSuffix = `${Date.now()}-${i + 1}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const pubPath = `${userId}/${postId}/${uniqueSuffix}`;
      const { error: uploadErr } = await client.storage.from("community-images").upload(pubPath, file, {
        contentType: file.type,
        cacheControl: "3600",
        upsert: false,
      });
      if (uploadErr) {
        throw new Error(`تعذر رفع الصورة ${i + 1}: ${uploadErr.message}`);
      }
      const { data: pub } = client.storage.from("community-images").getPublicUrl(pubPath);
      if (pub?.publicUrl) {
        publicRecords.push({
          post_id: postId,
          user_id: userId,
          image_url: pub.publicUrl,
          storage_path: pubPath,
          sort_order: i,
        });
      }

      if (alsoSavePrivate) {
        const memPath = `${userId}/${uniqueSuffix}`;
        const { error: memErr } = await client.storage.from("memories-images").upload(memPath, file, {
          contentType: file.type,
          cacheControl: "3600",
          upsert: false,
        });
        if (!memErr) {
          privatePaths.push(memPath);
        }
      }
    }

    if (publicRecords.length) {
      const { error: insertErr } = await client.from("post_images").insert(publicRecords);
      if (insertErr) throw insertErr;
    }

    return privatePaths;
  }

  /* ---------- Delete Post Modal ---------- */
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
        <button type="button" class="spotly-confirm-danger" id="prof-del-confirm">نعم، احذف المنشور</button>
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
    const confirmBtn = dialog.querySelector("#prof-del-confirm");
    const cloned = confirmBtn.cloneNode(true);
    confirmBtn.replaceWith(cloned);
    cloned.addEventListener("click", async () => {
      cloned.disabled = true;
      try {
        const client = supa.getClient();
        const { error } = await client.from("posts").delete().eq("id", postId);
        if (error) throw error;
        dialog.close();
        const uid = auth?.getState()?.user?.id;
        if (uid) await loadUserPosts(uid);
      } finally {
        cloned.disabled = false;
      }
    });
    dialog.showModal();
  }

  /* ---------- Load & Render User Posts (Flowing Design) ---------- */
  async function loadUserPosts(userId) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client || !els.postsList) return;

    const { data, error } = await client
      .from("posts")
      .select("id, title, content, places, is_hidden_spot, created_at, post_images(image_url, sort_order), post_comments(id, status)")
      .eq("user_id", userId)
      .eq("is_deleted", false)
      .order("created_at", { ascending: false });

    if (error) {
      els.postsHead.hidden = true;
      els.postsList.innerHTML = `<div class="state-box state-box--error"><p>${escapeHtml(error.message)}</p></div>`;
      return;
    }

    cachedPosts = Array.isArray(data) ? data : [];
    if (!cachedPosts.length) {
      els.postsHead.hidden = true;
      els.postsList.innerHTML = `
        <div class="prof-first-empty">
          <button type="button" class="prof-first-btn" id="prof-first-post-btn">
            أضف منشورك الأول بخروجة عشان تكسب نقط
          </button>
        </div>
      `;
      byId("prof-first-post-btn")?.addEventListener("click", () => openComposerForCreate());
      return;
    }

    els.postsHead.hidden = false;
    els.postsList.innerHTML = cachedPosts
      .map((p) => {
        const images = (p.post_images || [])
          .slice()
          .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
          .map((img) => sanitizeUrl(img.image_url))
          .filter(Boolean);

        const places = Array.isArray(p.places) ? p.places : [];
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
              ${images.map((url) => `<img src="${escapeHtml(url)}" alt="${escapeHtml(p.title)}" loading="lazy" data-zoom-src="${escapeHtml(url)}" />`).join("")}
            </div>`
          : "";

        const publishedComments = Array.isArray(p.post_comments)
          ? p.post_comments.filter((c) => c.status === "published").length
          : 0;

        return `
          <article class="prof-flow-post" data-post-id="${escapeHtml(p.id)}">
            <div class="prof-flow-post__meta">
              <span>${escapeHtml(formatDateAr(p.created_at))}</span>
              ${
                p.is_hidden_spot
                  ? `<span class="comment-status-badge" style="background:#fff6d6;color:#74500a;">🗝️ اكتشاف مكان خفي (+100 XP)</span>`
                  : ""
              }
            </div>
            <h3 class="prof-flow-post__title">
              <a href="post.html?id=${encodeURIComponent(p.id)}">${escapeHtml(p.title)}</a>
            </h3>
            <p class="prof-flow-post__body">${escapeHtml(p.content)}</p>
            ${placesHtml}
            ${galleryHtml}
            <div class="comm-card__actions" style="padding-top:6px;">
              <a class="comm-btn comm-btn--cyan" href="post.html?id=${encodeURIComponent(p.id)}">💬 التعليقات (${publishedComments})</a>
              <button type="button" class="comm-btn comm-btn--ghost" data-edit-post="${escapeHtml(p.id)}">تعديل</button>
              <button type="button" class="comm-btn comm-btn--danger" data-delete-post="${escapeHtml(p.id)}">حذف</button>
            </div>
          </article>
        `;
      })
      .join("");
  }

  async function syncProfileState(st) {
    els.loading.hidden = true;
    if (!st.isAuthenticated || !st.user) {
      els.shell.hidden = true;
      els.sidebarToggle.hidden = true;
      els.guestGate.hidden = false;
      closeSidebar();
      return;
    }

    els.guestGate.hidden = true;
    els.shell.hidden = false;
    els.sidebarToggle.hidden = false;
    renderProfileHeader(st);

    await Promise.all([
      loadUserPosts(st.user.id),
      window.SpotlyPassport?.load?.(st.user.id),
    ]);
    document.dispatchEvent(new CustomEvent("spotly:profile-ready"));

    if (!handledInitialAction) {
      handledInitialAction = true;
      const params = new URLSearchParams(window.location.search);
      const action = params.get("action");
      const editPostId = params.get("editPost");
      if (action === "new-post") {
        openComposerForCreate({
          id: params.get("placeId") || null,
          name: params.get("placeName") || "",
          category: params.get("placeCategory") || "",
          area: params.get("placeAddress") || "",
          governorateName: params.get("govName") || "",
        });
      } else if (editPostId) {
        const post = cachedPosts.find((p) => p.id === editPostId);
        if (post) openComposerForEdit(post);
      }
    }
  }

  /* ---------- Event Bindings ---------- */
  els.sidebarToggle?.addEventListener("click", () => {
    if (els.sidebar.classList.contains("is-open")) {
      closeSidebar();
    } else {
      openSidebar();
    }
  });
  els.sidebarClose?.addEventListener("click", closeSidebar);
  els.sidebarBackdrop?.addEventListener("click", closeSidebar);

  document.querySelectorAll("[data-profile-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchView(btn.getAttribute("data-profile-view"));
    });
  });

  els.openLoginBtn?.addEventListener("click", () => {
    auth.openAuthModal({
      title: "تسجيل الدخول إلى Spotly",
      message: "سجّل دخولك أو أنشئ حسابًا للوصول إلى ملفك الشخصي وذكرياتك وأوسمتك.",
    });
  });

  els.logoutBtn?.addEventListener("click", () => {
    closeSidebar();
    auth.requestSignOut();
  });

  els.editCancel?.addEventListener("click", () => {
    setEditFeedback("");
    switchView("posts");
  });

  els.editForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    setEditFeedback("");
    els.editSave.disabled = true;
    try {
      await auth.updateProfile({
        displayName: els.inputName.value,
        username: els.inputUsername.value,
        bio: els.inputBio.value,
      });
      setEditFeedback("تم حفظ تعديلات ملفك الشخصي بنجاح.", "success");
    } catch (err) {
      setEditFeedback(err?.message || "تعذر حفظ التعديلات.");
    } finally {
      els.editSave.disabled = false;
    }
  });

  els.avatarInput?.addEventListener("change", async () => {
    const file = els.avatarInput.files?.[0];
    const st = auth?.getState();
    const client = supa?.getClient ? supa.getClient() : null;
    if (!file || !st?.user || !client) return;

    const allowed = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
    const ext = allowed[file.type];
    if (!ext || file.size > 3 * 1024 * 1024) {
      setEditFeedback("الصورة يجب أن تكون JPG أو PNG أو WebP وبحد أقصى 3 ميجابايت.");
      return;
    }

    const path = `${st.user.id}/avatar-${Date.now()}.${ext}`;
    const { error: uploadErr } = await client.storage.from("avatars").upload(path, file, {
      contentType: file.type,
      cacheControl: "3600",
      upsert: true,
    });
    if (uploadErr) {
      setEditFeedback(`تعذر رفع الصورة: ${uploadErr.message}`);
      return;
    }
    const { data: pub } = client.storage.from("avatars").getPublicUrl(path);
    if (pub?.publicUrl) {
      await auth.updateProfile({ avatarUrl: pub.publicUrl });
      setEditFeedback("تم تحديث صورتك الشخصية بنجاح.", "success");
    }
  });

  /* Post Composer Events */
  els.newPostBtn?.addEventListener("click", () => openComposerForCreate());
  els.postCancel?.addEventListener("click", () => {
    resetPostComposer();
    els.postComposer.hidden = true;
  });

  els.postHiddenSpot?.addEventListener("change", () => {
    if (els.postHiddenNoteWrap) {
      els.postHiddenNoteWrap.hidden = !els.postHiddenSpot.checked;
    }
  });

  let placeTimer = null;
  els.postPlaceSearch?.addEventListener("input", () => {
    clearTimeout(placeTimer);
    const query = els.postPlaceSearch.value.trim();
    if (query.length < 2) {
      els.postPlaceResults.hidden = true;
      return;
    }
    placeTimer = setTimeout(async () => {
      const index = await loadSearchIndex();
      const matches = searchPlaces(index, query, 8);
      if (!matches.length) {
        els.postPlaceResults.innerHTML = `<li style="padding:8px 10px;color:#5b678c;font-size:0.86rem;">لم يُعثر على اسم مطابق — اضغط «اعتماد الاسم».</li>`;
        els.postPlaceResults.hidden = false;
        return;
      }
      els.postPlaceResults.innerHTML = matches
        .map(
          (pl) => `
            <li>
              <button type="button" data-pick-place='${escapeHtml(JSON.stringify({ id: pl.id, name: pl.name, category: pl.category, district: pl.district || pl.city || "", governorateName: pl.governorateName || "" }))}'>
                <strong>${escapeHtml(pl.name)}</strong>
                <span style="font-size:0.78rem;color:#5b678c;">${escapeHtml(pl.address || pl.governorateName || "")}</span>
              </button>
            </li>
          `,
        )
        .join("");
      els.postPlaceResults.hidden = false;
    }, 180);
  });

  els.postPlaceResults?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-pick-place]");
    if (!btn) return;
    try {
      addPlaceItem(JSON.parse(btn.getAttribute("data-pick-place")));
      els.postPlaceSearch.value = "";
      els.postPlaceResults.hidden = true;
    } catch {
      // Ignore parse error
    }
  });

  els.postAddCustom?.addEventListener("click", () => {
    const val = els.postPlaceSearch.value.trim();
    if (!val) return;
    addPlaceItem({ id: null, name: val });
    els.postPlaceSearch.value = "";
    els.postPlaceResults.hidden = true;
  });

  els.postSelectedPlaces?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-place]");
    if (!btn) return;
    selectedPlaces.splice(Number(btn.getAttribute("data-remove-place")), 1);
    renderSelectedPlaces();
  });

  els.postPhotos?.addEventListener("change", () => {
    const incoming = Array.from(els.postPhotos.files || []);
    selectedFiles = [...selectedFiles, ...incoming].slice(0, 6);
    renderPhotoPreviews();
  });

  els.postPhotoPreviews?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-photo]");
    if (!btn) return;
    selectedFiles.splice(Number(btn.getAttribute("data-remove-photo")), 1);
    renderPhotoPreviews();
  });

  els.postForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    setPostFeedback("");
    if (els.postsRewardBanner) els.postsRewardBanner.hidden = true;

    const st = auth?.getState();
    const user = st?.user;
    const client = supa?.getClient ? supa.getClient() : null;
    if (!user || !client) return;

    if (!selectedPlaces.length && els.postPlaceSearch?.value.trim()) {
      addPlaceItem({ id: null, name: els.postPlaceSearch.value.trim() });
      els.postPlaceSearch.value = "";
    }

    const title = els.postTitle.value.trim();
    let content = els.postContent.value.trim();
    if (title.length < 2) {
      setPostFeedback("اكتب عنوانًا واضحًا للخروجة (حرفين على الأقل).");
      return;
    }
    if (content.length < 2) {
      setPostFeedback("احكي تجربتك في نص المنشور قبل النشر.");
      return;
    }

    const isHiddenSpot = Boolean(els.postHiddenSpot?.checked);
    const hiddenNote = els.postHiddenNote?.value.trim() || "";
    const alsoSaveMemory = Boolean(els.postSaveMemory?.checked);

    if (!editingPostId && isHiddenSpot) {
      const tagLine = hiddenNote
        ? `\n\n🗝️ إعلان صورة/مكان خفي (+100 نقطة XP): ${hiddenNote}`
        : "\n\n🗝️ أعلنت أن هذه الصورة والمكان اكتشاف خفي (+100 نقطة XP)";
      if (!content.includes("🗝️")) {
        content += tagLine;
      }
    }

    els.postSubmit.disabled = true;
    els.postSubmit.textContent = editingPostId ? "جاري حفظ التعديل…" : "جاري النشر…";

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

        let privateMemPaths = [];
        if (selectedFiles.length && created?.id) {
          privateMemPaths = await uploadPostPhotos(user.id, created.id, selectedFiles, alsoSaveMemory);
        }

        // Award visit XP (+50 normal or +100 hidden spot) via server-side RPC
        let rewardMsg = "تم نشر خروجتك بنجاح!";
        if (selectedPlaces.length && created?.id) {
          let totalXp = 0;
          const allBadges = [];
          for (const pl of selectedPlaces) {
            const { data: rewardRes, error: rewardErr } = await client.rpc("claim_post_visit_reward", {
              p_post_id: created.id,
              p_place_id: pl.id ? String(pl.id) : `custom:${pl.name}`,
              p_place_name: pl.name,
              p_place_category: pl.category || null,
              p_area_name: pl.area || null,
              p_governorate_name: pl.governorateName || null,
              p_is_hidden_spot: isHiddenSpot,
            });
            if (!rewardErr && rewardRes?.ok) {
              totalXp += Number(rewardRes.xp_awarded || 0);
              if (Array.isArray(rewardRes.new_badges)) {
                allBadges.push(...rewardRes.new_badges);
              }
            }
          }
          if (totalXp > 0) {
            const badgesNote = allBadges.length ? ` · أوسمة جديدة: ${[...new Set(allBadges)].join("، ")}` : "";
            rewardMsg = `تم نشر خروجتك وتسجيل الزيارة (+${totalXp} XP)!${badgesNote}`;
          }
        }

        if (alsoSaveMemory) {
          const primaryPlace = selectedPlaces[0] || { id: `custom:${title}`, name: title };
          await client.from("memories").insert({
            user_id: user.id,
            place_id: primaryPlace.id ? String(primaryPlace.id) : `custom:${primaryPlace.name}`,
            place_name: primaryPlace.name,
            place_category: primaryPlace.category || null,
            place_address: primaryPlace.area || null,
            title,
            description: content,
            images: privateMemPaths,
            visited_on: new Date().toISOString().slice(0, 10),
          });
          await window.SpotlyMemories?.load?.();
        }

        if (els.postsRewardBanner) {
          els.postsRewardBanner.textContent = rewardMsg;
          els.postsRewardBanner.hidden = false;
        }
      }

      resetPostComposer();
      els.postComposer.hidden = true;
      await Promise.all([
        loadUserPosts(user.id),
        window.SpotlyPassport?.load?.(user.id),
      ]);
    } catch (err) {
      setPostFeedback(err?.message || "تعذر حفظ المنشور. حاول مرة أخرى.");
    } finally {
      els.postSubmit.disabled = false;
      els.postSubmit.textContent = editingPostId ? "حفظ التعديلات" : "نشر الخروجة وحساب النقاط";
    }
  });

  els.postsList?.addEventListener("click", (e) => {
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
      confirmDeletePost(delBtn.getAttribute("data-delete-post"));
    }
  });

  els.lightboxClose?.addEventListener("click", () => els.lightbox?.close());
  els.lightbox?.addEventListener("click", (e) => {
    if (e.target === els.lightbox) els.lightbox.close();
  });

  async function init() {
    const params = new URLSearchParams(window.location.search);
    const initialTab =
      params.get("action") === "add-memory"
        ? "memories"
        : window.location.hash === "#premium"
          ? "premium"
          : params.get("tab") || "posts";
    switchView(["posts", "edit", "memories", "passport", "premium"].includes(initialTab) ? initialTab : "posts");

    const st = await auth.init();
    await syncProfileState(st);
    auth.onAuthStateChange((nextState) => {
      syncProfileState(nextState);
    });
  }

  init();
})();
