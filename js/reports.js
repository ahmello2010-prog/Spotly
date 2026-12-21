/* ===== SPOTLY — Client-Side Place Reporting (localStorage) ===== */
(() => {
  const STORAGE_KEY = "wtp_place_reports_v1";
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

  function addReport(placeId, reason, placeName = "") {
    const id = String(placeId || "").trim();
    const cleanReason = String(reason || "").trim();
    if (!id || !REASONS.includes(cleanReason)) return null;

    const list = loadReports();
    const report = {
      placeId: id,
      reason: cleanReason,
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
    }, 3400);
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

  function openReportDialog({ placeId, placeName = "", onSubmitted = null } = {}) {
    if (typeof document === "undefined" || !document.body) return;
    const id = String(placeId || "").trim();
    if (!id) return;

    closeReportDialog();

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
        <p class="report-modal__hint">اختر سبب البلاغ لحفظه في المتصفح:</p>
        <div class="report-modal__reasons">
          ${REASONS.map(
            (reason) =>
              `<button type="button" class="report-reason-btn" data-report-reason="${escapeHtml(reason)}">${escapeHtml(reason)}</button>`,
          ).join("")}
        </div>
        <button type="button" class="report-modal__cancel" data-report-close>إلغاء</button>
      </div>
    `;

    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop || e.target.closest("[data-report-close]")) {
        closeReportDialog();
        return;
      }
      const btn = e.target.closest("[data-report-reason]");
      if (!btn) return;
      const reason = btn.getAttribute("data-report-reason");
      const result = addReport(id, reason, placeName);
      closeReportDialog();
      if (result) {
        showToast(
          result.hiddenNow
            ? "تم تسجيل البلاغ وإخفاء المكان من النتائج والخريطة حتى يتم مسح البلاغات."
            : "تم تسجيل البلاغ بنجاح — شكرًا لمساعدتك.",
        );
        if (typeof onSubmitted === "function") onSubmitted(result);
      }
    });

    activeKeyHandler = (e) => {
      if (e.key === "Escape") closeReportDialog();
    };
    document.addEventListener("keydown", activeKeyHandler);

    document.body.appendChild(backdrop);
    activeModal = backdrop;
    const firstBtn = backdrop.querySelector(".report-reason-btn");
    if (firstBtn) firstBtn.focus();
  }

  window.WTPReports = {
    STORAGE_KEY,
    HIDE_THRESHOLD,
    REASONS,
    loadReports,
    addReport,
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
