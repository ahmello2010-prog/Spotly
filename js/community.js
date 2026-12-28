/* ===== SPOTLY — Community Feed (Read, Zoom, Delete & Route Edit to Profile) ===== */
(() => {
  const supa = window.SpotlySupabase;
  const auth = window.SpotlyAuth;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const sanitizeUrl = supa?.sanitizeUrl || ((u) => String(u || ""));

  const byId = (id) => document.getElementById(id);

  const els = {
    loading: byId("comm-loading"),
    empty: byId("comm-empty"),
    feed: byId("comm-feed"),
    lightbox: byId("comm-lightbox"),
    lightboxImg: byId("comm-lightbox-img"),
    lightboxClose: byId("comm-lightbox-close"),
  };

  let cachedPosts = [];
  let deleteConfirmModal = null;

  function formatDateAr(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    try {
      return new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
    } catch {
      return new Date(ms).toLocaleDateString("ar-EG");
    }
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
      } catch {
        dialog.close();
      } finally {
        cloned.disabled = false;
      }
    });
    dialog.showModal();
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
              ${images
                .map((url) =>
                  /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url)
                    ? `<video src="${escapeHtml(url)}" controls playsinline preload="metadata"></video>`
                    : `<img src="${escapeHtml(url)}" alt="${escapeHtml(post.title)}" loading="lazy" data-zoom-src="${escapeHtml(url)}" />`,
                )
                .join("")}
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
              ${
                post.is_hidden_spot
                  ? `<span class="comment-status-badge" style="background:#fff6d6;color:#74500a;">🗝️ اكتشاف مكان خفي</span>`
                  : ""
              }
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
                      <a class="comm-btn comm-btn--ghost" href="profile.html?editPost=${encodeURIComponent(post.id)}">تعديل</a>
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
          "id, user_id, title, content, places, is_hidden_spot, created_at, updated_at, profiles!posts_user_id_fkey(display_name, username, avatar_url), post_images(id, image_url, sort_order), post_comments(id, status)",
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

  els.feed?.addEventListener("click", (e) => {
    const zoomImg = e.target.closest("[data-zoom-src]");
    if (zoomImg && els.lightbox) {
      els.lightboxImg.src = zoomImg.getAttribute("data-zoom-src");
      els.lightbox.showModal();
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
