/* ===== SPOTLY — Place Reporting (Supabase-synced + UX duplicate guard) ===== */
(() => {
  const STORAGE_KEY = "wtp_place_reports_v1";
  const COOLDOWN_KEY = "spotly_report_cooldown_v1";
  const COOLDOWN_MS = 24 * 60 * 60 * 1000;
  const HIDE_THRESHOLD = 2;
  const REASONS = [
    "المكان مش موجود",
    "العنوان غلط",
    "المكان قفل",
    "بيانات غلط",
  ];

  function loadReports() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item) =>
          item &&
          typeof item.placeId === "string" &&
          item.placeId.trim() &&
          typeof item.reason === "string" &&
          item.reason.trim() &&
          typeof item.date === "string" &&
          item.date.trim(),
      );
    } catch {
      return [];
    }
  }

  function saveReports(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.isArray(list) ? list : []));
    } catch {
      // Ignore storage quota errors
    }
  }

  function loadCooldowns() {
    try {
      const raw = localStorage.getItem(COOLDOWN_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveCooldowns(map) {
    try {
      localStorage.setItem(COOLDOWN_KEY, JSON.stringify(map || {}));
    } catch {
      // Ignore storage quota errors
    }
  }

  function isOnBrowserCooldown(placeId) {
    const id = String(placeId || "").trim();
    if (!id) return false;
    const map = loadCooldowns();
    const ts = Number(map[id] || 0);
    return ts > 0 && Date.now() - ts < COOLDOWN_MS;
  }

  function markBrowserCooldown(placeId) {
    const id = String(placeId || "").trim();
    if (!id) return;
    const map = loadCooldowns();
    map[id] = Date.now();
    // Cleanup entries older than 7 days
    const now = Date.now();
    for (const key of Object.keys(map)) {
      if (now - Number(map[key] || 0) > 7 * COOLDOWN_MS) delete map[key];
    }
    saveCooldowns(map);
  }

  function addReport(placeId, reason, placeName = "", details = "") {
    const id = String(placeId || "").trim();
    const cleanReason = String(reason || "").trim();
    if (!id || !REASONS.includes(cleanReason)) return null;

    const list = loadReports();
    const report = {
      placeId: id,
      reason: cleanReason,
      details: String(details || "").trim().slice(0, 500),
      date: new Date().toISOString(),
      placeName: placeName ? String(placeName).trim() : "",
    };
    list.push(report);
    saveReports(list);

    const count = list.filter((item) => item.placeId === id).length;
    return {
      report,
      count,
      hiddenNow: count >= HIDE_THRESHOLD,
    };
  }

  function getReportsForPlace(placeId) {
    const id = String(placeId || "").trim();
    if (!id) return [];
    return loadReports()
      .filter((item) => item.placeId === id)
      .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  }

  function getReportCount(placeId) {
    const id = String(placeId || "").trim();
    if (!id) return 0;
    return loadReports().reduce((acc, item) => (item.placeId === id ? acc + 1 : acc), 0);
  }

  function isHiddenByReports(placeId) {
    return getReportCount(placeId) >= HIDE_THRESHOLD;
  }

  function getHiddenPlaceIds() {
    const counts = new Map();
    for (const item of loadReports()) {
      counts.set(item.placeId, (counts.get(item.placeId) || 0) + 1);
    }
    const hidden = new Set();
    for (const [id, count] of counts.entries()) {
      if (count >= HIDE_THRESHOLD) hidden.add(id);
    }
    return hidden;
  }

  function getGroupedReports() {
    const groups = new Map();
    for (const item of loadReports()) {
      let group = groups.get(item.placeId);
      if (!group) {
        group = {
          placeId: item.placeId,
          placeName: item.placeName || "",
          reports: [],
          latestDate: item.date,
        };
        groups.set(item.placeId, group);
      }
      if (item.placeName && !group.placeName) {
        group.placeName = item.placeName;
      }
      if ((Date.parse(item.date) || 0) > (Date.parse(group.latestDate) || 0)) {
        group.latestDate = item.date;
      }
      group.reports.push(item);
    }

    return [...groups.values()]
      .map((group) => {
        const sortedReports = [...group.reports].sort(
          (a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0),
        );
        return {
          placeId: group.placeId,
          placeName: group.placeName || group.placeId,
          count: sortedReports.length,
          hidden: sortedReports.length >= HIDE_THRESHOLD,
          latestDate: sortedReports[0]?.date || group.latestDate,
          reports: sortedReports,
        };
      })
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return (Date.parse(b.latestDate) || 0) - (Date.parse(a.latestDate) || 0);
      });
  }

  function clearReportsForPlace(placeId) {
    const id = String(placeId || "").trim();
    if (!id) return 0;
    const before = loadReports();
    const after = before.filter((item) => item.placeId !== id);
    saveReports(after);
    return before.length - after.length;
  }

  function formatReportDate(isoDate) {
    const ms = Date.parse(isoDate);
    if (!Number.isFinite(ms)) return String(isoDate || "");
    try {
      return new Intl.DateTimeFormat("ar-EG", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(ms));
    } catch {
      return new Date(ms).toLocaleString("ar-EG");
    }
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  let toastTimer = null;
  function showToast(message) {
    if (typeof document === "undefined" || !document.body) return;
    let el = document.getElementById("wtp-report-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "wtp-report-toast";
      el.className = "report-toast";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.hidden = false;
    el.classList.add("is-visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove("is-visible");
      el.hidden = true;
    }, 3800);
  }

  let activeModal = null;
  let activeKeyHandler = null;

  function closeReportDialog() {
    if (activeModal) {
      activeModal.remove();
      activeModal = null;
    }
    if (activeKeyHandler && typeof document !== "undefined") {
      document.removeEventListener("keydown", activeKeyHandler);
      activeKeyHandler = null;
    }
  }

  function openReportDialog({
    placeId,
    placeName = "",
    placeCategory = "",
    placeAddress = "",
    onSubmitted = null,
  } = {}) {
    if (typeof document === "undefined" || !document.body) return;
    const id = String(placeId || "").trim();
    if (!id) return;

    closeReportDialog();

    const supa = window.SpotlySupabase;
    const usingSupabase = Boolean(supa?.isConfigured?.());
    const alreadyReportedRecently = isOnBrowserCooldown(id);

    const backdrop = document.createElement("div");
    backdrop.className = "report-modal-backdrop";
    backdrop.setAttribute("dir", "rtl");
    backdrop.innerHTML = `
      <div class="report-modal" role="dialog" aria-modal="true" aria-labelledby="report-modal-title">
        <div class="report-modal__head">
          <h2 class="report-modal__title" id="report-modal-title">الإبلاغ عن مشكلة</h2>
          <button type="button" class="report-modal__close" data-report-close aria-label="إغلاق">×</button>
        </div>
        ${placeName ? `<p class="report-modal__place">${escapeHtml(placeName)}</p>` : ""}
        ${
          alreadyReportedRecently
            ? `<p class="report-modal__hint" style="background:#fff4f6;color:#a51b4f;border:1px solid #f7bfd0;border-radius:10px;padding:10px 12px;font-weight:700;">لقد أرسلت بلاغًا عن هذا المكان من هذا المتصفح خلال آخر 24 ساعة. ننتظر مراجعة الإدارة للبلاغ السابق.</p>`
            : `<p class="report-modal__hint">${
                usingSupabase
                  ? "اختر سبب البلاغ وأضف أي تفاصيل تساعد الإدارة على المراجعة:"
                  : "ملاحظة: إعداد Supabase غير مكتمل حاليًا، لذلك سيُحفظ البلاغ محليًا في متصفحك فقط حتى يتم ربط قاعدة البيانات."
              }</p>`
        }
        <form id="wtp-report-form" class="report-modal__form" novalidate>
          <div class="report-modal__reasons" role="radiogroup" aria-label="سبب البلاغ">
            ${REASONS.map(
              (reason, idx) =>
                `<label class="report-reason-btn" style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                  <input type="radio" name="report_reason" value="${escapeHtml(reason)}" ${idx === 0 ? "checked" : ""} />
                  <span>${escapeHtml(reason)}</span>
                </label>`,
            ).join("")}
          </div>
          <label style="display:grid;gap:6px;margin-top:12px;font-size:0.88rem;font-weight:700;color:#14224a;">
            <span>تفاصيل إضافية (اختياري)</span>
            <textarea
              id="wtp-report-details"
              rows="3"
              maxlength="500"
              placeholder="مثال: المكان انتقل لشارع آخر، أو أغلق نهائيًا منذ فترة…"
              style="width:100%;border:1px solid #dce3e8;border-radius:10px;padding:10px 12px;font:600 0.9rem/1.5 var(--font, Cairo, sans-serif);color:#14224a;background:#f9fbfc;resize:vertical;"></textarea>
          </label>
          <p id="wtp-report-error" style="color:#a51b4f;font-size:0.82rem;font-weight:700;margin:8px 0 0;" hidden></p>
          <p style="font-size:0.76rem;color:#56647a;margin:10px 0 0;line-height:1.6;">
            حماية منع التكرار تعتمد على المتصفح وحساب محدود للطلبات؛ وهذا يساعد على تقليل البلاغات المكررة لكنه لا يمنع تمامًا الإبلاغ من جهاز أو متصفح آخر.
          </p>
          <div style="display:flex;gap:10px;margin-top:14px;">
            <button
              type="submit"
              id="wtp-report-submit"
              ${alreadyReportedRecently ? "disabled" : ""}
              style="flex:1;border:0;border-radius:10px;padding:11px 16px;background:#14224a;color:#fff;font:800 0.92rem var(--font, Cairo, sans-serif);cursor:${alreadyReportedRecently ? "not-allowed" : "pointer"};opacity:${alreadyReportedRecently ? "0.55" : "1"};">
              إرسال البلاغ
            </button>
            <button type="button" class="report-modal__cancel" style="margin-top:0;width:auto;padding:11px 16px;" data-report-close>إلغاء</button>
          </div>
        </form>
      </div>
    `;

    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop || e.target.closest("[data-report-close]")) {
        closeReportDialog();
      }
    });

    const form = backdrop.querySelector("#wtp-report-form");
    const errEl = backdrop.querySelector("#wtp-report-error");
    const submitBtn = backdrop.querySelector("#wtp-report-submit");

    form?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isOnBrowserCooldown(id)) {
        errEl.textContent = "لقد أرسلت بلاغًا عن هذا المكان خلال آخر 24 ساعة من هذا المتصفح.";
        errEl.hidden = false;
        return;
      }
      const checked = backdrop.querySelector("input[name='report_reason']:checked");
      const reason = checked?.value || "";
      const details = backdrop.querySelector("#wtp-report-details")?.value?.trim() || "";
      if (!REASONS.includes(reason)) {
        errEl.textContent = "اختر سبب البلاغ أولًا.";
        errEl.hidden = false;
        return;
      }

      errEl.hidden = true;
      submitBtn.disabled = true;
      submitBtn.textContent = "جاري الإرسال…";

      if (usingSupabase) {
        const res = await supa.submitReport({
          placeId: id,
          placeName,
          placeCategory,
          placeAddress,
          reason,
          details,
        });
        if (!res.ok) {
          if (res.code === "duplicate") markBrowserCooldown(id);
          errEl.textContent = res.message || "تعذر إرسال البلاغ.";
          errEl.hidden = false;
          submitBtn.disabled = false;
          submitBtn.textContent = "إرسال البلاغ";
          return;
        }
        markBrowserCooldown(id);
        closeReportDialog();
        showToast("تم إرسال البلاغ بنجاح لإدارة Spotly — شكرًا لمساعدتك.");
        if (typeof onSubmitted === "function") onSubmitted(res);
      } else {
        const result = addReport(id, reason, placeName, details);
        markBrowserCooldown(id);
        closeReportDialog();
        if (result) {
          showToast(
            result.hiddenNow
              ? "تم حفظ البلاغ محليًا وإخفاء المكان في هذا المتصفح فقط لحين ربط Supabase."
              : "تم حفظ البلاغ محليًا في متصفحك (بانتظار ربط Supabase للمزامنة).",
          );
          if (typeof onSubmitted === "function") onSubmitted(result);
        }
      }
    });

    activeKeyHandler = (e) => {
      if (e.key === "Escape") closeReportDialog();
    };
    document.addEventListener("keydown", activeKeyHandler);

    document.body.appendChild(backdrop);
    activeModal = backdrop;
    const firstInput = backdrop.querySelector("input[name='report_reason']");
    if (firstInput) firstInput.focus();
  }

  window.WTPReports = {
    STORAGE_KEY,
    COOLDOWN_KEY,
    HIDE_THRESHOLD,
    REASONS,
    loadReports,
    addReport,
    isOnBrowserCooldown,
    getReportsForPlace,
    getReportCount,
    isHiddenByReports,
    getHiddenPlaceIds,
    getGroupedReports,
    clearReportsForPlace,
    formatReportDate,
    openReportDialog,
    closeReportDialog,
    showToast,
  };
})();
