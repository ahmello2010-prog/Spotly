/* ===== SPOTLY — Post Details, Secure Comments, 4-Comment Quota & Reporting ===== */
(() => {
  const supa = window.SpotlySupabase;
  const auth = window.SpotlyAuth;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const sanitizeUrl = supa?.sanitizeUrl || ((u) => String(u || ""));
  const byId = (id) => document.getElementById(id);
  const PIN_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z"/><circle cx="12" cy="10" r="3"/></svg>`;
  const HEART_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 8.6c0 4.2-5.1 8-8.8 11-3.7-3-8.8-6.8-8.8-11a4.6 4.6 0 0 1 8.8-1.9 4.6 4.6 0 0 1 8.8 1.9Z"/></svg>`;

  const urlParams = new URLSearchParams(window.location.search);
  const postId = urlParams.get("id") || "";
  const targetCommentId = urlParams.get("comment") || "";

  const els = {
    loading: byId("post-loading"),
    error: byId("post-error"),
    detail: byId("post-detail"),
    commentsSection: byId("comments-section"),
    commentsCount: byId("comments-count"),
    quotaNote: byId("comment-quota-note"),
    commentForm: byId("comment-form"),
    commentBody: byId("comment-body"),
    commentFeedback: byId("comment-feedback"),
    commentSubmit: byId("comment-submit-btn"),
    commentsList: byId("comments-list"),
    reportDialog: byId("comment-report-dialog"),
    reportClose: byId("cr-close"),
    reportForm: byId("cr-form"),
    reportReason: byId("cr-reason"),
    reportDetails: byId("cr-details"),
    reportFeedback: byId("cr-feedback"),
    reportSubmit: byId("cr-submit"),
    lightbox: byId("comm-lightbox"),
    lightboxImg: byId("comm-lightbox-img"),
    lightboxClose: byId("comm-lightbox-close"),
  };

  let currentPost = null;
  let currentPostLevel = null;
  let currentComments = [];
  const commentLikesMap = new Map();
  let activeReportCommentId = null;
  let editingCommentId = null;
  let deleteConfirmModal = null;
  let didScrollToTargetComment = false;

  function setCommentFeedback(msg = "", type = "error") {
    if (!els.commentFeedback) return;
    if (!msg) {
      els.commentFeedback.hidden = true;
      els.commentFeedback.textContent = "";
      return;
    }
    els.commentFeedback.hidden = false;
    els.commentFeedback.className = `auth-feedback auth-feedback--${type}`;
    els.commentFeedback.textContent = msg;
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

  function renderPostDetail(post) {
    const author = post.profiles || {};
    const authorName = author.display_name || "مستكشف Spotly";
    const authorHandle = author.username ? `@${author.username}` : "";
    const isStaff = supa?.isOfficialAdminUsername?.(author.username);
    const isAdminAuthor = Boolean(isStaff || currentPostLevel?.isAdmin);
    const authorLevelHtml =
      !isAdminAuthor && supa?.renderAuthorLevelBadgeHtml
        ? supa.renderAuthorLevelBadgeHtml(currentPostLevel || { totalXp: 0, isAdmin: false })
        : "";
    const staffRoleLabel = /^spotlyadmin1$/i.test(author.username || "") ? "إدارة Spotly" : "دعم Spotly";
    const avatarUrl = supa?.resolveProfileAvatar ? supa.resolveProfileAvatar(author) : sanitizeUrl(author.avatar_url || "");
    const initial = escapeHtml((authorName || "S").trim().charAt(0).toUpperCase());
    const avatarHtml = avatarUrl
      ? `<img class="comm-author__avatar" src="${escapeHtml(avatarUrl)}" alt="" />`
      : `<span class="comm-author__avatar" aria-hidden="true">${initial}</span>`;
    const profileHref = post.user_id ? `profile.html?user=${encodeURIComponent(post.user_id)}` : "";

    const images = (post.post_images || [])
      .slice()
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
      .map((i) => sanitizeUrl(i.image_url))
      .filter(Boolean);

    const places = Array.isArray(post.places) ? post.places : [];
    const currentUid = auth?.getState()?.user?.id || null;
    const isOwner = Boolean(currentUid && post.user_id === currentUid);

    document.title = `${post.title} — مجتمع Spotly`;

    const authorInner = `
      ${avatarHtml}
      <div>
        <div class="comm-author__name">
          <span>${escapeHtml(authorName)}</span>
          ${isStaff ? `<span class="comm-staff-badge">${escapeHtml(staffRoleLabel)}</span>` : authorLevelHtml}
        </div>
        <div class="comm-author__meta">
          ${authorHandle ? `<span dir="ltr">${escapeHtml(authorHandle)}</span> · ` : ""}${escapeHtml(formatDateAr(post.created_at))}
        </div>
      </div>
    `;

    els.detail.innerHTML = `
      <div class="comm-card__top">
        ${
          profileHref
            ? `<a class="comm-author comm-author--link" href="${escapeHtml(profileHref)}">${authorInner}</a>`
            : `<div class="comm-author">${authorInner}</div>`
        }
        ${
          isOwner
            ? `<button type="button" class="comm-btn comm-btn--danger" id="post-delete-btn">حذف المنشور</button>`
            : ""
        }
      </div>

      <h1 class="comm-card__title" style="font-size:1.65rem;">${escapeHtml(post.title)}</h1>
      <p class="comm-card__body">${escapeHtml(post.content)}</p>

      ${
        places.length
          ? `<div class="comm-post-places">
              ${places
                .map((pl) => {
                  const hasValidId = Boolean(pl?.id && !String(pl.id).startsWith("custom:"));
                  const address = String(pl?.address || [pl?.area, pl?.governorateName].filter(Boolean).join("، ") || "").trim();
                  const lat = Number(pl?.lat);
                  const lng = Number(pl?.lng);
                  const hasCoords = pl?.lat !== null && pl?.lat !== undefined && pl?.lng !== null && pl?.lng !== undefined && Number.isFinite(lat) && Number.isFinite(lng);
                  const mapsHref = hasCoords
                    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`
                    : "";
                  const placeHref = hasValidId ? `pages/place.html?id=${encodeURIComponent(pl.id)}` : "";
                  return `
                    <div class="comm-post-place-card">
                      <div class="comm-post-place-card__head">
                        <span class="comm-post-place-card__name">${PIN_SVG}<span>${escapeHtml(pl?.name || "")}</span></span>
                      </div>
                      ${address ? `<p class="comm-post-place-card__address">${escapeHtml(address)}</p>` : ""}
                      ${
                        mapsHref || placeHref
                          ? `<div class="comm-post-place-card__links">
                              ${
                                mapsHref
                                  ? `<a class="comm-post-place-card__link" href="${escapeHtml(mapsHref)}" target="_blank" rel="noopener noreferrer">${PIN_SVG}<span>عرض الموقع على الخريطة</span></a>`
                                  : ""
                              }
                              ${
                                placeHref
                                  ? `<a class="comm-post-place-card__link" href="${escapeHtml(placeHref)}"><span>صفحة المكان في Spotly</span></a>`
                                  : ""
                              }
                            </div>`
                          : ""
                      }
                    </div>
                  `;
                })
                .join("")}
            </div>`
          : ""
      }

      ${
        images.length
          ? window.SpotlyMediaCarousel?.buildGalleryHtml
            ? window.SpotlyMediaCarousel.buildGalleryHtml(images, {
                altText: post.title,
                zoomable: true,
              })
            : `<div class="comm-gallery">
                ${images
                  .map((u) =>
                    /\.(mp4|webm|mov|m4v)(\?|$)/i.test(u)
                      ? `<video src="${escapeHtml(u)}" controls playsinline preload="metadata"></video>`
                      : `<img src="${escapeHtml(u)}" alt="${escapeHtml(post.title)}" loading="lazy" data-zoom-src="${escapeHtml(u)}" />`,
                  )
                  .join("")}
              </div>`
          : ""
      }
    `;

    els.detail.hidden = false;
    window.SpotlyMediaCarousel?.initAll?.(els.detail);
    byId("post-delete-btn")?.addEventListener("click", () => confirmDeletePost());
  }

  function ensureDeleteModal() {
    if (deleteConfirmModal) return deleteConfirmModal;
    deleteConfirmModal = document.createElement("dialog");
    deleteConfirmModal.className = "spotly-auth-dialog";
    deleteConfirmModal.innerHTML = `
      <div class="spotly-auth-dialog__head">
        <div>
          <h2 class="spotly-auth-dialog__title" id="post-del-title">تأكيد الحذف</h2>
          <p class="spotly-auth-dialog__msg" id="post-del-msg"></p>
        </div>
        <button type="button" class="spotly-auth-dialog__close" data-del-close aria-label="إغلاق">×</button>
      </div>
      <div class="spotly-confirm-actions">
        <button type="button" class="spotly-confirm-danger" id="post-del-confirm">نعم، احذف</button>
        <button type="button" class="spotly-confirm-cancel" data-del-close>إلغاء</button>
      </div>
    `;
    document.body.appendChild(deleteConfirmModal);
    deleteConfirmModal.querySelectorAll("[data-del-close]").forEach((btn) => {
      btn.addEventListener("click", () => deleteConfirmModal.close());
    });
    deleteConfirmModal.addEventListener("click", (e) => {
      if (e.target === deleteConfirmModal) deleteConfirmModal.close();
    });
    return deleteConfirmModal;
  }

  function openConfirmDialog({ title, message, confirmText = "نعم، احذف", onConfirm }) {
    const dlg = ensureDeleteModal();
    dlg.querySelector("#post-del-title").textContent = title;
    dlg.querySelector("#post-del-msg").textContent = message;
    const oldBtn = dlg.querySelector("#post-del-confirm");
    const btn = oldBtn.cloneNode(true);
    btn.textContent = confirmText;
    oldBtn.replaceWith(btn);
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        await onConfirm();
        dlg.close();
      } finally {
        btn.disabled = false;
      }
    });
    dlg.showModal();
  }

  function confirmDeletePost() {
    openConfirmDialog({
      title: "حذف المنشور",
      message: "هل أنت متأكد من حذف هذا المنشور نهائيًا؟",
      onConfirm: async () => {
        const client = supa.getClient();
        const { error } = await client.from("posts").delete().eq("id", postId);
        if (error) {
          setCommentFeedback(error.message || "تعذر حذف المنشور.");
          return;
        }
        window.location.href = "community.html";
      },
    });
  }

  async function refreshQuota() {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client || !els.quotaNote) return;

    const { data, error } = await client.rpc("get_comment_quota", { p_post_id: postId });
    if (error || !data) return;

    const max = Number(data.max || 4);
    const remaining = Number(data.remaining ?? max);
    if (!data.authenticated) {
      els.quotaNote.className = "comment-quota-note";
      els.quotaNote.textContent = `مسموح حتى ${max} تعليقات لكل حساب (سجّل دخولك للتعليق)`;
      els.commentSubmit.disabled = false;
      els.commentBody.disabled = false;
      return;
    }

    if (remaining <= 0) {
      els.quotaNote.className = "comment-quota-note comment-quota-note--full";
      els.quotaNote.textContent = `وصلت للحد الأقصى وهو ${max} تعليقات على هذا المنشور`;
      els.commentSubmit.disabled = true;
      els.commentBody.disabled = true;
    } else {
      els.quotaNote.className = "comment-quota-note";
      els.quotaNote.textContent = `متبقي لك ${remaining} من أصل ${max} تعليقات على هذا المنشور`;
      els.commentSubmit.disabled = false;
      els.commentBody.disabled = false;
    }
  }

  function renderComments(comments) {
    const currentUid = auth?.getState()?.user?.id || null;
    const publishedCount = comments.filter((c) => c.status === "published").length;
    els.commentsCount.textContent = String(publishedCount);

    if (!comments.length) {
      els.commentsList.innerHTML = `<p style="margin:6px 0 0;color:#5b678c;font-weight:700;">لا توجد تعليقات بعد — كن أول من يشارك برأيه!</p>`;
      return;
    }

    els.commentsList.innerHTML = comments
      .map((c) => {
        const author = c.profiles || {};
        const name = author.display_name || "مستكشف Spotly";
        const isStaff = supa?.isOfficialAdminUsername?.(author.username);
        const staffRoleLabel = /^spotlyadmin1$/i.test(author.username || "") ? "إدارة" : "دعم";
        const avatar = supa?.resolveProfileAvatar ? supa.resolveProfileAvatar(author) : sanitizeUrl(author.avatar_url || "");
        const initial = escapeHtml((name || "S").trim().charAt(0).toUpperCase());
        const avatarHtml = avatar
          ? `<img class="comm-author__avatar" src="${escapeHtml(avatar)}" alt="" style="width:34px;height:34px;" />`
          : `<span class="comm-author__avatar" style="width:34px;height:34px;font-size:0.85rem;" aria-hidden="true">${initial}</span>`;
        const cProfileHref = c.user_id ? `profile.html?user=${encodeURIComponent(c.user_id)}` : "";

        const isOwner = Boolean(currentUid && c.user_id === currentUid);
        const statusBadge =
          c.status === "pending_review"
            ? `<span class="comment-status-badge">قيد مراجعة الإدارة (لا يظهر للآخرين بعد)</span>`
            : c.status === "rejected"
              ? `<span class="comment-status-badge" style="background:#ffe2ef;color:#9e0e53;">مرفوض من الإدارة</span>`
              : c.status === "removed"
                ? `<span class="comment-status-badge" style="background:#ffe2ef;color:#9e0e53;">محذوف من الإدارة</span>`
                : "";

        const isEditing = editingCommentId === c.id;
        const canEdit = isOwner && (c.status === "published" || c.status === "pending_review");
        const cAuthorInner = `
          ${avatarHtml}
          <div>
            <div class="comm-author__name">
              <span>${escapeHtml(name)}</span>
              ${isStaff ? `<span class="comm-staff-badge comm-staff-badge--sm">${escapeHtml(staffRoleLabel)}</span>` : ""}
            </div>
            <div class="comm-author__meta">
              ${escapeHtml(formatDateAr(c.created_at))}${c.is_edited ? " · (معدّل)" : ""}
            </div>
          </div>
        `;

        const cLikesSet = commentLikesMap.get(c.id) || new Set();
        const isCommentLiked = Boolean(currentUid && cLikesSet.has(currentUid));
        const isTargetComment = Boolean(targetCommentId && targetCommentId === c.id);

        return `
          <div id="comment-${escapeHtml(c.id)}" class="comment-item ${c.status === "pending_review" ? "comment-item--pending" : ""} ${isTargetComment ? "comment-item--target" : ""}" data-comment-id="${escapeHtml(c.id)}">
            <div class="comment-item__head">
              ${
                cProfileHref
                  ? `<a class="comm-author comm-author--link" href="${escapeHtml(cProfileHref)}">${cAuthorInner}</a>`
                  : `<div class="comm-author">${cAuthorInner}</div>`
              }
              <div class="comment-actions">
                ${statusBadge}
                ${
                  c.status === "published"
                    ? `<button type="button" class="comment-like-btn ${isCommentLiked ? "is-liked" : ""}" data-like-comment="${escapeHtml(c.id)}" aria-label="إعجاب بالتعليق" aria-pressed="${isCommentLiked}">${HEART_SVG}<span data-comment-like-count>${cLikesSet.size}</span></button>`
                    : ""
                }
                ${
                  canEdit
                    ? `<button type="button" class="comment-mini-btn" data-edit-comment="${escapeHtml(c.id)}">تعديل</button>`
                    : ""
                }
                ${
                  isOwner
                    ? `<button type="button" class="comment-mini-btn comment-mini-btn--warn" data-delete-comment="${escapeHtml(c.id)}">حذف</button>`
                    : c.status === "published"
                      ? `<button type="button" class="comment-mini-btn comment-mini-btn--warn" data-report-comment="${escapeHtml(c.id)}">إبلاغ</button>`
                      : ""
                }
              </div>
            </div>

            ${
              isEditing
                ? `<form class="comment-edit-form" data-edit-form="${escapeHtml(c.id)}" style="display:grid;gap:8px;">
                    <textarea rows="2" maxlength="1000" style="width:100%;padding:9px;border-radius:10px;border:1.5px solid rgba(20,34,74,0.18);font-family:inherit;">${escapeHtml(c.body)}</textarea>
                    <div style="display:flex;gap:8px;">
                      <button type="submit" class="comm-btn comm-btn--primary" style="padding:6px 14px;font-size:0.84rem;">حفظ</button>
                      <button type="button" class="comm-btn comm-btn--ghost" data-cancel-edit style="padding:6px 14px;font-size:0.84rem;">إلغاء</button>
                    </div>
                  </form>`
                : `<p class="comment-item__body">${escapeHtml(c.body)}</p>`
            }
          </div>
        `;
      })
      .join("");
  }

  async function loadComments() {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) return;

    const { data, error } = await client
      .from("post_comments")
      .select("id, post_id, user_id, body, status, moderation_reason, is_edited, edited_at, created_at, profiles!post_comments_user_id_fkey(display_name, username, avatar_url)")
      .eq("post_id", postId)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("[Post] Load comments error:", error);
      return;
    }

    currentComments = Array.isArray(data) ? data : [];
    const ids = currentComments.map((c) => c.id).filter(Boolean);
    for (const cid of ids) {
      if (!commentLikesMap.has(cid)) commentLikesMap.set(cid, new Set());
    }
    if (ids.length) {
      try {
        const { data: likesRows } = await client
          .from("comment_likes")
          .select("comment_id, user_id")
          .in("comment_id", ids);
        for (const cid of ids) commentLikesMap.set(cid, new Set());
        if (Array.isArray(likesRows)) {
          for (const row of likesRows) {
            if (!row?.comment_id || !row?.user_id) continue;
            if (!commentLikesMap.has(row.comment_id)) commentLikesMap.set(row.comment_id, new Set());
            commentLikesMap.get(row.comment_id).add(row.user_id);
          }
        }
      } catch {
        // Silently skip if comment_likes table not yet migrated
      }
    }
    renderComments(currentComments);
    if (targetCommentId && !didScrollToTargetComment) {
      const targetEl = byId(`comment-${targetCommentId}`);
      if (targetEl) {
        didScrollToTargetComment = true;
        setTimeout(() => targetEl.scrollIntoView({ behavior: "smooth", block: "center" }), 120);
      }
    }
    await refreshQuota();
  }

  async function loadPostPage() {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!postId || !client) {
      els.loading.hidden = true;
      els.error.hidden = false;
      return;
    }

    try {
      const { data: post, error } = await client
        .from("posts")
        .select("id, user_id, title, content, places, is_hidden_spot, created_at, profiles!posts_user_id_fkey(display_name, username, avatar_url), post_images(id, image_url, sort_order)")
        .eq("id", postId)
        .eq("is_deleted", false)
        .maybeSingle();

      if (error || !post) {
        els.loading.hidden = true;
        els.error.hidden = false;
        return;
      }

      currentPost = post;
      currentPostLevel = null;
      if (supa?.fetchUserLevelsMap && post.user_id) {
        const lvlMap = await supa
          .fetchUserLevelsMap([{ user_id: post.user_id, username: post.profiles?.username || "" }])
          .catch(() => new Map());
        currentPostLevel = lvlMap.get(post.user_id) || null;
      }
      els.loading.hidden = true;
      renderPostDetail(post);
      els.commentsSection.hidden = false;
      await loadComments();
    } catch {
      els.loading.hidden = true;
      els.error.hidden = false;
    }
  }

  /* ---------- Events ---------- */
  els.commentForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    setCommentFeedback("");

    await auth.requireAuth(
      async () => {
        const body = els.commentBody.value.trim();
        if (!body) {
          setCommentFeedback("اكتب تعليقًا أولًا قبل الإرسال.");
          return;
        }
        els.commentSubmit.disabled = true;
        els.commentSubmit.textContent = "جاري الإرسال…";
        try {
          const client = supa.getClient();
          const { data, error } = await client.rpc("submit_post_comment", {
            p_post_id: postId,
            p_body: body,
          });
          if (error) throw error;
          if (!data?.ok) {
            setCommentFeedback(data?.message || "تعذر إرسال التعليق.", "error");
            await refreshQuota();
            return;
          }
          els.commentBody.value = "";
          setCommentFeedback(
            data.message || "تم نشر تعليقك بنجاح.",
            data.status === "pending_review" ? "error" : "success",
          );
          if (data.status === "published") {
            supa?.dispatchInteractionPush?.();
          }
          await loadComments();
        } catch (err) {
          setCommentFeedback(err?.message || "حدث خطأ أثناء إرسال التعليق.");
        } finally {
          els.commentSubmit.disabled = false;
          els.commentSubmit.textContent = "إرسال التعليق";
        }
      },
      {
        title: "التعليق على المنشور",
        message: "أنشئ حساب Spotly لتشارك رأيك مع المجتمع.",
      },
    );
  });

  els.commentsList?.addEventListener("click", (e) => {
    const likeBtn = e.target.closest("[data-like-comment]");
    if (likeBtn) {
      const cid = likeBtn.getAttribute("data-like-comment");
      auth.requireAuth(
        async (_session, user) => {
          const uid = user?.id || auth?.getState()?.user?.id;
          if (!cid || !uid || likeBtn.disabled) return;
          if (!commentLikesMap.has(cid)) commentLikesMap.set(cid, new Set());
          const users = commentLikesMap.get(cid);
          likeBtn.disabled = true;
          try {
            const client = supa.getClient();
            const wasLiked = users.has(uid);
            const { error } = wasLiked
              ? await client.from("comment_likes").delete().eq("comment_id", cid).eq("user_id", uid)
              : await client.from("comment_likes").insert({ comment_id: cid, user_id: uid });
            if (error && (wasLiked || error.code !== "23505")) throw error;
            if (wasLiked) users.delete(uid);
            else {
              users.add(uid);
              supa?.dispatchInteractionPush?.();
            }
            const isNowLiked = users.has(uid);
            likeBtn.classList.toggle("is-liked", isNowLiked);
            likeBtn.setAttribute("aria-pressed", String(isNowLiked));
            const cnt = likeBtn.querySelector("[data-comment-like-count]");
            if (cnt) cnt.textContent = String(users.size);
          } catch (err) {
            setCommentFeedback(err?.message || "تعذر حفظ الإعجاب بالتعليق.");
          } finally {
            likeBtn.disabled = false;
          }
        },
        {
          title: "الإعجاب بالتعليق",
          message: "سجّل الدخول لتتمكن من الإعجاب بتعليقات المجتمع.",
        },
      );
      return;
    }

    const editBtn = e.target.closest("[data-edit-comment]");
    if (editBtn) {
      editingCommentId = editBtn.getAttribute("data-edit-comment");
      renderComments(currentComments);
      return;
    }

    if (e.target.closest("[data-cancel-edit]")) {
      editingCommentId = null;
      renderComments(currentComments);
      return;
    }

    const delBtn = e.target.closest("[data-delete-comment]");
    if (delBtn) {
      const commentId = delBtn.getAttribute("data-delete-comment");
      openConfirmDialog({
        title: "حذف التعليق",
        message: "هل تريد حذف هذا التعليق؟ ملاحظة: حذف التعليق لا يعيد استخدام حد التعليقات الأربعة على المنشور.",
        onConfirm: async () => {
          const client = supa.getClient();
          const { data, error } = await client.rpc("delete_post_comment", { p_comment_id: commentId });
          if (error || !data?.ok) {
            setCommentFeedback(data?.message || error?.message || "تعذر حذف التعليق.");
            return;
          }
          await loadComments();
        },
      });
      return;
    }

    const reportBtn = e.target.closest("[data-report-comment]");
    if (reportBtn) {
      const commentId = reportBtn.getAttribute("data-report-comment");
      auth.requireAuth(
        () => {
          activeReportCommentId = commentId;
          els.reportDetails.value = "";
          els.reportFeedback.hidden = true;
          els.reportDialog.showModal();
        },
        {
          title: "الإبلاغ عن تعليق",
          message: "سجّل دخولك أولًا لإرسال بلاغ للإدارة.",
        },
      );
    }
  });

  els.commentsList?.addEventListener("submit", async (e) => {
    const editForm = e.target.closest("[data-edit-form]");
    if (!editForm) return;
    e.preventDefault();
    const commentId = editForm.getAttribute("data-edit-form");
    const newBody = editForm.querySelector("textarea")?.value?.trim() || "";
    if (!newBody) return;

    const client = supa.getClient();
    const { data, error } = await client.rpc("edit_post_comment", {
      p_comment_id: commentId,
      p_body: newBody,
    });
    if (error || !data?.ok) {
      setCommentFeedback(data?.message || error?.message || "تعذر تعديل التعليق.");
      return;
    }
    editingCommentId = null;
    setCommentFeedback(data.message || "تم تعديل التعليق.", "success");
    await loadComments();
  });

  els.reportClose?.addEventListener("click", () => els.reportDialog.close());
  els.reportDialog?.addEventListener("click", (e) => {
    if (e.target === els.reportDialog) els.reportDialog.close();
  });

  els.reportForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeReportCommentId) return;
    els.reportSubmit.disabled = true;
    els.reportFeedback.hidden = true;
    try {
      const client = supa.getClient();
      const { data, error } = await client.rpc("report_post_comment", {
        p_comment_id: activeReportCommentId,
        p_reason: els.reportReason.value,
        p_details: els.reportDetails.value.trim() || null,
      });
      if (error || !data?.ok) {
        els.reportFeedback.hidden = false;
        els.reportFeedback.className = "auth-feedback auth-feedback--error";
        els.reportFeedback.textContent = data?.message || error?.message || "تعذر إرسال البلاغ.";
        return;
      }
      els.reportFeedback.hidden = false;
      els.reportFeedback.className = "auth-feedback auth-feedback--success";
      els.reportFeedback.textContent = data.message;
      setTimeout(() => els.reportDialog.close(), 1100);
    } finally {
      els.reportSubmit.disabled = false;
    }
  });

  els.detail?.addEventListener("click", (e) => {
    const zoomImg = e.target.closest("[data-zoom-src]");
    if (zoomImg && els.lightbox) {
      els.lightboxImg.src = zoomImg.getAttribute("data-zoom-src");
      els.lightbox.showModal();
    }
  });
  els.lightboxClose?.addEventListener("click", () => els.lightbox?.close());
  els.lightbox?.addEventListener("click", (e) => {
    if (e.target === els.lightbox) els.lightbox.close();
  });

  async function init() {
    await auth?.init?.();
    await loadPostPage();
    auth?.onAuthStateChange?.(() => {
      if (currentPost) {
        renderPostDetail(currentPost);
        loadComments();
      }
    });
  }

  init();
})();
