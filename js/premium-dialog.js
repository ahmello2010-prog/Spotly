(() => {
  const trigger = document.getElementById("premium-trigger");
  const dialog = document.getElementById("premium-dialog");
  if (!trigger || !dialog) return;
  trigger.addEventListener("click", () => dialog.showModal());
  const openFromLink = () => {
    if (location.hash === "#premium" && !dialog.open) dialog.showModal();
  };
  window.addEventListener("hashchange", openFromLink);
  openFromLink();
  document.getElementById("premium-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    if (location.hash === "#premium") history.replaceState(null, "", location.pathname + location.search);
    trigger.focus();
  });
  dialog.addEventListener("click", event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });
})();
