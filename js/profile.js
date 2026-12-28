/* ===== SPOTLY — Profile Controller (Flowing View, Sidebar Drawer, Fast Post Composer + XP Rewards) ===== */
import { searchPlaces } from "./search-matching.js";

(() => {
  const supa = window.SpotlySupabase;
  const auth = window.SpotlyAuth;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const sanitizeUrl = supa?.sanitizeUrl || ((u) => String(u || ""));
  const byId = (id) => document.getElementById(id);

  const PIN_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z"/><circle cx="12" cy="10" r="3"/></svg>`;
  const KEY_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></svg>`;
  const MSG_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z"/></svg>`;
  const HEART_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.8 8.6c0 4.2-5.1 8-8.8 11-3.7-3-8.8-6.8-8.8-11a4.6 4.6 0 0 1 8.8-1.9 4.6 4.6 0 0 1 8.8 1.9Z"/></svg>`;
  const LOCK_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`;
  const EXPAND_DASHED_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3"/></svg>`;
  const MINUS_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/></svg>`;
  const VIDEO_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="6" width="13.5" height="12" rx="2.5"/><path d="m16 10 5.5-3.2v10.4L16 14z"/></svg>`;

  const CATEGORY_LABELS = {
    cafe: "كافيه ومشروبات",
    restaurant: "مطعم وأكل",
    park: "حديقة أو مكان مفتوح",
    entertainment: "ترفيه وفسح",
    cinema: "سينما",
    mall: "مول وتسوق",
    attraction: "معلم سياحي / خروجة",
    club: "نادي",
    hotel: "فندق",
  };

  const ALLOWED_MEDIA = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
  };
  const MAX_MEDIA_BYTES = 25 * 1024 * 1024; // 25 MB for photos/videos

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
    postChallengeBanner: byId("prof-post-challenge-banner"),
    postChallengeTitle: byId("prof-post-challenge-title"),
    postForm: byId("prof-post-form"),
    postPlaceSearch: byId("prof-post-place-search"),
    postAddCustom: byId("prof-post-add-custom"),
    postPlaceResults: byId("prof-post-place-results"),
    postSelectedPlaces: byId("prof-post-selected-places"),
    postContent: byId("prof-post-content"),
    postPhotosField: byId("prof-post-photos-field"),
    postPhotos: byId("prof-post-photos"),
    mediaDropTrigger: byId("prof-media-drop-trigger"),
    postPhotoPreviews: byId("prof-post-photo-previews"),
    postFeedback: byId("prof-post-feedback"),
    postSubmit: byId("prof-post-submit"),
    postSaveMemoryBtn: byId("prof-post-save-memory-btn"),
    lightbox: byId("prof-lightbox"),
    lightboxImg: byId("prof-lightbox-img"),
    lightboxClose: byId("prof-lightbox-close"),
  };

  let cachedPosts = [];
  let currentPostsUserId = null;
  const expandedPostIds = new Set();
  let editingPostId = null;
  let editingOriginalTitle = "";
  let selectedPlaces = [];
  let selectedFiles = [];
  let activeChallenge = null; // { challengeId, batchId, placeName }
  let searchIndexPromise = null;
  let deleteConfirmModal = null;
  let handledInitialAction = false;

  function isVideoUrl(url) {
    return /\.(mp4|webm|mov|m4v)(\?|$)/i.test(String(url || ""));
  }

  function isVideoFile(file) {
    return Boolean(file && String(file.type || "").startsWith("video/"));
  }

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

  const profileViews = ["posts", "edit", "memories", "passport", "premium"];

  function viewFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (profileViews.includes(tab)) return tab;
    if (window.location.hash === "#premium") return "premium";
    if (params.get("action") === "add-memory" || params.get("recap") === "monthly") return "memories";
    return "posts";
  }

  function switchView(viewName, updateUrl = true) {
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
    if (updateUrl) {
      const url = new URL(window.location.href);
      if (valid === "posts") url.searchParams.delete("tab");
      else url.searchParams.set("tab", valid);
      if (url.hash === "#premium") url.hash = "";
      if (["add-memory", "new-post"].includes(url.searchParams.get("action"))) url.searchParams.delete("action");
      url.searchParams.delete("recap");
      url.searchParams.delete("editPost");
      if (url.href !== window.location.href) window.history.pushState(null, "", url);
    }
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
            <span style="display:inline-flex;align-items:center;gap:5px;">${PIN_SVG}<span>${escapeHtml(p.name)}</span></span>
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

  function renderMediaPreviews() {
    if (!els.postPhotoPreviews) return;
    els.postPhotoPreviews.innerHTML = selectedFiles
      .map((file, idx) => {
        const url = URL.createObjectURL(file);
        const mediaEl = isVideoFile(file)
          ? `<video src="${url}" muted playsinline preload="metadata"></video>`
          : `<img src="${url}" alt="معاينة ${idx + 1}" />`;
        return `
          <div class="comm-photo-thumb">
            ${mediaEl}
            <button type="button" data-remove-photo="${idx}" aria-label="حذف الملف">×</button>
          </div>
        `;
      })
      .join("");
  }

  function derivePostTitle(content) {
    const firstLine = String(content || "")
      .split(/\r?\n/)
      .map((line) => line.replace(/^[-•\s]+/, "").replace(/^المكان:\s*/, "").trim())
      .find((line) => line.length >= 2);
    if (selectedPlaces[0]?.name) {
      return String(selectedPlaces[0].name).slice(0, 110);
    }
    if (firstLine) {
      return firstLine.slice(0, 80);
    }
    return "خروجة جديدة في Spotly";
  }

  function resetPostComposer() {
    editingPostId = null;
    editingOriginalTitle = "";
    activeChallenge = null;
    selectedPlaces = [];
    selectedFiles = [];
    els.postForm?.reset();
    if (els.postComposerTitle) els.postComposerTitle.textContent = "شارك خروجتك";
    if (els.postSubmit) els.postSubmit.textContent = "نشر الخروجة (+50 XP)";
    if (els.postPhotosField) els.postPhotosField.hidden = false;
    if (els.postSaveMemoryBtn) els.postSaveMemoryBtn.hidden = false;
    if (els.postChallengeBanner) els.postChallengeBanner.hidden = true;
    if (els.postPlaceResults) els.postPlaceResults.hidden = true;
    renderSelectedPlaces();
    renderMediaPreviews();
    setPostFeedback("");
  }

  function openComposerForCreate(prefillPlace = null, options = {}) {
    switchView("posts");
    resetPostComposer();

    if (options.challenge?.challengeId) {
      activeChallenge = { ...options.challenge };
      if (els.postChallengeBanner) els.postChallengeBanner.hidden = false;
      if (els.postChallengeTitle) {
        els.postChallengeTitle.textContent = `تحدي المكان الغامض: ${activeChallenge.placeName || ""} (+100 نقطة XP)`;
      }
      if (els.postComposerTitle) els.postComposerTitle.textContent = "نشر صور تحدي المكان الغامض";
      if (els.postSubmit) els.postSubmit.textContent = "نشر وإتمام التحدي (+100 XP)";
    }

    if (Array.isArray(options.placesList)) {
      options.placesList.forEach((pl) => addPlaceItem(pl));
    } else if (prefillPlace?.name) {
      addPlaceItem(prefillPlace);
    }

    if (options.prefillText) {
      els.postContent.value = options.prefillText;
    } else if (prefillPlace?.name) {
      const lines = [`المكان: ${prefillPlace.name}`];
      if (prefillPlace.fullAddress || prefillPlace.area) {
        lines.push(`العنوان: ${prefillPlace.fullAddress || prefillPlace.area}`);
      }
      const catLabel = CATEGORY_LABELS[prefillPlace.category] || prefillPlace.category;
      if (catLabel) lines.push(`النوع: ${catLabel}`);
      if (prefillPlace.hours) lines.push(`المواعيد: ${prefillPlace.hours}`);
      els.postContent.value = `${lines.join("\n")}\n\n`;
    }

    els.postComposer.hidden = false;
    els.postComposer.scrollIntoView({ behavior: "smooth", block: "nearest" });
    els.postContent?.focus();
  }

  function openComposerForEdit(post) {
    switchView("posts");
    resetPostComposer();
    editingPostId = post.id;
    editingOriginalTitle = post.title || "";
    els.postComposerTitle.textContent = "تعديل المنشور";
    els.postSubmit.textContent = "حفظ التعديلات";
    els.postContent.value = post.content || "";
    selectedPlaces = Array.isArray(post.places) ? post.places.map((p) => ({ ...p })) : [];
    els.postPhotosField.hidden = true;
    if (els.postSaveMemoryBtn) els.postSaveMemoryBtn.hidden = true;
    renderSelectedPlaces();
    els.postComposer.hidden = false;
    els.postComposer.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function validateSelectedFiles(files) {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const ext = ALLOWED_MEDIA[file.type];
      if (!ext || file.size > MAX_MEDIA_BYTES) {
        throw new Error("الملفات المسموح بها: صور (JPG / PNG / WebP) أو فيديو (MP4 / WebM / MOV) بحد أقصى 25 ميجابايت.");
      }
    }
  }

  async function uploadPostMedia(userId, postId, files) {
    validateSelectedFiles(files);
    const client = supa.getClient();
    const publicRecords = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const ext = ALLOWED_MEDIA[file.type];
      const uniqueSuffix = `${Date.now()}-${i + 1}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const pubPath = `${userId}/${postId}/${uniqueSuffix}`;
      const { error: uploadErr } = await client.storage.from("community-images").upload(pubPath, file, {
        contentType: file.type,
        cacheControl: "3600",
        upsert: false,
      });
      if (uploadErr) {
        throw new Error(`تعذر رفع الملف ${i + 1}: ${uploadErr.message}`);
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
    }

    if (publicRecords.length) {
      const { error: insertErr } = await client.from("post_images").insert(publicRecords);
      if (insertErr) throw insertErr;
    }

    return publicRecords;
  }

  async function uploadPrivateMemoryMedia(userId, files) {
    validateSelectedFiles(files);
    const client = supa.getClient();
    const privatePaths = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const ext = ALLOWED_MEDIA[file.type];
      const uniqueSuffix = `${Date.now()}-${i + 1}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const memPath = `${userId}/${uniqueSuffix}`;
      const { error: memErr } = await client.storage.from("memories-images").upload(memPath, file, {
        contentType: file.type,
        cacheControl: "3600",
        upsert: false,
      });
      if (memErr) {
        throw new Error(`تعذر حفظ الملف الخاص ${i + 1}: ${memErr.message}`);
      }
      privatePaths.push(memPath);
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

  /* ---------- Load & Render User Posts (Compact Squares + Expandable Detail) ---------- */
  function renderUserPosts(userId = currentPostsUserId) {
    if (!els.postsList) return;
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
        const mediaItems = (p.post_images || [])
          .slice()
          .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
          .map((img) => sanitizeUrl(img.image_url))
          .filter(Boolean);

        const places = Array.isArray(p.places) ? p.places : [];
        const isExpanded = expandedPostIds.has(p.id);

        if (!isExpanded) {
          const firstMedia = mediaItems[0] || "";
          const hasMedia = Boolean(firstMedia);
          const isVideo = hasMedia && isVideoUrl(firstMedia);
          const mediaHtml = hasMedia
            ? isVideo
              ? `<video class="prof-post-tile__media" src="${escapeHtml(firstMedia)}" muted playsinline preload="metadata"></video>`
              : `<img class="prof-post-tile__media" src="${escapeHtml(firstMedia)}" alt="${escapeHtml(p.title)}" loading="lazy" />`
            : "";

          const topBadges = [
            isVideo ? `<span class="prof-post-tile__badge" aria-hidden="true">${VIDEO_SVG}</span>` : "",
            mediaItems.length > 1 ? `<span class="prof-post-tile__badge" dir="ltr">+${mediaItems.length - 1}</span>` : "",
          ]
            .filter(Boolean)
            .join("");

          const shortTitle = String(p.title || p.content || "خروجة في Spotly").trim();
          const placeHint = !hasMedia && places[0]?.name ? `<span class="prof-post-tile__place">${PIN_SVG}<span>${escapeHtml(places[0].name)}</span></span>` : "";

          return `
            <button
              type="button"
              class="prof-post-tile ${hasMedia ? "prof-post-tile--media" : "prof-post-tile--text"}"
              data-expand-post="${escapeHtml(p.id)}"
              aria-label="تكبير وعرض تفاصيل المنشور: ${escapeHtml(shortTitle)}">
              ${mediaHtml}
              ${topBadges ? `<span class="prof-post-tile__badges">${topBadges}</span>` : ""}
              ${placeHint}
              <span class="prof-post-tile__expand" aria-hidden="true">${EXPAND_DASHED_SVG}</span>
              <span class="prof-post-tile__caption">${escapeHtml(shortTitle)}</span>
            </button>
          `;
        }

        const placesHtml = places.length
          ? `<div class="comm-place-tags">
              ${places
                .map((pl) => {
                  if (pl.id && !String(pl.id).startsWith("custom:")) {
                    return `<a class="comm-place-tag" href="pages/place.html?id=${encodeURIComponent(pl.id)}">${PIN_SVG}<span>${escapeHtml(pl.name)}</span></a>`;
                  }
                  return `<span class="comm-place-tag">${PIN_SVG}<span>${escapeHtml(pl.name)}</span></span>`;
                })
                .join("")}
            </div>`
          : "";

        const galleryHtml = mediaItems.length
          ? `<div class="comm-gallery">
              ${mediaItems
                .map((url) =>
                  isVideoUrl(url)
                    ? `<video src="${escapeHtml(url)}" controls playsinline preload="metadata"></video>`
                    : `<img src="${escapeHtml(url)}" alt="${escapeHtml(p.title)}" loading="lazy" data-zoom-src="${escapeHtml(url)}" />`,
                )
                .join("")}
            </div>`
          : "";

        const publishedComments = Array.isArray(p.post_comments)
          ? p.post_comments.filter((c) => c.status === "published").length
          : 0;
        const likesList = Array.isArray(p.post_likes) ? p.post_likes : [];
        const likesCount = likesList.length;
        const likedByMe = Boolean(userId && likesList.some((l) => l.user_id === userId));

        return `
          <article class="prof-flow-post is-expanded" data-post-id="${escapeHtml(p.id)}">
            <div class="prof-flow-post__top">
              <div class="prof-flow-post__meta">
                <span>${escapeHtml(formatDateAr(p.created_at))}</span>
                ${
                  p.is_hidden_spot
                    ? `<span class="comment-status-badge" style="background:#fff6d6;color:#74500a;">${KEY_SVG}<span>تحدي المكان الغامض (+100 XP)</span></span>`
                    : ""
                }
              </div>
              <button
                type="button"
                class="prof-flow-post__collapse"
                data-collapse-post="${escapeHtml(p.id)}"
                aria-label="إعادة المنشور لحجمه الطبيعي"
                title="إعادة المنشور لحجمه الطبيعي">
                ${MINUS_SVG}
              </button>
            </div>
            <h3 class="prof-flow-post__title">
              <a href="post.html?id=${encodeURIComponent(p.id)}">${escapeHtml(p.title)}</a>
            </h3>
            <p class="prof-flow-post__body">${escapeHtml(p.content)}</p>
            ${placesHtml}
            ${galleryHtml}
            <div class="comm-card__actions" style="padding-top:6px;">
              <span class="prof-like-stat ${likedByMe ? "is-liked" : ""}" title="عدد الإعجابات" aria-label="عدد الإعجابات: ${likesCount}">${HEART_SVG}<span>${likesCount}</span></span>
              <a class="comm-btn comm-btn--cyan" href="post.html?id=${encodeURIComponent(p.id)}">${MSG_SVG}<span>التعليقات (${publishedComments})</span></a>
              <button type="button" class="comm-btn comm-btn--ghost" data-edit-post="${escapeHtml(p.id)}">تعديل</button>
              <button type="button" class="comm-btn comm-btn--danger" data-delete-post="${escapeHtml(p.id)}">حذف</button>
            </div>
          </article>
        `;
      })
      .join("");
  }

  async function loadUserPosts(userId) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client || !els.postsList) return;
    currentPostsUserId = userId;

    let { data, error } = await client
      .from("posts")
      .select("id, title, content, places, is_hidden_spot, created_at, post_images(image_url, sort_order), post_comments(id, status), post_likes(user_id)")
      .eq("user_id", userId)
      .eq("is_deleted", false)
      .order("created_at", { ascending: false });

    if (error && (error.code === "PGRST200" || /post_likes/i.test(error.message || ""))) {
      const fallback = await client
        .from("posts")
        .select("id, title, content, places, is_hidden_spot, created_at, post_images(image_url, sort_order), post_comments(id, status)")
        .eq("user_id", userId)
        .eq("is_deleted", false)
        .order("created_at", { ascending: false });
      data = fallback.data;
      error = fallback.error;
    }

    if (error) {
      els.postsHead.hidden = true;
      els.postsList.innerHTML = `<div class="state-box state-box--error"><p>${escapeHtml(error.message)}</p></div>`;
      return;
    }

    cachedPosts = Array.isArray(data) ? data : [];
    const validIds = new Set(cachedPosts.map((p) => p.id));
    expandedPostIds.forEach((id) => {
      if (!validIds.has(id)) expandedPostIds.delete(id);
    });
    renderUserPosts(userId);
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
    document.dispatchEvent(new CustomEvent("spotly:profile-ready", { detail: { posts: cachedPosts } }));

    if (!handledInitialAction) {
      handledInitialAction = true;
      const params = new URLSearchParams(window.location.search);
      const action = params.get("action");
      const editPostId = params.get("editPost");
      if (action === "new-post") {
        const challengeId = params.get("challengeId");
        const batchId = params.get("batchId");
        openComposerForCreate(
          {
            id: params.get("placeId") || null,
            name: params.get("placeName") || "",
            category: params.get("placeCategory") || "",
            area: params.get("placeArea") || params.get("placeAddress") || "",
            fullAddress: params.get("placeAddress") || "",
            hours: params.get("placeHours") || "",
            governorateName: params.get("govName") || "",
          },
          challengeId
            ? {
                challenge: {
                  challengeId,
                  batchId: batchId || null,
                  placeName: params.get("placeName") || "",
                },
              }
            : {},
        );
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
  window.addEventListener("popstate", () => switchView(viewFromUrl(), false));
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

  els.mediaDropTrigger?.addEventListener("click", () => {
    els.postPhotos?.click();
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
        els.postPlaceResults.innerHTML = `<li style="padding:8px 10px;color:#5b678c;font-size:0.86rem;">لم يُعثر على اسم مطابق — اضغط «إضافة».</li>`;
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
    renderMediaPreviews();
  });

  els.postPhotoPreviews?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-photo]");
    if (!btn) return;
    selectedFiles.splice(Number(btn.getAttribute("data-remove-photo")), 1);
    renderMediaPreviews();
  });

  /* Direct Save as Private Memory inside Fast Composer */
  els.postSaveMemoryBtn?.addEventListener("click", async () => {
    setPostFeedback("");
    const st = auth?.getState();
    const user = st?.user;
    const client = supa?.getClient ? supa.getClient() : null;
    if (!user || !client) return;

    if (!selectedPlaces.length && els.postPlaceSearch?.value.trim()) {
      addPlaceItem({ id: null, name: els.postPlaceSearch.value.trim() });
      els.postPlaceSearch.value = "";
    }

    const content = els.postContent.value.trim();
    if (content.length < 2 && !selectedFiles.length && !selectedPlaces.length) {
      setPostFeedback("اكتب كلمتين أو أضف صورة لحفظها كذكرى خاصة.");
      return;
    }

    const title = derivePostTitle(content);
    const primaryPlace = selectedPlaces[0] || { id: `custom:${title}`, name: title, category: "", area: "" };

    els.postSaveMemoryBtn.disabled = true;
    els.postSaveMemoryBtn.textContent = "جاري الحفظ كذكرى خاصة…";
    try {
      const privatePaths = selectedFiles.length ? await uploadPrivateMemoryMedia(user.id, selectedFiles) : [];
      const { error } = await client.from("memories").insert({
        user_id: user.id,
        place_id: primaryPlace.id ? String(primaryPlace.id) : `custom:${primaryPlace.name}`,
        place_name: primaryPlace.name,
        place_category: primaryPlace.category || null,
        place_address: primaryPlace.area || null,
        title,
        description: content || null,
        images: privatePaths,
        visited_on: new Date().toISOString().slice(0, 10),
      });
      if (error) throw error;

      resetPostComposer();
      els.postComposer.hidden = true;
      await window.SpotlyMemories?.load?.();
      if (els.postsRewardBanner) {
        els.postsRewardBanner.textContent = "تم حفظ الخروجة في «ذكرياتي الخاصة» بنجاح (تظهر لك وحدك).";
        els.postsRewardBanner.hidden = false;
      }
    } catch (err) {
      setPostFeedback(err?.message || "تعذر حفظ الذكرى الخاصة.");
    } finally {
      els.postSaveMemoryBtn.disabled = false;
      els.postSaveMemoryBtn.innerHTML = `${LOCK_SVG}<span>حفظ كذكرى خاصة</span>`;
    }
  });

  /* Publish Outing Post (+50 XP normal, +100 XP challenge with photo) */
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

    const content = els.postContent.value.trim();
    if (content.length < 2) {
      setPostFeedback("احكي تجربتك في نص المنشور قبل النشر.");
      return;
    }

    if (!editingPostId && activeChallenge && !selectedFiles.length) {
      setPostFeedback("لاحتساب +100 نقطة للتحدي السري، يجب رفع صورة أو فيديو واحد على الأقل للمكان داخل البوست.");
      return;
    }

    const title = editingPostId ? editingOriginalTitle || derivePostTitle(content) : derivePostTitle(content);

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

        if (selectedFiles.length && created?.id) {
          await uploadPostMedia(user.id, created.id, selectedFiles);
        }

        let rewardMsg = "تم نشر خروجتك بنجاح!";
        let totalXp = 0;
        const allBadges = [];

        if (created?.id) {
          const primary = selectedPlaces[0] || {};
          const payload9 = {
            p_post_id: created.id,
            p_place_id: primary.id ? String(primary.id) : primary.name ? `custom:${primary.name}` : null,
            p_place_name: primary.name || null,
            p_place_category: primary.category || null,
            p_area_name: primary.area || null,
            p_governorate_name: primary.governorateName || null,
            p_is_hidden_spot: Boolean(activeChallenge),
            p_challenge_id: activeChallenge?.challengeId || null,
            p_batch_id: activeChallenge?.batchId || null,
          };

          let { data: rewardRes, error: rewardErr } = await client.rpc("claim_post_visit_reward", payload9);
          if (rewardErr && /Could not find the function/i.test(rewardErr.message || "") && primary.name) {
            // Backwards-compatible fallback before SQL 06 is executed
            const fallback = await client.rpc("claim_post_visit_reward", {
              p_post_id: created.id,
              p_place_id: primary.id ? String(primary.id) : `custom:${primary.name}`,
              p_place_name: primary.name,
              p_place_category: primary.category || null,
              p_area_name: primary.area || null,
              p_governorate_name: primary.governorateName || null,
              p_is_hidden_spot: false,
            });
            rewardRes = fallback.data;
            rewardErr = fallback.error;
          }

          if (!rewardErr && rewardRes?.ok) {
            totalXp += Number(rewardRes.xp_awarded || 0);
            if (Array.isArray(rewardRes.new_badges)) allBadges.push(...rewardRes.new_badges);
          }

          // Also stamp additional selected places if user tagged >1 place
          for (let i = 1; i < selectedPlaces.length; i++) {
            const extraPl = selectedPlaces[i];
            await client.rpc("claim_post_visit_reward", {
              p_post_id: created.id,
              p_place_id: extraPl.id ? String(extraPl.id) : `custom:${extraPl.name}`,
              p_place_name: extraPl.name,
              p_place_category: extraPl.category || null,
              p_area_name: extraPl.area || null,
              p_governorate_name: extraPl.governorateName || null,
              p_is_hidden_spot: false,
            });
          }

          if (totalXp > 0 || allBadges.length) {
            const badgesNote = allBadges.length ? ` · إنجاز جديد: ${[...new Set(allBadges)].join("، ")}` : "";
            rewardMsg = `تم نشر خروجتك (+${totalXp} XP)!${badgesNote}`;
          }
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
      els.postSubmit.textContent = editingPostId
        ? "حفظ التعديلات"
        : activeChallenge
          ? "نشر وإتمام التحدي (+100 XP)"
          : "نشر الخروجة (+50 XP)";
    }
  });

  /* Monthly Recap -> Auto-convert to Ready Post */
  document.addEventListener("spotly:open-post-prefill", (e) => {
    const detail = e.detail || {};
    openComposerForCreate(null, {
      prefillText: detail.text || "",
      placesList: Array.isArray(detail.places) ? detail.places : [],
    });
  });

  els.postsList?.addEventListener("click", (e) => {
    const expandTile = e.target.closest("[data-expand-post]");
    if (expandTile) {
      const id = expandTile.getAttribute("data-expand-post");
      if (id) {
        expandedPostIds.add(id);
        renderUserPosts();
        const expandedEl = els.postsList.querySelector(`[data-post-id="${CSS.escape(id)}"]`);
        expandedEl?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      return;
    }

    const collapseBtn = e.target.closest("[data-collapse-post]");
    if (collapseBtn) {
      const id = collapseBtn.getAttribute("data-collapse-post");
      if (id) {
        expandedPostIds.delete(id);
        renderUserPosts();
      }
      return;
    }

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

  /* Spotly Premium Accordion Toggle */
  byId("premium-accordion")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".premium-acc-btn");
    if (!btn) return;
    const item = btn.closest(".premium-acc-item");
    const panel = item?.querySelector(".premium-acc-panel");
    if (!item || !panel) return;

    const willOpen = btn.getAttribute("aria-expanded") !== "true";
    // Collapse others so details fit cleanly without crowding small viewports
    byId("premium-accordion")
      ?.querySelectorAll(".premium-acc-item")
      .forEach((other) => {
        if (other !== item) {
          other.classList.remove("is-open");
          other.querySelector(".premium-acc-btn")?.setAttribute("aria-expanded", "false");
          const otherPanel = other.querySelector(".premium-acc-panel");
          if (otherPanel) otherPanel.hidden = true;
        }
      });

    item.classList.toggle("is-open", willOpen);
    btn.setAttribute("aria-expanded", willOpen ? "true" : "false");
    panel.hidden = !willOpen;
  });

  async function init() {
    switchView(viewFromUrl(), false);

    const st = await auth.init();
    await syncProfileState(st);
    auth.onAuthStateChange((nextState) => {
      syncProfileState(nextState);
    });
  }

  init();
})();
