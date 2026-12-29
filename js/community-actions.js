(() => {
  const escape = (value) => window.SpotlySupabase.escapeHtml(String(value ?? ""));
  const sanitizeUrl = (url) => (window.SpotlySupabase?.sanitizeUrl ? window.SpotlySupabase.sanitizeUrl(url) : String(url || ""));
  const heart = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 8.6c0 4.2-5.1 8-8.8 11-3.7-3-8.8-6.8-8.8-11a4.6 4.6 0 0 1 8.8-1.9 4.6 4.6 0 0 1 8.8 1.9Z"/></svg>';
  const message = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.7a8.5 8.5 0 1 1 16.1-3.8Z"/></svg>';
  const postLikes = new Map();
  const commentLikes = new Map();
  const posts = new Map();
  let active = null;
  let expandedDialog = null;

  const userId = () => window.SpotlyAuth?.getState()?.user?.id;
  const liked = (id) => Boolean(userId() && postLikes.get(id)?.has(userId()));
  const commentLiked = (cid) => Boolean(userId() && commentLikes.get(cid)?.has(userId()));

  function formatDateAr(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    try {
      return new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
    } catch {
      return new Date(ms).toLocaleDateString("ar-EG");
    }
  }

  function render(post) {
    const id = escape(post.id);
    const users = new Set((post.post_likes || []).map((like) => like.user_id));
    postLikes.set(post.id, users);
    posts.set(post.id, post);
    const count = (post.post_comments || []).filter((c) => c.status === "published").length;
    return `<div class="comm-card__foot comm-social" data-social-id="${id}">
      <div class="comm-card__actions">
        <button type="button" class="comm-social__like ${liked(post.id) ? "is-liked" : ""}" data-social-like aria-label="إعجاب" aria-pressed="${liked(post.id)}">${heart}<span data-like-count>${users.size}</span></button>
        <button type="button" class="comm-btn comm-btn--ghost" data-social-open aria-expanded="false">${message}<span>كتابة تعليق</span><span data-comment-count>(${count})</span></button>
      </div><span data-like-feedback role="status"></span>
    </div>`;
  }

  function close() {
    if (!active) return;
    const { panel, trigger } = active;
    if (expandedDialog) {
      expandedDialog.close();
      expandedDialog.remove();
      expandedDialog = null;
    } else panel.remove();
    trigger.setAttribute("aria-expanded", "false");
    active = null;
  }

  function showPage() {
    if (!active) return;
    const { panel, comments, page, editingId, confirmDeleteId } = active;
    const list = panel.querySelector("[data-social-list]");
    const pager = panel.querySelector("[data-social-pager]");
    const expanded = Boolean(expandedDialog);
    const visible = expanded ? comments : comments.slice(page * 4, page * 4 + 4);
    const currentUid = userId();

    list.innerHTML = visible.length
      ? visible
          .map((c) => {
            const supa = window.SpotlySupabase;
            const author = c.profiles || {};
            const name = author.display_name || "مستكشف Spotly";
            const isStaff = supa?.isOfficialAdminUsername?.(author.username);
            const staffRoleLabel = /^spotlyadmin1$/i.test(author.username || "") ? "إدارة" : "دعم";
            const avatar = supa?.resolveProfileAvatar ? supa.resolveProfileAvatar(author) : sanitizeUrl(author.avatar_url || "");
            const initial = escape((name || "S").trim().charAt(0).toUpperCase());
            const avatarHtml = avatar
              ? `<img class="comm-author__avatar comm-author__avatar--sm" src="${escape(avatar)}" alt="" />`
              : `<span class="comm-author__avatar comm-author__avatar--sm" aria-hidden="true">${initial}</span>`;
            const authorHref = c.user_id ? `profile.html?user=${encodeURIComponent(c.user_id)}` : "";

            const isOwner = Boolean(currentUid && c.user_id === currentUid);
            const canEdit = isOwner && (c.status === "published" || c.status === "pending_review");
            const isEditing = editingId === c.id;
            const isConfirmingDel = confirmDeleteId === c.id;
            const statusBadge =
              c.status === "pending_review"
                ? '<span class="comment-status-badge">قيد المراجعة</span>'
                : "";

            const cLikesSet = commentLikes.get(c.id) || new Set();
            const isCommentLiked = Boolean(currentUid && cLikesSet.has(currentUid));
            const likeBtnHtml =
              c.status === "published"
                ? `<button type="button" class="comment-like-btn ${isCommentLiked ? "is-liked" : ""}" data-social-comment-like="${escape(c.id)}" aria-label="إعجاب بالتعليق" aria-pressed="${isCommentLiked}">${heart}<span data-comment-like-count>${cLikesSet.size}</span></button>`
                : "";

            const actionsHtml = isOwner
              ? isConfirmingDel
                ? `<button type="button" class="comment-mini-btn comment-mini-btn--warn" data-social-del-confirm="${escape(c.id)}">تأكيد الحذف</button>
                   <button type="button" class="comment-mini-btn" data-social-del-cancel>إلغاء</button>`
                : `${canEdit ? `<button type="button" class="comment-mini-btn" data-social-edit="${escape(c.id)}">تعديل</button>` : ""}
                   <button type="button" class="comment-mini-btn comment-mini-btn--warn" data-social-del="${escape(c.id)}">حذف</button>`
              : "";

            const authorInner = `
              ${avatarHtml}
              <div>
                <div class="comm-author__name">
                  <span>${escape(name)}</span>
                  ${isStaff ? `<span class="comm-staff-badge comm-staff-badge--sm">${escape(staffRoleLabel)}</span>` : ""}
                </div>
                <div class="comm-author__meta">${escape(formatDateAr(c.created_at))}${c.is_edited ? " · (معدّل)" : ""}</div>
              </div>
            `;

            return `
              <article class="comment-item ${c.status === "pending_review" ? "comment-item--pending" : ""}" data-comment-id="${escape(c.id)}">
                <div class="comment-item__head">
                  ${
                    authorHref
                      ? `<a class="comm-author comm-author--link" href="${escape(authorHref)}">${authorInner}</a>`
                      : `<div class="comm-author">${authorInner}</div>`
                  }
                  <div class="comment-actions">
                    ${statusBadge}
                    ${likeBtnHtml}
                    ${actionsHtml}
                  </div>
                </div>
                ${
                  isEditing
                    ? `<form class="comment-edit-form" data-social-edit-form="${escape(c.id)}">
                        <textarea name="body" rows="2" maxlength="1000" required>${escape(c.body)}</textarea>
                        <div style="display:flex;gap:6px;">
                          <button type="submit" class="comment-mini-btn comment-mini-btn--primary">حفظ</button>
                          <button type="button" class="comment-mini-btn" data-social-edit-cancel>إلغاء</button>
                        </div>
                      </form>`
                    : `<p class="comment-item__body">${escape(c.body)}</p>`
                }
              </article>`;
          })
          .join("")
      : '<p style="margin:2px 0;color:#5b678c;font-size:0.84rem;font-weight:700;">لا توجد تعليقات بعد — كن أول من يشارك برأيه!</p>';

    const pages = Math.ceil(comments.length / 4);
    pager.hidden = expanded || pages <= 1;
    pager.innerHTML = `<button type="button" data-social-prev ${page === 0 ? "disabled" : ""} aria-label="الصفحة السابقة">‹</button>
      <span>${page + 1} / ${Math.max(1, pages)}</span>
      <button type="button" data-social-next ${page >= pages - 1 ? "disabled" : ""} aria-label="الصفحة التالية">›</button>`;
  }

  async function loadComments(state) {
    const client = window.SpotlySupabase?.getClient();
    if (!client) throw new Error("تعذر تحميل التعليقات.");
    const { data, error } = await client
      .from("post_comments")
      .select("id, user_id, body, status, is_edited, edited_at, created_at, profiles!post_comments_user_id_fkey(display_name, avatar_url)")
      .eq("post_id", state.id)
      .order("created_at", { ascending: true });
    if (error) throw error;
    state.comments = (data || []).filter(
      (c) =>
        c.status === "published" ||
        (c.status === "pending_review" && c.user_id === userId()),
    );
    const commentIds = state.comments.map((c) => c.id).filter(Boolean);
    for (const cid of commentIds) {
      if (!commentLikes.has(cid)) commentLikes.set(cid, new Set());
    }
    if (commentIds.length) {
      try {
        const { data: likesRows } = await client
          .from("comment_likes")
          .select("comment_id, user_id")
          .in("comment_id", commentIds);
        for (const cid of commentIds) commentLikes.set(cid, new Set());
        if (Array.isArray(likesRows)) {
          for (const row of likesRows) {
            if (!row?.comment_id || !row?.user_id) continue;
            if (!commentLikes.has(row.comment_id)) commentLikes.set(row.comment_id, new Set());
            commentLikes.get(row.comment_id).add(row.user_id);
          }
        }
      } catch {
        // Silently skip if comment_likes table not yet migrated
      }
    }
    if (posts.has(state.id)) {
      posts.get(state.id).post_comments = state.comments.map((c) => ({ id: c.id, status: c.status }));
    }
    if (active !== state) return;
    state.page = Math.min(state.page, Math.max(0, Math.ceil(state.comments.length / 4) - 1));
    showPage();
    const count = state.host.querySelector("[data-comment-count]");
    if (count) count.textContent = `(${state.comments.filter((c) => c.status === "published").length})`;
  }

  async function open(host, trigger) {
    if (active?.trigger === trigger) { close(); return; }
    close();
    const panel = document.createElement("section");
    panel.className = "comm-social-panel";
    panel.setAttribute("aria-label", "التعليقات");
    panel.innerHTML = `<div class="comm-social-panel__head">
      <h3>التعليقات</h3>
      <div><button type="button" data-social-expand aria-label="توسيع التعليقات">⛶</button>
      <button type="button" data-social-close aria-label="إغلاق">×</button></div>
      </div>
      <div class="comm-social-panel__list" data-social-list>جاري تحميل التعليقات…</div>
      <div class="comm-social-panel__pager" data-social-pager hidden></div>
      <form class="comm-social-panel__form">
        <label>اكتب تعليقك<textarea name="body" rows="2" maxlength="1000" required placeholder="اكتب تعليقًا…"></textarea></label>
        <button class="comm-btn comm-btn--primary" type="submit">نشر التعليق</button>
        <p data-social-feedback role="status"></p>
      </form>`;
    const state = {
      host,
      trigger,
      panel,
      id: host.dataset.socialId,
      comments: [],
      page: 0,
      editingId: null,
      confirmDeleteId: null,
    };
    active = state;
    host.append(panel);
    trigger.setAttribute("aria-expanded", "true");
    try { await loadComments(state); }
    catch { panel.querySelector("[data-social-list]").textContent = "تعذر تحميل التعليقات. أغلق الصندوق وحاول مجددًا."; }
  }

  function toggleExpanded() {
    if (!active) return;
    if (expandedDialog) {
      const dialog = expandedDialog;
      active.host.append(active.panel);
      dialog.close();
      dialog.remove();
      expandedDialog = null;
      active.panel.querySelector("[data-social-expand]").setAttribute("aria-label", "توسيع التعليقات");
    } else {
      expandedDialog = document.createElement("dialog");
      expandedDialog.className = "comm-social-dialog";
      document.body.append(expandedDialog);
      expandedDialog.append(active.panel);
      expandedDialog.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
      expandedDialog.addEventListener("click", (e) => { if (e.target === expandedDialog) close(); });
      expandedDialog.showModal();
      active.panel.querySelector("[data-social-expand]").setAttribute("aria-label", "تصغير التعليقات");
    }
    showPage();
  }

  async function toggleLike(button, host) {
    await window.SpotlyAuth.requireAuth(async () => {
      const id = host.dataset.socialId;
      const uid = userId();
      const users = postLikes.get(id);
      if (!uid || !users || button.disabled) return;
      const feedback = host.querySelector("[data-like-feedback]");
      feedback.textContent = "";
      button.disabled = true;
      try {
        const client = window.SpotlySupabase.getClient();
        const wasLiked = users.has(uid);
        const { error } = wasLiked
          ? await client.from("post_likes").delete().eq("post_id", id).eq("user_id", uid)
          : await client.from("post_likes").insert({ post_id: id, user_id: uid });
        if (error && (wasLiked || error.code !== "23505")) throw error;
        if (wasLiked) users.delete(uid);
        else {
          users.add(uid);
          window.SpotlySupabase?.dispatchInteractionPush?.();
        }
        posts.get(id).post_likes = [...users].map((user_id) => ({ user_id }));
        button.classList.toggle("is-liked", users.has(uid));
        button.setAttribute("aria-pressed", String(users.has(uid)));
        button.querySelector("[data-like-count]").textContent = String(users.size);
      } catch {
        feedback.textContent = "تعذر حفظ الإعجاب. حاول مرة أخرى.";
      } finally {
        button.disabled = false;
      }
    }, { title: "الإعجاب بالمنشور", message: "سجّل الدخول لتتمكن من الإعجاب بالمنشورات." });
  }

  async function toggleCommentLike(button) {
    await window.SpotlyAuth.requireAuth(async () => {
      const cid = button.getAttribute("data-social-comment-like");
      const uid = userId();
      if (!cid || !uid || button.disabled) return;
      if (!commentLikes.has(cid)) commentLikes.set(cid, new Set());
      const users = commentLikes.get(cid);
      const feedback = active?.panel?.querySelector("[data-social-feedback]");
      if (feedback) feedback.textContent = "";
      button.disabled = true;
      try {
        const client = window.SpotlySupabase.getClient();
        const wasLiked = users.has(uid);
        const { error } = wasLiked
          ? await client.from("comment_likes").delete().eq("comment_id", cid).eq("user_id", uid)
          : await client.from("comment_likes").insert({ comment_id: cid, user_id: uid });
        if (error && (wasLiked || error.code !== "23505")) throw error;
        if (wasLiked) users.delete(uid);
        else {
          users.add(uid);
          window.SpotlySupabase?.dispatchInteractionPush?.();
        }
        button.classList.toggle("is-liked", commentLiked(cid));
        button.setAttribute("aria-pressed", String(commentLiked(cid)));
        const countEl = button.querySelector("[data-comment-like-count]");
        if (countEl) countEl.textContent = String(users.size);
      } catch {
        if (feedback) feedback.textContent = "تعذر حفظ الإعجاب بالتعليق. حاول مرة أخرى.";
      } finally {
        button.disabled = false;
      }
    }, { title: "الإعجاب بالتعليق", message: "سجّل الدخول لتتمكن من الإعجاب بالتعليقات." });
  }

  document.addEventListener("click", async (e) => {
    const button = e.target.closest("button");
    if (!button) return;
    const host = button.closest("[data-social-id]");
    if (button.hasAttribute("data-social-like") && host) {
      toggleLike(button, host);
    } else if (button.hasAttribute("data-social-comment-like")) {
      toggleCommentLike(button);
    } else if (button.hasAttribute("data-social-open") && host) {
      open(host, button);
    } else if (button.hasAttribute("data-social-close")) {
      close();
    } else if (button.hasAttribute("data-social-expand")) {
      toggleExpanded();
    } else if (active && button.hasAttribute("data-social-prev")) {
      active.page = Math.max(0, active.page - 1);
      showPage();
    } else if (active && button.hasAttribute("data-social-next")) {
      active.page = Math.min(Math.ceil(active.comments.length / 4) - 1, active.page + 1);
      showPage();
    } else if (active && button.hasAttribute("data-social-edit")) {
      active.editingId = button.getAttribute("data-social-edit");
      active.confirmDeleteId = null;
      showPage();
      active.panel.querySelector("[data-social-edit-form] textarea")?.focus();
    } else if (active && button.hasAttribute("data-social-edit-cancel")) {
      active.editingId = null;
      showPage();
    } else if (active && button.hasAttribute("data-social-del")) {
      active.confirmDeleteId = button.getAttribute("data-social-del");
      active.editingId = null;
      showPage();
    } else if (active && button.hasAttribute("data-social-del-cancel")) {
      active.confirmDeleteId = null;
      showPage();
    } else if (active && button.hasAttribute("data-social-del-confirm")) {
      const commentId = button.getAttribute("data-social-del-confirm");
      const feedback = active.panel.querySelector("[data-social-feedback]");
      button.disabled = true;
      try {
        const { data, error } = await window.SpotlySupabase.getClient().rpc("delete_post_comment", {
          p_comment_id: commentId,
        });
        if (error || !data?.ok) throw new Error(data?.message || error?.message || "تعذر حذف التعليق.");
        active.confirmDeleteId = null;
        if (feedback) feedback.textContent = data.message || "تم حذف التعليق.";
        await loadComments(active);
      } catch (err) {
        if (feedback) feedback.textContent = err.message || "تعذر حذف التعليق.";
        button.disabled = false;
      }
    }
  });

  document.addEventListener("submit", async (e) => {
    if (!active) return;

    if (e.target.matches("[data-social-edit-form]")) {
      e.preventDefault();
      const state = active;
      const form = e.target;
      const commentId = form.getAttribute("data-social-edit-form");
      const body = form.elements.body?.value?.trim() || "";
      const feedback = state.panel.querySelector("[data-social-feedback]");
      if (!body) return;
      const submitBtn = form.querySelector("[type=submit]");
      if (submitBtn) submitBtn.disabled = true;
      try {
        const { data, error } = await window.SpotlySupabase.getClient().rpc("edit_post_comment", {
          p_comment_id: commentId,
          p_body: body,
        });
        if (error || !data?.ok) throw new Error(data?.message || error?.message || "تعذر تعديل التعليق.");
        state.editingId = null;
        if (feedback) feedback.textContent = data.message || "تم تعديل التعليق بنجاح.";
        await loadComments(state);
      } catch (err) {
        if (feedback) feedback.textContent = err.message || "تعذر تعديل التعليق.";
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
      return;
    }

    if (!e.target.matches(".comm-social-panel__form")) return;
    e.preventDefault();
    const state = active;
    const form = e.target;
    const body = form.elements.body.value.trim();
    const feedback = form.querySelector("[data-social-feedback]");
    if (!body) return;
    await window.SpotlyAuth.requireAuth(async () => {
      const submit = form.querySelector("[type=submit]");
      submit.disabled = true;
      try {
        const { data, error } = await window.SpotlySupabase.getClient().rpc("submit_post_comment", {
          p_post_id: state.id, p_body: body
        });
        if (error || !data?.ok) throw new Error(data?.message || error?.message || "تعذر نشر التعليق.");
        form.elements.body.value = "";
        feedback.textContent = data.message || "تم إرسال التعليق.";
        if (data.status === "published") {
          window.SpotlySupabase?.dispatchInteractionPush?.();
        }
        await loadComments(state);
      } catch (error) { feedback.textContent = error.message || "تعذر نشر التعليق."; }
      finally { submit.disabled = false; }
    }, { title: "التعليق على المنشور", message: "سجّل الدخول لتشارك رأيك مع المجتمع." });
  });

  window.SpotlyCommunityActions = { render, close };
})();
