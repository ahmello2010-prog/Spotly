/* ===== SPOTLY — Admin Dashboard Logic (Supabase Auth + RLS) ===== */
(() => {
  const byId = (id) => document.getElementById(id);
  const supa = window.SpotlySupabase;
  const escapeHtml = (v) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  const sanitizeUrl = (u) => (supa?.sanitizeUrl ? supa.sanitizeUrl(u) : "");

  const STATUS_LABELS = {
    pending: { label: "قيد المراجعة", cls: "dash-pill--yellow" },
    reviewed: { label: "تمت مراجعتها", cls: "dash-pill--cyan" },
    dismissed: { label: "مرفوضة", cls: "dash-pill--navy" },
    archived: { label: "مؤرشفة", cls: "dash-pill--navy" },
    approved: { label: "مقبول", cls: "dash-pill--cyan" },
    rejected: { label: "مرفوض", cls: "dash-pill--pink" },
  };

  const state = {
    activeTab: "reports",
    reports: [],
    submissions: [],
    trashed: [],
    team: [],
    isOwnerAdmin: false,
    teamSchemaMissing: false,
    stats: { new_reports: 0, places_at_three_reports: 0, pending_submissions: 0, trashed_count: 0 },
    submissionMaps: new Map(),
  };

  function getCategoryLabel(cat) {
    const key = cat === "theatre" ? "theater" : cat;
    return window.WTPOverpass?.CATEGORY_META?.[key]?.label || key || "غير محدد";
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

  function getSubmissionTimeMs(sub) {
    const ms = Date.parse(sub?.created_at || "");
    return Number.isFinite(ms) ? ms : 0;
  }

  function sortSubmissions(list, sortOrder = "desc") {
    const dir = sortOrder === "asc" ? 1 : -1;
    return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
      const diff = getSubmissionTimeMs(a) - getSubmissionTimeMs(b);
      if (diff !== 0) return diff * dir;
      return String(a?.id ?? "").localeCompare(String(b?.id ?? "")) * dir;
    });
  }

  window.SpotlyDashboardHelpers = {
    getSubmissionTimeMs,
    sortSubmissions,
  };

  let toastTimer = null;
  function showToast(message) {
    const el = byId("dash-toast");
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
  }

  /* ---------- Modal Helper ---------- */
  let modalCleanup = null;
  function openModal({ title, description, confirmLabel = "تأكيد", confirmClass = "dash-btn--primary", extraHtml = "", onConfirm }) {
    const modal = byId("dash-modal");
    const errEl = byId("dash-modal-error");
    const confirmBtn = byId("dash-modal-confirm");
    const cancelBtn = byId("dash-modal-cancel");
    const closeBtn = byId("dash-modal-close");

    byId("dash-modal-title").textContent = title;
    byId("dash-modal-desc").textContent = description;
    byId("dash-modal-extra").innerHTML = extraHtml;
    errEl.hidden = true;
    errEl.textContent = "";
    confirmBtn.textContent = confirmLabel;
    confirmBtn.className = `dash-btn ${confirmClass}`;
    confirmBtn.disabled = false;

    const close = () => {
      modal.hidden = true;
      if (modalCleanup) { modalCleanup(); modalCleanup = null; }
    };

    const handleConfirm = async () => {
      errEl.hidden = true;
      confirmBtn.disabled = true;
      try {
        const res = await onConfirm(modal);
        if (res === false) {
          confirmBtn.disabled = false;
          return;
        }
        close();
      } catch (err) {
        errEl.textContent = err?.message || "حدث خطأ أثناء تنفيذ الإجراء.";
        errEl.hidden = false;
        confirmBtn.disabled = false;
      }
    };

    const handleKey = (e) => {
      if (e.key === "Escape") close();
    };

    const handleBackdrop = (e) => {
      if (e.target === modal) close();
    };

    confirmBtn.addEventListener("click", handleConfirm);
    cancelBtn.addEventListener("click", close);
    closeBtn.addEventListener("click", close);
    modal.addEventListener("click", handleBackdrop);
    document.addEventListener("keydown", handleKey);

    modalCleanup = () => {
      confirmBtn.removeEventListener("click", handleConfirm);
      cancelBtn.removeEventListener("click", close);
      closeBtn.removeEventListener("click", close);
      modal.removeEventListener("click", handleBackdrop);
      document.removeEventListener("keydown", handleKey);
    };

    modal.hidden = false;
  }

  /* ---------- Lightbox ---------- */
  const lightbox = byId("dash-lightbox");
  const lightboxImg = byId("dash-lightbox-img");
  function openLightbox(url) {
    const safe = sanitizeUrl(url);
    if (!safe) return;
    lightboxImg.src = safe;
    lightbox.hidden = false;
  }
  byId("dash-lightbox-close")?.addEventListener("click", () => { lightbox.hidden = true; });
  lightbox?.addEventListener("click", (e) => { if (e.target === lightbox) lightbox.hidden = true; });

  /* ---------- View Switching ---------- */
  function showGate(name) {
    byId("setup-notice").hidden = name !== "setup";
    byId("auth-loading").hidden = name !== "loading";
    byId("login-view").hidden = name !== "login";
    byId("dashboard-view").hidden = name !== "dashboard";
    byId("logout-btn").hidden = name !== "dashboard";
    byId("admin-email-badge").hidden = name !== "dashboard";
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll(".dash-tab").forEach((btn) => {
      const active = btn.getAttribute("data-tab") === tab;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    byId("panel-reports").hidden = tab !== "reports";
    byId("panel-submissions").hidden = tab !== "submissions";
    byId("panel-trash").hidden = tab !== "trash";
    if (byId("panel-push")) byId("panel-push").hidden = tab !== "push";
    if (byId("panel-moderation")) byId("panel-moderation").hidden = tab !== "moderation";
    if (byId("panel-support")) byId("panel-support").hidden = tab !== "support";
    if (byId("panel-team")) byId("panel-team").hidden = tab !== "team";

    if (tab === "submissions") {
      setTimeout(() => {
        for (const map of state.submissionMaps.values()) {
          map.invalidateSize();
        }
      }, 60);
    }

    document.dispatchEvent(new CustomEvent("spotly:tab-change", { detail: { tab } }));
  }

  document.querySelectorAll(".dash-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab")));
  });

  /* ---------- Render Stats ---------- */
  function renderStats() {
    byId("stat-new-reports").textContent = String(state.stats.new_reports ?? 0);
    byId("stat-three-reports").textContent = String(state.stats.places_at_three_reports ?? 0);
    byId("stat-pending-subs").textContent = String(state.stats.pending_submissions ?? 0);
    byId("stat-trashed").textContent = String(state.stats.trashed_count ?? 0);

    byId("badge-reports").textContent = String(state.stats.new_reports ?? 0);
    byId("badge-submissions").textContent = String(state.stats.pending_submissions ?? 0);
    byId("badge-trash").textContent = String(state.stats.trashed_count ?? 0);
    byId("empty-trash-btn").disabled = (state.trashed.length === 0);
  }

  /* ---------- Render Reports ---------- */
  function getTrashedIdSet() {
    return new Set(state.trashed.map((t) => t.place_id));
  }

  function renderReports() {
    const container = byId("reports-list");
    const statusFilter = byId("reports-status-filter").value;
    const query = byId("reports-search").value.trim().toLowerCase();
    const trashedIds = getTrashedIdSet();

    // Group reports by place_id
    const groups = new Map();
    for (const r of state.reports) {
      if (statusFilter === "pending" && r.status !== "pending") continue;
      if (statusFilter === "reviewed" && r.status !== "reviewed") continue;
      if (statusFilter === "dismissed" && r.status !== "dismissed") continue;
      if (statusFilter === "archived" && r.status !== "archived") continue;
      if (statusFilter === "alert3" && r.status !== "pending") continue;

      let g = groups.get(r.place_id);
      if (!g) {
        g = {
          placeId: r.place_id,
          placeName: r.place_name || r.place_id,
          placeCategory: r.place_category || "",
          placeAddress: r.place_address || "",
          reports: [],
          pendingCount: 0,
          latestDate: r.created_at,
        };
        groups.set(r.place_id, g);
      }
      if (r.status === "pending") g.pendingCount++;
      if ((Date.parse(r.created_at) || 0) > (Date.parse(g.latestDate) || 0)) g.latestDate = r.created_at;
      g.reports.push(r);
    }

    let list = [...groups.values()];
    if (statusFilter === "alert3") {
      list = list.filter((g) => g.pendingCount >= 3 && !trashedIds.has(g.placeId));
    }
    if (query) {
      list = list.filter((g) => {
        const hay = [
          g.placeName,
          g.placeId,
          g.placeCategory,
          g.placeAddress,
          ...g.reports.map((r) => `${r.reason} ${r.details || ""}`),
        ].join(" ").toLowerCase();
        return hay.includes(query);
      });
    }

    list.sort((a, b) => {
      if (b.pendingCount !== a.pendingCount) return b.pendingCount - a.pendingCount;
      if (b.reports.length !== a.reports.length) return b.reports.length - a.reports.length;
      return (Date.parse(b.latestDate) || 0) - (Date.parse(a.latestDate) || 0);
    });

    if (!list.length) {
      container.innerHTML = `<div class="dash-empty">لا توجد بلاغات مطابقة لخيارات البحث الحالية.</div>`;
      return;
    }

    container.innerHTML = list.map((g) => {
      const isAlert3 = g.pendingCount >= 3 || (statusFilter === "all" && g.reports.filter((r) => r.status === "pending").length >= 3);
      const isInTrash = trashedIds.has(g.placeId);
      const detailsUrl = `pages/place.html?id=${encodeURIComponent(g.placeId)}`;
      const hasActionable = g.reports.some((r) => r.status === "pending" || r.status === "reviewed");

      return `
        <article class="dash-card ${isAlert3 && !isInTrash ? "dash-card--alert" : ""}">
          <div class="dash-card__head">
            <div>
              <h2 class="dash-card__title">${escapeHtml(g.placeName)}</h2>
              <p class="dash-card__sub">
                معرّف المكان: <span dir="ltr">${escapeHtml(g.placeId)}</span>
                ${g.placeCategory ? ` · ${escapeHtml(getCategoryLabel(g.placeCategory))}` : ""}
                ${g.placeAddress ? ` · ${escapeHtml(g.placeAddress)}` : ""}
              </p>
            </div>
            <div class="dash-pill-row">
              <span class="dash-pill ${isAlert3 ? "dash-pill--danger" : "dash-pill--yellow"}">
                ${g.reports.length} ${g.reports.length === 1 ? "بلاغ" : "بلاغات"}
              </span>
              ${isInTrash ? `<span class="dash-pill dash-pill--navy">في سلة المهملات</span>` : ""}
            </div>
          </div>

          ${
            isAlert3 && !isInTrash
              ? `<div class="dash-alert-banner" role="alert">هذا المكان عليه 3 بلاغات أو أكثر ويجب مراجعته للحذف</div>`
              : ""
          }

          <ul class="dash-report-items">
            ${g.reports.map((r) => {
              const st = STATUS_LABELS[r.status] || { label: r.status, cls: "dash-pill--navy" };
              return `
                <li class="dash-report-item">
                  <div class="dash-report-item__top">
                    <span class="dash-report-item__reason">${escapeHtml(r.reason)}</span>
                    <div class="dash-pill-row">
                      <span class="dash-pill ${escapeHtml(st.cls)}">${escapeHtml(st.label)}</span>
                      <span class="dash-report-item__date">${escapeHtml(formatDateAr(r.created_at))}</span>
                    </div>
                  </div>
                  ${r.details ? `<p class="dash-report-item__details">${escapeHtml(r.details)}</p>` : ""}
                </li>
              `;
            }).join("")}
          </ul>

          <div class="dash-card__actions">
            <a class="dash-btn dash-btn--outline" href="${escapeHtml(detailsUrl)}" target="_blank" rel="noopener noreferrer">
              مراجعة المكان
            </a>
            ${
              !isInTrash
                ? `<button
                    type="button"
                    class="dash-btn dash-btn--danger"
                    data-trash-place="${escapeHtml(g.placeId)}"
                    data-place-name="${escapeHtml(g.placeName)}"
                    data-place-cat="${escapeHtml(g.placeCategory)}"
                    data-place-addr="${escapeHtml(g.placeAddress)}">
                    نقل إلى سلة المهملات
                  </button>`
                : ""
            }
            ${
              hasActionable && !isInTrash
                ? `<button
                    type="button"
                    class="dash-btn dash-btn--cyan"
                    data-dismiss-reports="${escapeHtml(g.placeId)}"
                    data-place-name="${escapeHtml(g.placeName)}">
                    رفض البلاغات والإبقاء على المكان
                  </button>`
                : ""
            }
          </div>
        </article>
      `;
    }).join("");
  }

  /* ---------- Render Submissions ---------- */
  function clearSubmissionMaps() {
    for (const m of state.submissionMaps.values()) {
      try { m.remove(); } catch {}
    }
    state.submissionMaps.clear();
  }

  function renderSubmissions() {
    clearSubmissionMaps();
    const container = byId("submissions-list");
    const statusFilter = byId("submissions-status-filter").value;
    const sortOrder = byId("submissions-sort-order")?.value === "asc" ? "asc" : "desc";
    const query = byId("submissions-search").value.trim().toLowerCase();

    const list = sortSubmissions(
      state.submissions.filter((s) => {
        if (statusFilter !== "all" && s.status !== statusFilter) return false;
        if (!query) return true;
        const hay = [
          s.name_ar,
          s.name_en,
          s.tracking_code,
          s.governorate_name,
          s.area_name,
          s.address,
          s.phone,
          s.submitter_display_name,
          s.submitter_username,
        ].filter(Boolean).join(" ").toLowerCase();
        return hay.includes(query);
      }),
      sortOrder,
    );

    if (!list.length) {
      container.innerHTML = `<div class="dash-empty">لا توجد طلبات إضافة مطابقة حاليًا.</div>`;
      return;
    }

    container.innerHTML = list.map((s) => {
      const st = STATUS_LABELS[s.status] || { label: s.status, cls: "dash-pill--yellow" };
      const photos = Array.isArray(s.images) ? s.images.map(sanitizeUrl).filter(Boolean) : [];
      const website = sanitizeUrl(s.website);
      const mapId = `sub-map-${s.id}`;

      const hasSubmitter = Boolean(s.submitted_by);
      const submitterUsername = s.submitter_username ? String(s.submitter_username).trim() : "";
      const submitterDisplayName =
        s.submitter_display_name ||
        (submitterUsername ? `@${submitterUsername}` : hasSubmitter ? "مستخدم Spotly" : "طلب بدون حساب");
      const resolvedAvatar = hasSubmitter
        ? sanitizeUrl(
            supa?.resolveProfileAvatar
              ? supa.resolveProfileAvatar({ username: submitterUsername, avatar_url: s.submitter_avatar_url })
              : s.submitter_avatar_url,
          )
        : "";
      const avatarInitial = escapeHtml(String(submitterDisplayName || "S").trim().charAt(0).toUpperCase() || "S");
      const approvedCount = Math.max(0, Number(s.submitter_approved_count || 0));
      const isAmbassadorEligible = hasSubmitter && approvedCount >= 20;
      const isAmbassadorSent = Boolean(s.ambassador_message_sent);
      const canSendAmbassador = isAmbassadorEligible && !isAmbassadorSent;
      const submitterProfileUrl = hasSubmitter ? `profile.html?user=${encodeURIComponent(s.submitted_by)}` : "";

      return `
        <article class="dash-card">
          <div class="dash-card__head">
            <div>
              <h2 class="dash-card__title">${escapeHtml(s.name_ar)}</h2>
              <p class="dash-card__sub">
                ${s.name_en ? `<span dir="ltr">${escapeHtml(s.name_en)}</span> · ` : ""}
                رقم التتبع: <strong dir="ltr">${escapeHtml(s.tracking_code)}</strong>
              </p>
            </div>
            <div class="dash-pill-row">
              <span class="dash-pill dash-pill--navy">${escapeHtml(getCategoryLabel(s.category))}</span>
              <span class="dash-pill ${escapeHtml(st.cls)}">${escapeHtml(st.label)}</span>
            </div>
          </div>

          <div class="dash-submitter-bar">
            <div class="dash-submitter-bar__user">
              ${
                resolvedAvatar
                  ? `<img class="dash-submitter-bar__avatar" src="${escapeHtml(resolvedAvatar)}" alt="${escapeHtml(submitterDisplayName)}" width="42" height="42" loading="lazy" />`
                  : `<span class="dash-submitter-bar__avatar dash-submitter-bar__avatar--fallback" aria-hidden="true">${avatarInitial}</span>`
              }
              <div class="dash-submitter-bar__meta">
                <div class="dash-submitter-bar__name-row">
                  ${
                    submitterProfileUrl
                      ? `<a class="dash-submitter-bar__name" href="${escapeHtml(submitterProfileUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(submitterDisplayName)}</a>`
                      : `<strong class="dash-submitter-bar__name">${escapeHtml(submitterDisplayName)}</strong>`
                  }
                  ${submitterUsername ? `<span class="dash-pill dash-pill--navy" dir="ltr">@${escapeHtml(submitterUsername)}</span>` : ""}
                </div>
                <span class="dash-submitter-bar__hint">حساب صاحب الطلب</span>
              </div>
            </div>
            <div class="dash-submitter-bar__reward">
              <span class="dash-submitter-counter ${isAmbassadorEligible ? "is-ready" : ""}" title="عداد الأماكن المقبولة لهذا المستخدم">
                الأماكن المقبولة: <strong>${approvedCount}</strong> / 20
              </span>
              <button
                type="button"
                class="dash-btn ${canSendAmbassador ? "dash-btn--yellow" : isAmbassadorSent ? "dash-btn--cyan" : "dash-btn--outline"} dash-ambassador-btn"
                ${hasSubmitter ? `data-send-ambassador-msg="${escapeHtml(s.submitted_by)}"` : ""}
                data-submitter-name="${escapeHtml(submitterDisplayName)}"
                ${canSendAmbassador ? "" : "disabled"}
                title="${escapeHtml(
                  isAmbassadorSent
                    ? "تم إرسال رسالة سفير Spotly لهذا المستخدم إلى الدعم الفني"
                    : isAmbassadorEligible
                      ? "اضغط لإرسال رسالة تهنئة سفير Spotly إلى رسائل الدعم الفني"
                      : "يُفعّل هذا الزر تلقائيًا عند إتمام 20 مكانًا مقبولًا لهذا المستخدم",
                )}">
                ${
                  isAmbassadorSent
                    ? "تم إرسال رسالة السفير ✓"
                    : isAmbassadorEligible
                      ? "إرسال رسالة سفير Spotly"
                      : "مكافأة السفير (20 مكان)"
                }
              </button>
            </div>
          </div>

          <div class="dash-info-grid">
            <div class="dash-info-cell"><span>المحافظة والمنطقة</span><strong>${escapeHtml(s.governorate_name)} — ${escapeHtml(s.area_name)}</strong></div>
            <div class="dash-info-cell"><span>العنوان</span><strong>${escapeHtml(s.address)}</strong></div>
            <div class="dash-info-cell"><span>الهاتف</span>${s.phone && s.phone !== "-" ? `<strong dir="ltr">${escapeHtml(s.phone)}</strong>` : "<strong>غير متوفر</strong>"}</div>
            <div class="dash-info-cell"><span>مواعيد العمل</span><strong>${escapeHtml(s.opening_hours || "غير محددة")}</strong></div>
            <div class="dash-info-cell"><span>الموقع الإلكتروني</span><strong>${website ? `<a href="${escapeHtml(website)}" target="_blank" rel="noopener noreferrer" dir="ltr" style="color:#087a90;">فتح الرابط</a>` : "غير متوفر"}</strong></div>
            <div class="dash-info-cell"><span>تاريخ الإرسال</span><strong>${escapeHtml(formatDateAr(s.created_at))}</strong></div>
            <div class="dash-info-cell"><span>الإحداثيات</span><strong dir="ltr">${Number(s.lat).toFixed(5)}, ${Number(s.lng).toFixed(5)}</strong></div>
            ${s.reviewed_at ? `<div class="dash-info-cell"><span>تاريخ المراجعة</span><strong>${escapeHtml(formatDateAr(s.reviewed_at))}</strong></div>` : ""}
          </div>

          ${
            s.rejection_reason
              ? `<div class="dash-alert-banner" style="font-weight:700;">سبب الرفض: ${escapeHtml(s.rejection_reason)}</div>`
              : ""
          }
          ${
            s.admin_note
              ? `<div class="dash-info-cell" style="background:#eefbfe;border-color:#a8e8f3;"><span>ملاحظة الإدارة للمستخدم</span><strong>${escapeHtml(s.admin_note)}</strong></div>`
              : ""
          }

          ${
            photos.length
              ? `<div class="dash-photos">
                  ${photos.map((url, idx) => `<button type="button" class="dash-photo-btn" data-lightbox="${escapeHtml(url)}" aria-label="عرض الصورة ${idx + 1}"><img src="${escapeHtml(url)}" alt="صورة ${idx + 1}" loading="lazy"></button>`).join("")}
                </div>`
              : ""
          }

          <div class="dash-mini-map" id="${escapeHtml(mapId)}" data-lat="${escapeHtml(s.lat)}" data-lng="${escapeHtml(s.lng)}" data-sub-id="${escapeHtml(s.id)}"></div>

          <div class="dash-card__actions">
            ${
              s.status === "pending"
                ? `<button type="button" class="dash-btn dash-btn--cyan" data-approve-sub="${escapeHtml(s.id)}" data-sub-name="${escapeHtml(s.name_ar)}">قبول الطلب ونشره</button>
                   <button type="button" class="dash-btn dash-btn--pink" data-reject-sub="${escapeHtml(s.id)}" data-sub-name="${escapeHtml(s.name_ar)}">رفض الطلب</button>`
                : s.published_place_id
                  ? `<a class="dash-btn dash-btn--outline" href="${escapeHtml(`pages/place.html?id=${encodeURIComponent(s.published_place_id)}`)}" target="_blank" rel="noopener noreferrer">عرض المكان المنشور</a>`
                  : ""
            }
          </div>
        </article>
      `;
    }).join("");

    // Initialize Leaflet maps
    if (window.L) {
      container.querySelectorAll(".dash-mini-map").forEach((el) => {
        const lat = Number(el.getAttribute("data-lat"));
        const lng = Number(el.getAttribute("data-lng"));
        const id = el.getAttribute("data-sub-id");
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
        const m = L.map(el, { scrollWheelZoom: false }).setView([lat, lng], 15);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; OpenStreetMap",
        }).addTo(m);
        L.marker([lat, lng]).addTo(m);
        state.submissionMaps.set(id, m);
      });
    }
  }

  /* ---------- Render Trash ---------- */
  function renderTrash() {
    const container = byId("trash-list");
    if (!state.trashed.length) {
      container.innerHTML = `<div class="dash-empty">سلة المهملات فارغة حاليًا.</div>`;
      return;
    }

    container.innerHTML = state.trashed.map((t) => `
      <article class="dash-card">
        <div class="dash-card__head">
          <div>
            <h2 class="dash-card__title">${escapeHtml(t.place_name || t.place_id)}</h2>
            <p class="dash-card__sub">
              معرّف المكان: <span dir="ltr">${escapeHtml(t.place_id)}</span>
            </p>
          </div>
          <div class="dash-pill-row">
            <span class="dash-pill dash-pill--navy">${escapeHtml(getCategoryLabel(t.place_category))}</span>
            <span class="dash-pill dash-pill--pink">${Number(t.report_count || 0)} بلاغات</span>
          </div>
        </div>

        <div class="dash-info-grid">
          <div class="dash-info-cell"><span>العنوان</span><strong>${escapeHtml(t.place_address || "غير متوفر")}</strong></div>
          <div class="dash-info-cell"><span>سبب الحذف</span><strong>${escapeHtml(t.reason || "مراجعة بلاغات المستخدمين")}</strong></div>
          <div class="dash-info-cell"><span>تاريخ النقل للسلة</span><strong>${escapeHtml(formatDateAr(t.trashed_at))}</strong></div>
        </div>

        <div class="dash-card__actions">
          <button type="button" class="dash-btn dash-btn--cyan" data-restore-place="${escapeHtml(t.place_id)}" data-place-name="${escapeHtml(t.place_name || t.place_id)}">
            استعادة المكان
          </button>
          <button type="button" class="dash-btn dash-btn--danger" data-delete-place="${escapeHtml(t.place_id)}" data-place-name="${escapeHtml(t.place_name || t.place_id)}">
            حذف نهائي
          </button>
        </div>
      </article>
    `).join("");
  }

  /* ---------- Render & Load Admin/Support Team ---------- */
  function setTeamFeedback(msg = "", type = "error") {
    const el = byId("team-feedback");
    if (!el) return;
    if (!msg) {
      el.hidden = true;
      el.textContent = "";
      return;
    }
    el.hidden = false;
    el.className = `dash-team-feedback dash-team-feedback--${type}`;
    el.textContent = msg;
  }

  async function loadTeamData() {
    state.teamSchemaMissing = false;
    try {
      const isOwner = supa.checkIsOwnerAdmin ? await supa.checkIsOwnerAdmin() : false;
      state.isOwnerAdmin = Boolean(isOwner);
      if (!state.isOwnerAdmin) {
        state.team = [];
        return;
      }
      const members = supa.adminListSupportTeam ? await supa.adminListSupportTeam() : [];
      state.team = Array.isArray(members) ? members : [];
    } catch (err) {
      const msg = String(err?.message || "");
      if (/admin_list_support_team|is_owner_admin|PGRST202|does not exist/i.test(msg)) {
        state.teamSchemaMissing = true;
        state.team = [];
      } else if (/ليس لك صلاحية الوصول|Unauthorized|42501/i.test(msg)) {
        state.isOwnerAdmin = false;
        state.team = [];
      } else {
        throw err;
      }
    }
  }

  function renderTeam() {
    const badgeEl = byId("badge-team");
    if (badgeEl) {
      badgeEl.hidden = !state.isOwnerAdmin;
      badgeEl.textContent = String(state.team.length || 0);
    }

    const missingEl = byId("team-schema-missing");
    const contentEl = byId("team-content");
    if (missingEl) missingEl.hidden = !state.teamSchemaMissing;
    if (contentEl) contentEl.hidden = state.teamSchemaMissing;
    if (state.teamSchemaMissing) return;

    const noAccessEl = byId("team-no-access");
    const ownerWrapEl = byId("team-owner-wrap");
    if (noAccessEl) noAccessEl.hidden = state.isOwnerAdmin;
    if (ownerWrapEl) ownerWrapEl.hidden = !state.isOwnerAdmin;

    if (!state.isOwnerAdmin) return;

    const container = byId("team-list");
    if (!container) return;

    if (!state.team.length) {
      container.innerHTML = `<div class="dash-empty">لا توجد حسابات إدارة أو دعم فني مسجلة بعد.</div>`;
      return;
    }

    container.innerHTML = state.team
      .map((m) => {
        const num = Number(m.admin_number || 0);
        const isOwner = m.role === "owner" || num === 1;
        const uname = m.admin_username || (num ? `spotlyadmin${num}` : "spotlyadmin");
        const avatar =
          (supa?.resolveProfileAvatar
            ? supa.resolveProfileAvatar({ username: uname, avatar_url: m.avatar_url })
            : "") || supa?.OFFICIAL_ADMIN_AVATAR || "/assets/aistudio/WhatsApp_Image_2026-12-28_at_2.50.11_PM_7ccceb57.jpeg";
        const displayName = m.display_name || (isOwner ? "إدارة Spotly" : "دعم Spotly");
        const roleLabel = isOwner ? "الأدمن الرئيسي" : `موظف / دعم فني #${num || "?"}`;
        const roleCls = isOwner ? "dash-pill--yellow" : "dash-pill--cyan";
        const profileHref = `profile.html?user=${encodeURIComponent(m.user_id)}`;

        return `
          <article class="dash-card">
            <div class="dash-team-member">
              <div class="dash-team-member__info">
                <img class="dash-team-member__avatar" src="${escapeHtml(avatar)}" alt="${escapeHtml(displayName)}" width="52" height="52" />
                <div class="dash-team-member__meta">
                  <div class="dash-team-member__name-row">
                    <strong>${escapeHtml(displayName)}</strong>
                    <span class="dash-pill dash-pill--navy" dir="ltr">@${escapeHtml(uname)}</span>
                    <span class="dash-pill ${roleCls}">${escapeHtml(roleLabel)}</span>
                  </div>
                  <p class="dash-team-member__email" dir="ltr">${escapeHtml(m.email || "")}</p>
                </div>
              </div>
              <div class="dash-team-member__actions">
                <a class="dash-btn dash-btn--outline" href="${escapeHtml(profileHref)}" target="_blank" rel="noopener noreferrer">
                  عرض البروفايل
                </a>
                ${
                  state.isOwnerAdmin && !isOwner
                    ? `<button
                        type="button"
                        class="dash-btn dash-btn--danger"
                        data-remove-support="${escapeHtml(m.user_id)}"
                        data-support-username="${escapeHtml(uname)}"
                        data-support-email="${escapeHtml(m.email || "")}">
                        حذف الحساب
                      </button>`
                    : ""
                }
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  /* ---------- Load All Data ---------- */
  async function refreshAll() {
    const btn = byId("refresh-all-btn");
    btn.disabled = true;
    btn.textContent = "جاري التحديث…";
    try {
      const [stats, reports, submissions, trashed] = await Promise.all([
        supa.adminGetDashboardStats(),
        supa.adminGetReports(),
        supa.adminGetSubmissions(),
        supa.adminGetTrashedPlaces(),
        loadTeamData(),
      ]);
      state.stats = stats || state.stats;
      state.reports = reports || [];
      state.submissions = submissions || [];
      state.trashed = trashed || [];
      renderStats();
      renderReports();
      renderSubmissions();
      renderTrash();
      renderTeam();
      document.dispatchEvent(new CustomEvent("spotly:admin-refresh"));
    } catch (err) {
      showToast(err?.message || "تعذر تحميل بيانات لوحة التحكم.");
    } finally {
      btn.disabled = false;
      btn.textContent = "تحديث البيانات";
    }
  }

  /* ---------- Events ---------- */
  byId("refresh-all-btn")?.addEventListener("click", refreshAll);
  byId("reports-search")?.addEventListener("input", renderReports);
  byId("reports-status-filter")?.addEventListener("change", renderReports);
  byId("submissions-search")?.addEventListener("input", renderSubmissions);
  byId("submissions-status-filter")?.addEventListener("change", renderSubmissions);
  byId("submissions-sort-order")?.addEventListener("change", renderSubmissions);

  byId("reports-list")?.addEventListener("click", (e) => {
    const trashBtn = e.target.closest("[data-trash-place]");
    if (trashBtn) {
      const placeId = trashBtn.getAttribute("data-trash-place");
      const placeName = trashBtn.getAttribute("data-place-name") || placeId;
      const placeCategory = trashBtn.getAttribute("data-place-cat") || "";
      const placeAddress = trashBtn.getAttribute("data-place-addr") || "";
      openModal({
        title: "نقل المكان إلى سلة المهملات",
        description: `سيختفي مكان «${placeName}» فورًا من نتائج البحث والخريطة والترشيحات والرابط المباشر لجميع المستخدمين، ويمكنك استعادته لاحقًا من السلة.`,
        confirmLabel: "نقل إلى السلة",
        confirmClass: "dash-btn--danger",
        extraHtml: `
          <label class="dash-field">
            <span>سبب الحذف</span>
            <textarea id="modal-trash-reason" placeholder="مثال: وصل إلى 3 بلاغات وتبين إغلاق المكان نهائيًا…"></textarea>
          </label>
        `,
        onConfirm: async (modal) => {
          const reason = modal.querySelector("#modal-trash-reason")?.value?.trim() || "مراجعة بلاغات المستخدمين";
          await supa.adminTrashPlace({ placeId, placeName, placeCategory, placeAddress, reason });
          showToast("تم نقل المكان إلى سلة المهملات وإخفاؤه عن جميع المستخدمين.");
          await refreshAll();
        },
      });
      return;
    }

    const dismissBtn = e.target.closest("[data-dismiss-reports]");
    if (dismissBtn) {
      const placeId = dismissBtn.getAttribute("data-dismiss-reports");
      const placeName = dismissBtn.getAttribute("data-place-name") || placeId;
      openModal({
        title: "رفض البلاغات والإبقاء على المكان",
        description: `سيتم رفض البلاغات النشطة عن «${placeName}» وسيظل المكان ظاهرًا لجميع المستخدمين.`,
        confirmLabel: "رفض البلاغات",
        confirmClass: "dash-btn--cyan",
        extraHtml: `
          <label class="dash-field">
            <span>ملاحظة داخلية (اختياري)</span>
            <textarea id="modal-dismiss-note" placeholder="سبب رفض البلاغات…"></textarea>
          </label>
        `,
        onConfirm: async (modal) => {
          const note = modal.querySelector("#modal-dismiss-note")?.value?.trim() || "";
          await supa.adminDismissReportsForPlace(placeId, note);
          showToast("تم رفض البلاغات والإبقاء على المكان.");
          await refreshAll();
        },
      });
    }
  });

  byId("submissions-list")?.addEventListener("click", async (e) => {
    const imgBtn = e.target.closest("[data-lightbox]");
    if (imgBtn) {
      openLightbox(imgBtn.getAttribute("data-lightbox"));
      return;
    }

    const ambBtn = e.target.closest("[data-send-ambassador-msg]");
    if (ambBtn && !ambBtn.disabled) {
      const userId = ambBtn.getAttribute("data-send-ambassador-msg");
      if (!userId) return;
      const origText = ambBtn.textContent;
      ambBtn.disabled = true;
      ambBtn.textContent = "جاري الإرسال…";
      try {
        const res = await supa.adminSendAmbassadorSupportMessage(userId);
        if (res && res.ok === false) {
          throw new Error(res.message || "تعذر إرسال رسالة سفير Spotly.");
        }
        state.submissions = state.submissions.map((item) =>
          item.submitted_by === userId ? { ...item, ambassador_message_sent: true } : item,
        );
        renderSubmissions();
        document.dispatchEvent(new CustomEvent("spotly:admin-refresh"));
        showToast(res?.message || "تم إرسال رسالة سفير Spotly إلى الدعم الفني للمستخدم بنجاح.");
      } catch (err) {
        ambBtn.disabled = false;
        ambBtn.textContent = origText;
        showToast(err?.message || "تعذر إرسال رسالة سفير Spotly.");
      }
      return;
    }

    const approveBtn = e.target.closest("[data-approve-sub]");
    if (approveBtn) {
      const id = approveBtn.getAttribute("data-approve-sub");
      const name = approveBtn.getAttribute("data-sub-name") || "";
      openModal({
        title: "قبول الطلب ونشر المكان",
        description: `سيتم نشر «${name}» في دليل Spotly ليظهر فورًا في البحث والخريطة لجميع المستخدمين.`,
        confirmLabel: "تأكيد القبول والنشر",
        confirmClass: "dash-btn--cyan",
        extraHtml: `
          <label class="dash-field">
            <span>ملاحظة للمستخدم (اختياري)</span>
            <textarea id="modal-approve-note" placeholder="مثال: شكرًا لمشاركتك! تمت إضافة المكان بنجاح."></textarea>
          </label>
        `,
        onConfirm: async (modal) => {
          const note = modal.querySelector("#modal-approve-note")?.value?.trim() || "";
          const res = await supa.adminApproveSubmission(id, note);
          if (res && res.ok === false) throw new Error(res.message || "تمت مراجعة هذا الطلب مسبقًا.");
          showToast("تم قبول الطلب ونشر المكان في الدليل بنجاح!");
          await refreshAll();
        },
      });
      return;
    }

    const rejectBtn = e.target.closest("[data-reject-sub]");
    if (rejectBtn) {
      const id = rejectBtn.getAttribute("data-reject-sub");
      const name = rejectBtn.getAttribute("data-sub-name") || "";
      openModal({
        title: "رفض طلب إضافة المكان",
        description: `اكتب سبب رفض طلب «${name}» — سيظهر هذا السبب للمستخدم عند متابعة طلبه برقم التتبع.`,
        confirmLabel: "تأكيد الرفض",
        confirmClass: "dash-btn--pink",
        extraHtml: `
          <label class="dash-field">
            <span>سبب الرفض (مطلوب)</span>
            <textarea id="modal-reject-reason" required placeholder="مثال: الصور غير واضحة أو الموقع على الخريطة غير دقيق…"></textarea>
          </label>
        `,
        onConfirm: async (modal) => {
          const reason = modal.querySelector("#modal-reject-reason")?.value?.trim() || "";
          if (!reason) throw new Error("يرجى كتابة سبب الرفض أولًا.");
          const res = await supa.adminRejectSubmission(id, reason);
          if (res && res.ok === false) throw new Error(res.message || "تعذر رفض الطلب.");
          showToast("تم رفض الطلب وحفظ سبب الرفض للمستخدم.");
          await refreshAll();
        },
      });
    }
  });

  byId("trash-list")?.addEventListener("click", (e) => {
    const restoreBtn = e.target.closest("[data-restore-place]");
    if (restoreBtn) {
      const placeId = restoreBtn.getAttribute("data-restore-place");
      const placeName = restoreBtn.getAttribute("data-place-name") || placeId;
      openModal({
        title: "استعادة المكان",
        description: `سيعود «${placeName}» للظهور في البحث والخريطة والرابط المباشر، وسيتم أرشفة البلاغات التي أدت لحذفه حتى لا يُخفى مجددًا فورًا.`,
        confirmLabel: "استعادة الآن",
        confirmClass: "dash-btn--cyan",
        onConfirm: async () => {
          await supa.adminRestorePlace(placeId);
          showToast("تمت استعادة المكان وأرشفة البلاغات السابقة.");
          await refreshAll();
        },
      });
      return;
    }

    const delBtn = e.target.closest("[data-delete-place]");
    if (delBtn) {
      const placeId = delBtn.getAttribute("data-delete-place");
      const placeName = delBtn.getAttribute("data-place-name") || placeId;
      openModal({
        title: "تأكيد الحذف النهائي",
        description: `هل أنت متأكد من الحذف النهائي لمكان «${placeName}»؟ لا يمكن التراجع عن هذا الإجراء.`,
        confirmLabel: "نعم، حذف نهائي",
        confirmClass: "dash-btn--danger",
        onConfirm: async () => {
          await supa.adminPermanentDeletePlace(placeId);
          showToast("تم حذف المكان نهائيًا.");
          await refreshAll();
        },
      });
    }
  });

  byId("empty-trash-btn")?.addEventListener("click", () => {
    if (!state.trashed.length) return;
    openModal({
      title: "حذف جميع الأماكن الموجودة في سلة المهملات",
      description: `سيتم الحذف النهائي لجميع الأماكن الموجودة حاليًا في سلة المهملات (${state.trashed.length} مكان). لا يمكن التراجع عن هذا الإجراء.`,
      confirmLabel: "نعم، إفراغ السلة نهائيًا",
      confirmClass: "dash-btn--danger",
      onConfirm: async () => {
        const res = await supa.adminEmptyTrash();
        showToast(`تم حذف ${res?.deleted_count ?? 0} مكان نهائيًا من سلة المهملات.`);
        await refreshAll();
      },
    });
  });

  /* ---------- Team Management Events ---------- */
  byId("team-add-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    setTeamFeedback("");
    const email = byId("team-email")?.value?.trim() || "";
    const displayName = byId("team-display-name")?.value?.trim() || "";
    const password = byId("team-password")?.value || "";
    const btn = byId("team-add-submit");

    if (!email) {
      setTeamFeedback("أدخل البريد الإلكتروني لحساب الدعم الفني.");
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = "جاري الإضافة…";
    }

    try {
      const res = await supa.adminAddSupportMember({ email, displayName, password });
      if (!res || res.ok === false) {
        setTeamFeedback(res?.message || "تعذر إضافة الموظف الجديد.");
        return;
      }
      byId("team-add-form")?.reset();
      setTeamFeedback(res.message || "تمت إضافة الموظف بنجاح.", "success");
      showToast(res.message || "تمت إضافة الموظف بنجاح.");
      await refreshAll();
    } catch (err) {
      setTeamFeedback(err?.message || "حدث خطأ أثناء إضافة الموظف الجديد.");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "+ إضافة موظف جديد";
      }
    }
  });

  byId("team-list")?.addEventListener("click", (e) => {
    const removeBtn = e.target.closest("[data-remove-support]");
    if (!removeBtn) return;
    const userId = removeBtn.getAttribute("data-remove-support");
    const uname = removeBtn.getAttribute("data-support-username") || "spotlyadmin";
    const email = removeBtn.getAttribute("data-support-email") || "";
    openModal({
      title: "حذف حساب الموظف",
      description: `سيتم سحب جميع صلاحيات الإدارة والدعم واسم المستخدم @${uname} من (${email}) فورًا.`,
      confirmLabel: "تأكيد الحذف",
      confirmClass: "dash-btn--danger",
      extraHtml: `
        <label class="dash-modal-check">
          <input type="checkbox" id="modal-delete-auth-user" checked />
          <span>حذف الحساب نهائيًا من نظام المستخدمين أيضًا (وليس سحب صلاحية الداشبورد فقط)</span>
        </label>
      `,
      onConfirm: async (modal) => {
        const deleteAuth = Boolean(modal.querySelector("#modal-delete-auth-user")?.checked);
        const res = await supa.adminRemoveSupportMember(userId, deleteAuth);
        if (!res || res.ok === false) throw new Error(res?.message || "تعذر حذف الحساب.");
        showToast(res.message || "تم حذف حساب الموظف بنجاح.");
        await refreshAll();
      },
    });
  });

  /* ---------- Auth Events ---------- */
  byId("login-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = byId("login-email").value.trim();
    const password = byId("login-password").value;
    const errEl = byId("login-error");
    const btn = byId("login-submit-btn");

    errEl.hidden = true;
    btn.disabled = true;
    btn.textContent = "جاري التحقق…";
    try {
      const res = await supa.signInAdmin(email, password);
      byId("admin-email-badge").textContent = res?.user?.email || email;
      showGate("dashboard");
      await refreshAll();
      document.dispatchEvent(new CustomEvent("spotly:admin-ready"));
    } catch (err) {
      errEl.textContent = err?.message || "بيانات الدخول غير صحيحة أو الحساب ليس أدمن.";
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = "دخول لوحة التحكم";
    }
  });

  byId("logout-btn")?.addEventListener("click", async () => {
    try {
      await supa.signOutAdmin();
    } finally {
      byId("login-password").value = "";
      window.location.replace("index.html");
    }
  });

  /* ---------- Init ---------- */
  async function init() {
    if (!supa?.isConfigured?.()) {
      showGate("setup");
      return;
    }
    try {
      const session = await supa.getSession();
      if (session) {
        const isAdmin = await supa.checkIsAdmin();
        if (isAdmin) {
          byId("admin-email-badge").textContent = session.user?.email || "Admin";
          showGate("dashboard");
          await refreshAll();
          document.dispatchEvent(new CustomEvent("spotly:admin-ready"));
          return;
        }
        await supa.signOutAdmin();
      }
    } catch {
      // Fallback to login view
    }
    showGate("login");
  }

  init();
})();
