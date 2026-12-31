/* ===== SPOTLY — First-Signup Official Page Follow Notification ===== */
(() => {
  const OFFICIAL_PROFILE_URL = "profile.html?u=spotlyadmin1";
  const BANNER_WRAP_ID = "sp-official-follow-wrap";

  let activeWrap = null;
  let shownForUserId = null;

  function renderBanner(userId) {
    if (!userId || shownForUserId === userId || document.getElementById(BANNER_WRAP_ID)) {
      return;
    }
    shownForUserId = userId;

    const wrap = document.createElement("div");
    wrap.id = BANNER_WRAP_ID;
    wrap.className = "sp-official-follow-wrap";
    wrap.setAttribute("role", "region");
    wrap.setAttribute("aria-label", "إشعار اهتم بصفحة Spotly الرسمية");

    const banner = document.createElement("div");
    banner.className = "sp-official-follow-banner";
    banner.setAttribute("role", "status");

    const link = document.createElement("a");
    link.className = "sp-official-follow-banner__link";
    link.href = OFFICIAL_PROFILE_URL;
    link.innerHTML = `
      <span class="sp-official-follow-banner__mark" aria-hidden="true">
        <img src="img/spotly-mark.svg" alt="" width="26" height="26" />
      </span>
      <span class="sp-official-follow-banner__copy">
        <span class="sp-official-follow-banner__title">اهتم بصفحة Spotly الرسمية</span>
        <span class="sp-official-follow-banner__sub">اضغط هنا لفتح الحساب الرسمي ومتابعة كل جديد</span>
      </span>
      <span class="sp-official-follow-banner__cta">عرض الصفحة ←</span>
    `;

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.id = "sp-official-follow-close";
    closeBtn.className = "sp-official-follow-banner__close";
    closeBtn.setAttribute("aria-label", "إغلاق الإشعار");
    closeBtn.textContent = "×";

    let dismissed = false;
    const finalizeDismiss = () => {
      if (wrap.parentNode) {
        wrap.parentNode.removeChild(wrap);
      }
      if (activeWrap === wrap) {
        activeWrap = null;
      }
    };

    closeBtn.addEventListener("click", () => {
      if (dismissed) return;
      dismissed = true;
      closeBtn.disabled = true;
      window.SpotlyAuth?.dismissOfficialFollowBanner?.(userId);
      banner.classList.add("is-dismissing");
      banner.addEventListener("animationend", finalizeDismiss, { once: true });
      setTimeout(finalizeDismiss, 750);
    });

    banner.appendChild(link);
    banner.appendChild(closeBtn);
    wrap.appendChild(banner);
    document.body.appendChild(wrap);
    activeWrap = wrap;
  }

  function evaluateBannerVisibility(st) {
    const auth = window.SpotlyAuth;
    if (!auth || !st?.isAuthenticated || !st.user?.id) {
      return;
    }
    if (auth.shouldShowOfficialFollowBanner?.(st.user)) {
      renderBanner(st.user.id);
    }
  }

  function boot() {
    const auth = window.SpotlyAuth;
    if (!auth?.init) return;

    auth.init().then(evaluateBannerVisibility).catch(() => {});
    if (typeof auth.onAuthStateChange === "function") {
      auth.onAuthStateChange(evaluateBannerVisibility);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
