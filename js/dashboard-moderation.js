/* ===== SPOTLY — Admin Dashboard: Comment Moderation, Reports & Rules ===== */
(() => {
  const supa = window.SpotlySupabase;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const byId = (id) => document.getElementById(id);

  let comments = [];
  let reports = [];
  let rules = [];
  let logs = [];
  let toastTimer = null;

  function showToast(msg) {
    const el = byId("dash-toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 3500);
  }

  function formatDateAr(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "—";
    try {
      return new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
    } catch {
      return new Date(ms).toLocaleString("ar-EG");
    }
  }

  function renderCommentsQueue() {
    const container = byId("mod-comments-list");
    const badge = byId("badge-moderation");
    if (!container) return;

    const reportsByComment = new Map();
    for (const r of reports) {
      if (!reportsByComment.has(r.comment_id)) reportsByComment.set(r.comment_id, []);
      reportsByComment.get(r.comment_id).push(r);
    }

    const attentionCount = comments.filter((c) => {
      const repList = reportsByComment.get(c.id) || [];
      return c.status === "pending_review" || repList.some((r) => r.status === "pending");
    }).length;
    if (badge) badge.textContent = String(attentionCount);

    const filter = byId("mod-comments-filter")?.value || "attention";
    const list = comments.filter((c) => {
      const repList = reportsByComment.get(c.id) || [];
      const hasPendingReport = repList.some((r) => r.status === "pending");
      if (filter === "pending_review") return c.status === "pending_review";
      if (filter === "reported") return hasPendingReport;
      if (filter === "attention") return c.status === "pending_review" || hasPendingReport;
      return true;
    });

    if (!list.length) {
      container.innerHTML = `<div class="dash-empty">لا توجد تعليقات مطابقة في قائمة الإشراف حاليًا.</div>`;
      return;
    }

    const statusMap = {
      published: { label: "منشور", cls: "dash-pill--cyan" },
      pending_review: { label: "قيد المراجعة", cls: "dash-pill--yellow" },
      rejected: { label: "مرفوض", cls: "dash-pill--pink" },
      removed: { label: "محذوف", cls: "dash-pill--danger" },
    };

    container.innerHTML = list
      .map((c) => {
        const st = statusMap[c.status] || { label: c.status, cls: "dash-pill--navy" };
        const author = c.profiles?.display_name || "مستخدم";
        const postTitle = c.posts?.title || "منشور مجتمعي";
        const repList = reportsByComment.get(c.id) || [];
        const pendingReports = repList.filter((r) => r.status === "pending");

        return `
          <article class="dash-card ${c.status === "pending_review" || pendingReports.length ? "dash-card--alert" : ""}">
            <div class="dash-card__head">
              <div>
                <h2 class="dash-card__title">${escapeHtml(author)} — على «${escapeHtml(postTitle)}»</h2>
                <p class="dash-card__sub">
                  بتاريخ: ${escapeHtml(formatDateAr(c.created_at))}
                  ${c.moderation_reason ? ` · سبب النظام: <strong>${escapeHtml(c.moderation_reason)}</strong>` : ""}
                </p>
              </div>
              <div class="dash-pill-row">
                <span class="dash-pill ${st.cls}">${escapeHtml(st.label)}</span>
                ${
                  pendingReports.length
                    ? `<span class="dash-pill dash-pill--danger">${pendingReports.length} بلاغات معلقة</span>`
                    : ""
                }
              </div>
            </div>

            <div class="dash-info-cell" style="margin-bottom:12px;">
              <span>نص التعليق</span>
              <strong style="line-height:1.7;white-space:pre-line;">${escapeHtml(c.body)}</strong>
            </div>

            ${
              pendingReports.length
                ? `<ul class="dash-report-items" style="margin-bottom:12px;">
                    ${pendingReports
                      .map(
                        (r) => `
                          <li class="dash-report-item">
                            <div class="dash-report-item__top">
                              <span class="dash-report-item__reason">بلاغ: ${escapeHtml(r.reason)}</span>
                              <span class="dash-report-item__date">${escapeHtml(formatDateAr(r.created_at))}</span>
                            </div>
                            ${r.details ? `<p class="dash-report-item__details">${escapeHtml(r.details)}</p>` : ""}
                          </li>
                        `,
                      )
                      .join("")}
                  </ul>`
                : ""
            }

            <div class="dash-card__actions">
              <a class="dash-btn dash-btn--outline" href="post.html?id=${encodeURIComponent(c.post_id)}" target="_blank" rel="noopener noreferrer">
                عرض المنشور
              </a>
              ${
                c.status !== "published"
                  ? `<button type="button" class="dash-btn dash-btn--cyan" data-mod-action="publish" data-comment-id="${escapeHtml(c.id)}">اعتماد ونشر</button>`
                  : ""
              }
              ${
                c.status !== "rejected"
                  ? `<button type="button" class="dash-btn dash-btn--pink" data-mod-action="reject" data-comment-id="${escapeHtml(c.id)}">رفض</button>`
                  : ""
              }
              ${
                c.status !== "removed"
                  ? `<button type="button" class="dash-btn dash-btn--danger" data-mod-action="remove" data-comment-id="${escapeHtml(c.id)}">حذف التعليق</button>`
                  : ""
              }
              ${
                pendingReports.length
                  ? `<button type="button" class="dash-btn dash-btn--ghost-dark" data-mod-action="dismiss_reports" data-comment-id="${escapeHtml(c.id)}">تجاهل البلاغات فقط</button>`
                  : ""
              }
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderRules() {
    const container = byId("mod-rules-list");
    if (!container) return;

    if (!rules.length) {
      container.innerHTML = `<div class="dash-empty">لا توجد قواعد مسجلة.</div>`;
      return;
    }

    container.innerHTML = rules
      .map(
        (rule) => `
          <div class="dash-report-item" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <div style="min-width:220px;flex:1;">
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:4px;">
                <strong>${escapeHtml(rule.rule_key || rule.rule_type)}</strong>
                <span class="dash-pill ${rule.is_active ? "dash-pill--cyan" : "dash-pill--navy"}">${rule.is_active ? "مفعلة" : "معطلة"}</span>
                <span class="dash-pill dash-pill--yellow">${escapeHtml(rule.severity)}</span>
              </div>
              <div style="font-size:0.84rem;color:#4f5c82;margin-bottom:6px;">${escapeHtml(rule.description || "")}</div>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <input
                  type="text"
                  dir="ltr"
                  value="${escapeHtml(rule.pattern)}"
                  data-rule-pattern-input="${escapeHtml(rule.id)}"
                  style="flex:1;min-width:180px;padding:7px 10px;border-radius:10px;border:1px solid rgba(20,34,74,0.18);font-family:monospace;font-size:0.84rem;" />
                <button type="button" class="dash-btn dash-btn--cyan" style="padding:7px 12px;font-size:0.82rem;" data-save-rule="${escapeHtml(rule.id)}">حفظ القيمة</button>
              </div>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="dash-btn dash-btn--outline" style="padding:7px 12px;font-size:0.82rem;" data-toggle-rule="${escapeHtml(rule.id)}" data-active="${String(rule.is_active)}">
                ${rule.is_active ? "تعطيل" : "تفعيل"}
              </button>
              ${
                rule.rule_type !== "config"
                  ? `<button type="button" class="dash-btn dash-btn--danger" style="padding:7px 12px;font-size:0.82rem;" data-delete-rule="${escapeHtml(rule.id)}">حذف</button>`
                  : ""
              }
            </div>
          </div>
        `,
      )
      .join("");
  }

  function renderLogs() {
    const container = byId("mod-logs-list");
    if (!container) return;
    if (!logs.length) {
      container.innerHTML = `<div class="dash-empty">لا توجد سجلات إشراف بعد.</div>`;
      return;
    }
    container.innerHTML = logs
      .map(
        (l) => `
          <div class="dash-report-item">
            <div class="dash-report-item__top">
              <span class="dash-report-item__reason" dir="ltr">${escapeHtml(l.action)}</span>
              <span class="dash-report-item__date">${escapeHtml(formatDateAr(l.created_at))}</span>
            </div>
            <p class="dash-report-item__details">${escapeHtml(l.reason || "—")}</p>
          </div>
        `,
      )
      .join("");
  }

  async function loadModerationData() {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) return;

    try {
      const [commentsRes, reportsRes, rulesRes, logsRes] = await Promise.all([
        client
          .from("post_comments")
          .select("id, post_id, user_id, body, status, moderation_reason, created_at, profiles!post_comments_user_id_fkey(display_name, username), posts!post_comments_post_id_fkey(title)")
          .order("created_at", { ascending: false })
          .limit(80),
        client.from("comment_reports").select("*").order("created_at", { ascending: false }).limit(80),
        client.from("moderation_rules").select("*").order("rule_type", { ascending: true }).order("created_at", { ascending: true }),
        client.from("comment_moderation_logs").select("*").order("created_at", { ascending: false }).limit(40),
      ]);

      comments = commentsRes.data || [];
      reports = reportsRes.data || [];
      rules = rulesRes.data || [];
      logs = logsRes.data || [];

      renderCommentsQueue();
      renderRules();
      renderLogs();
    } catch (err) {
      console.warn("[Moderation] Could not load moderation data:", err);
    }
  }

  /* ---------- Events ---------- */
  byId("mod-comments-filter")?.addEventListener("change", renderCommentsQueue);
  byId("mod-refresh-btn")?.addEventListener("click", loadModerationData);

  byId("mod-comments-list")?.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-mod-action]");
    if (!btn) return;
    const action = btn.getAttribute("data-mod-action");
    const commentId = btn.getAttribute("data-comment-id");
    btn.disabled = true;
    try {
      const client = supa.getClient();
      const { error } = await client.rpc("admin_moderate_comment", {
        p_comment_id: commentId,
        p_decision: action,
        p_note: null,
      });
      if (error) throw error;
      if (action === "publish") {
        supa?.dispatchInteractionPush?.();
      }
      showToast("تم تنفيذ إجراء المراجعة وتحديث حالة التعليق.");
      await loadModerationData();
    } catch (err) {
      showToast(err?.message || "تعذر تنفيذ الإجراء.");
      btn.disabled = false;
    }
  });

  byId("mod-rules-list")?.addEventListener("click", async (e) => {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) return;

    const saveBtn = e.target.closest("[data-save-rule]");
    if (saveBtn) {
      const id = saveBtn.getAttribute("data-save-rule");
      const input = document.querySelector(`[data-rule-pattern-input="${id}"]`);
      const pattern = input?.value?.trim();
      if (!pattern) return;
      saveBtn.disabled = true;
      const { error } = await client
        .from("moderation_rules")
        .update({ pattern, updated_at: new Date().toISOString() })
        .eq("id", id);
      saveBtn.disabled = false;
      if (error) {
        showToast(error.message || "تعذر حفظ القاعدة.");
        return;
      }
      showToast("تم تحديث قيمة القاعدة بنجاح.");
      await loadModerationData();
      return;
    }

    const toggleBtn = e.target.closest("[data-toggle-rule]");
    if (toggleBtn) {
      const id = toggleBtn.getAttribute("data-toggle-rule");
      const current = toggleBtn.getAttribute("data-active") === "true";
      const { error } = await client
        .from("moderation_rules")
        .update({ is_active: !current, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) {
        showToast(error.message || "تعذر تغيير حالة القاعدة.");
        return;
      }
      showToast(!current ? "تم تفعيل القاعدة." : "تم تعطيل القاعدة.");
      await loadModerationData();
      return;
    }

    const delBtn = e.target.closest("[data-delete-rule]");
    if (delBtn) {
      const id = delBtn.getAttribute("data-delete-rule");
      const { error } = await client.from("moderation_rules").delete().eq("id", id);
      if (error) {
        showToast(error.message || "تعذر حذف القاعدة.");
        return;
      }
      showToast("تم حذف القاعدة.");
      await loadModerationData();
    }
  });

  byId("mod-add-rule-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) return;
    const ruleType = byId("mod-rule-type").value;
    const severity = byId("mod-rule-severity").value;
    const pattern = byId("mod-rule-pattern").value.trim();
    const description = byId("mod-rule-desc").value.trim();
    const isRegex = byId("mod-rule-regex").checked;
    if (!pattern) return;

    const { error } = await client.from("moderation_rules").insert({
      rule_key: `custom_${Date.now()}`,
      rule_type: ruleType,
      severity,
      pattern,
      description: description || null,
      is_regex: isRegex,
      is_active: true,
    });
    if (error) {
      showToast(error.message || "تعذر إضافة القاعدة.");
      return;
    }
    byId("mod-add-rule-form").reset();
    byId("mod-rule-regex").checked = true;
    showToast("تمت إضافة قاعدة الفلترة الجديدة بنجاح.");
    await loadModerationData();
  });

  document.addEventListener("spotly:admin-ready", loadModerationData);
  document.addEventListener("spotly:admin-refresh", loadModerationData);
})();
