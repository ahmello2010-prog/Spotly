(() => {
  const toggle = document.getElementById("prof-sidebar-toggle");
  const drawer = document.getElementById("prof-sidebar");
  const backdrop = document.getElementById("prof-sidebar-backdrop");
  const closeButton = document.getElementById("prof-sidebar-close");
  if (!toggle || !drawer || !backdrop || !closeButton) return;

  const supa = window.SpotlySupabase;
  const auth = window.SpotlyAuth;

  let sidebarAvatarEl = document.getElementById("prof-sidebar-avatar");
  const sidebarNameEl = document.getElementById("prof-sidebar-name");
  const sidebarUsernameEl = document.getElementById("prof-sidebar-username");
  const logoutBtn = document.getElementById("prof-logout-btn");

  let closeTimer;

  function firstChar(name) {
    const clean = String(name || "S").trim();
    return clean ? [...clean][0].toUpperCase() : "S";
  }

  function renderSidebarAvatar(el, avatarUrl, displayName) {
    if (!el || !el.parentElement) return el;
    const cls = "prof-sidebar__mini-avatar";
    const safeUrl = supa?.sanitizeUrl ? supa.sanitizeUrl(avatarUrl) : String(avatarUrl || "").trim();
    if (safeUrl) {
      const img = el.tagName === "IMG" ? el : document.createElement("img");
      img.id = el.id || "prof-sidebar-avatar";
      img.className = cls;
      img.alt = displayName || "صورة المستخدم";
      img.loading = "lazy";
      if (img.getAttribute("src") !== safeUrl) {
        img.src = safeUrl;
      }
      if (el !== img) el.replaceWith(img);
      return img;
    }
    const span = el.tagName === "SPAN" ? el : document.createElement("span");
    span.id = el.id || "prof-sidebar-avatar";
    span.className = cls;
    span.textContent = firstChar(displayName);
    if (el !== span) el.replaceWith(span);
    return span;
  }

  function syncSidebarIdentity(st) {
    if (!st) return;
    if (st.isAuthenticated && st.user) {
      const ownName = st.displayName || "مستكشف Spotly";
      const ownUname = st.username ? `@${st.username}` : "@spotly";
      const ownAvatar =
        (supa?.resolveProfileAvatar
          ? supa.resolveProfileAvatar({ username: st.username, avatar_url: st.avatarUrl })
          : "") || (supa?.sanitizeUrl ? supa.sanitizeUrl(st.avatarUrl || "") : "");

      if (sidebarNameEl) sidebarNameEl.textContent = ownName;
      if (sidebarUsernameEl) sidebarUsernameEl.textContent = ownUname;
      sidebarAvatarEl = renderSidebarAvatar(sidebarAvatarEl, ownAvatar, ownName);

      if (logoutBtn) {
        logoutBtn.hidden = false;
        logoutBtn.textContent = "تسجيل الخروج";
      }
    } else if (st.status === "guest") {
      if (sidebarNameEl) sidebarNameEl.textContent = "زائر Spotly";
      if (sidebarUsernameEl) sidebarUsernameEl.textContent = "@guest";
      sidebarAvatarEl = renderSidebarAvatar(sidebarAvatarEl, "", "S");

      if (logoutBtn) {
        logoutBtn.hidden = false;
        logoutBtn.textContent = "تسجيل الدخول";
      }
    }
  }

  function closeDrawer() {
    drawer.classList.remove("is-open");
    backdrop.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    toggle.focus();
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (!drawer.classList.contains("is-open")) drawer.hidden = true;
    }, 240);
  }

  function openDrawer() {
    clearTimeout(closeTimer);
    backdrop.hidden = false;
    drawer.hidden = false;
    drawer.classList.add("is-open");
    toggle.setAttribute("aria-expanded", "true");
    closeButton.focus();
  }

  toggle.addEventListener("click", () => {
    if (drawer.classList.contains("is-open")) closeDrawer();
    else openDrawer();
  });
  closeButton.addEventListener("click", closeDrawer);
  backdrop.addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && drawer.classList.contains("is-open")) closeDrawer();
  });

  logoutBtn?.addEventListener("click", async () => {
    closeDrawer();
    await auth?.init?.();
    if (auth?.isAuthenticated?.()) {
      auth.requestSignOut();
    } else {
      auth?.openAuthModal?.({
        title: "تسجيل الدخول إلى Spotly",
        message: "سجّل دخولك للوصول إلى التحديات وحفظ نقاطك وأوسمتك.",
      });
    }
  });

  if (auth?.onAuthStateChange) {
    auth.onAuthStateChange((st) => {
      syncSidebarIdentity(st);
    });
  }
  auth?.init?.().then((st) => {
    syncSidebarIdentity(st);
  });
})();
