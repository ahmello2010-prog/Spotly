/* ===== SPOTLY — Desktop & Mobile Bottom Navigation ===== */
(() => {
  const isInPagesDir = /\/pages\//.test(window.location.pathname);
  const prefix = isInPagesDir ? "../" : "";

  function getCurrentKey() {
    const p = window.location.pathname.toLowerCase();
    if (p.endsWith("/outing.html") || p.includes("/pages/place.html") || p.endsWith("/search.html")) {
      return "discover";
    }
    if (p.endsWith("/community.html") || p.endsWith("/post.html")) {
      return "community";
    }
    if (p.endsWith("/profile.html") || p.endsWith("/challenges.html") || p.endsWith("/challenges")) {
      return "profile";
    }
    if (p.endsWith("/main.html") || p.endsWith("/") || p.endsWith("/index.html")) {
      return "home";
    }
    return "";
  }

  const NAV_ITEMS = [
    {
      key: "home",
      label: "الرئيسية",
      href: `${prefix}main.html`,
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h5v-6h4v6h5V9.5"/></svg>`,
    },
    {
      key: "discover",
      label: "اكتشاف الأماكن",
      href: `${prefix}outing.html`,
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/></svg>`,
    },
    {
      key: "community",
      label: "مجتمع Spotly",
      href: `${prefix}community.html`,
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
    },
    {
      key: "profile",
      label: "البروفايل",
      href: `${prefix}profile.html`,
      requiresAuth: true,
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
    },
  ];

  function handleProfileClick(e) {
    const auth = window.SpotlyAuth;
    if (auth && !auth.isAuthenticated()) {
      e.preventDefault();
      auth.openAuthModal({
        title: "البروفايل وجواز الاستكشاف",
        message: "أنشئ حساب Spotly أو سجّل دخولك للوصول إلى ملفك الشخصي وذكرياتك الخاصة وأوسمتك.",
      });
    }
  }

  function renderDesktopNav() {
    const slots = document.querySelectorAll("[data-spotly-desktop-nav]");
    if (!slots.length) return;
    const activeKey = getCurrentKey();

    slots.forEach((slot) => {
      slot.innerHTML = NAV_ITEMS.map((item) => {
        const cls = `spotly-dnav-link${activeKey === item.key ? " is-active" : ""}`;
        return `<a class="${cls}" href="${item.href}" data-nav-key="${item.key}">${item.label}</a>`;
      }).join("");

      const profileLink = slot.querySelector('[data-nav-key="profile"]');
      if (profileLink) {
        profileLink.addEventListener("click", handleProfileClick);
      }
    });
  }

  function renderMobileBottomNav() {
    if (document.body.hasAttribute("data-disable-bottom-nav")) return;
    let nav = document.getElementById("spotly-mobile-bottom-nav");
    if (!nav) {
      nav = document.createElement("nav");
      nav.id = "spotly-mobile-bottom-nav";
      nav.className = "spotly-bottom-nav";
      nav.setAttribute("aria-label", "التنقل السريع");
      document.body.appendChild(nav);
    }
    document.body.classList.add("has-spotly-bottom-nav");

    const activeKey = getCurrentKey();
    nav.innerHTML = NAV_ITEMS.map((item) => {
      const cls = `spotly-bnav-item${activeKey === item.key ? " is-active" : ""}`;
      return `<a class="${cls}" href="${item.href}" data-nav-key="${item.key}">${item.icon}<span>${item.label}</span></a>`;
    }).join("");

    const profileLink = nav.querySelector('[data-nav-key="profile"]');
    if (profileLink) {
      profileLink.addEventListener("click", handleProfileClick);
    }
  }

  function ensureSupportWidget() {
    if (document.body.hasAttribute("data-disable-support-widget")) return;
    const isMainPage = /(?:^|\/)main\.html$/i.test(window.location.pathname);
    if (!isMainPage) return;
    if (document.getElementById("spotly-support-widget-script")) return;
    const s = document.createElement("script");
    s.id = "spotly-support-widget-script";
    s.src = `${prefix}js/support-widget.js`;
    s.defer = true;
    document.body.appendChild(s);
  }

  function init() {
    renderDesktopNav();
    renderMobileBottomNav();
    ensureSupportWidget();
    if (window.SpotlyAuth?.onAuthStateChange) {
      window.SpotlyAuth.onAuthStateChange(() => {
        renderDesktopNav();
        renderMobileBottomNav();
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
