/* ===== SPOTLY — Hidden Reports Admin Page ===== */
(() => {
  const reportsApi = window.WTPReports;
  if (!reportsApi) return;

  const els = {
    statPlaces: document.getElementById("stat-places"),
    statTotal: document.getElementById("stat-total"),
    statHidden: document.getElementById("stat-hidden"),
    empty: document.getElementById("reports-empty"),
    groups: document.getElementById("reports-groups"),
  };

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function resolvePlaceName(group) {
    if (group.placeName && group.placeName !== group.placeId) return group.placeName;
    try {
      const favRaw = localStorage.getItem("wtp_favorite_places_v1");
      if (favRaw) {
        const map = JSON.parse(favRaw);
        if (map && map[group.placeId]?.name) return map[group.placeId].name;
      }
    } catch {
      // Ignore storage errors
    }
    return group.placeId;
  }

  function render() {
    const groups = reportsApi.getGroupedReports();
    const totalReports = groups.reduce((sum, g) => sum + g.count, 0);
    const hiddenCount = groups.filter((g) => g.hidden).length;

    els.statPlaces.textContent = String(groups.length);
    els.statTotal.textContent = String(totalReports);
    els.statHidden.textContent = String(hiddenCount);

    if (!groups.length) {
      els.empty.hidden = false;
      els.groups.innerHTML = "";
      return;
    }

    els.empty.hidden = true;
    els.groups.innerHTML = groups
      .map((group) => {
        const name = resolvePlaceName(group);
        const detailsUrl = `pages/place.html?id=${encodeURIComponent(group.placeId)}`;
        const countLabel =
          group.count === 1
            ? "بلاغ واحد"
            : group.count === 2
              ? "بلاغان"
              : `${group.count} بلاغات`;

        const itemsHtml = group.reports
          .map(
            (report) => `
              <li class="report-item">
                <span class="report-item__reason">${escapeHtml(report.reason)}</span>
                <time class="report-item__date" datetime="${escapeHtml(report.date)}" title="${escapeHtml(report.date)}">${escapeHtml(reportsApi.formatReportDate(report.date))}</time>
              </li>
            `,
          )
          .join("");

        return `
          <article class="report-group-card ${group.hidden ? "is-hidden-place" : ""}" data-report-group="${escapeHtml(group.placeId)}">
            <div class="report-group-card__head">
              <div class="report-group-card__info">
                <h2 class="report-group-card__title">
                  <a href="${escapeHtml(detailsUrl)}">${escapeHtml(name)}</a>
                </h2>
                <div class="report-group-card__meta">
                  <span class="report-group-card__id" dir="ltr">${escapeHtml(group.placeId)}</span>
                  <span class="report-group-card__count">${escapeHtml(countLabel)}</span>
                  ${
                    group.hidden
                      ? `<span class="report-status-note">مخفي من البحث والخريطة</span>`
                      : `<span class="report-status-note report-status-note--ok">لا يزال ظاهرًا</span>`
                  }
                </div>
              </div>
              <button type="button" class="clear-reports-btn" data-clear-place="${escapeHtml(group.placeId)}">
                مسح بلاغات هذا المكان
              </button>
            </div>
            <ul class="report-group-card__list">${itemsHtml}</ul>
          </article>
        `;
      })
      .join("");
  }

  els.groups.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-clear-place]");
    if (!btn) return;
    const placeId = btn.getAttribute("data-clear-place");
    const removed = reportsApi.clearReportsForPlace(placeId);
    if (removed > 0) {
      reportsApi.showToast("تم مسح بلاغات المكان وإعادته لنتائج البحث والخريطة.");
    }
    render();
  });

  window.addEventListener("storage", (e) => {
    if (e.key === reportsApi.STORAGE_KEY) render();
  });

  render();
})();
