(() => {
  const toggle = document.getElementById("prof-sidebar-toggle");
  const drawer = document.getElementById("prof-sidebar");
  const backdrop = document.getElementById("prof-sidebar-backdrop");
  const closeButton = document.getElementById("prof-sidebar-close");
  if (!toggle || !drawer || !backdrop || !closeButton) return;

  let closeTimer;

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
})();
