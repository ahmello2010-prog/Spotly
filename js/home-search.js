(() => {
  const trigger = document.getElementById("home-search-trigger") || document.getElementById("direct-search-btn");
  const dialog = document.getElementById("home-search-dialog");
  const input = document.getElementById("home-search-input");
  if (!trigger || !dialog || !input) return;

  trigger.addEventListener("click", () => {
    dialog.showModal();
    input.focus();
  });
  document.getElementById("home-search-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => trigger.focus());
})();
