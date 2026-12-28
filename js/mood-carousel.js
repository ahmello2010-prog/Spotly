(() => {
  const roots = document.querySelectorAll("[data-mood-carousel]");
  if (!roots.length) return;

  const ARABIC_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];
  function toArabicDigits(num) {
    return String(num)
      .split("")
      .map((ch) => (ch >= "0" && ch <= "9" ? ARABIC_DIGITS[Number(ch)] : ch))
      .join("");
  }

  roots.forEach((root) => {
    const stage = root.querySelector("[data-mood-stage]");
    const cards = Array.from(root.querySelectorAll("[data-mood-card]"));
    const prevBtn = root.querySelector("[data-mood-prev]");
    const nextBtn = root.querySelector("[data-mood-next]");
    const dotsWrap = root.querySelector("[data-mood-dots]");
    const counterEl = root.querySelector("[data-mood-counter]");
    const liveTitleEl = root.querySelector("[data-mood-active-label]");

    if (!stage || !cards.length) return;

    const total = cards.length;
    let activeIndex = 0;

    // Build pagination dots inside 44x44 accessible hit targets
    const dotButtons = [];
    if (dotsWrap) {
      dotsWrap.innerHTML = "";
      cards.forEach((card, idx) => {
        const title = card.getAttribute("data-mood-title") || `التصنيف ${idx + 1}`;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "sp-mood-dot-btn";
        btn.setAttribute("aria-label", `عرض ${title}`);
        btn.innerHTML = '<span class="sp-mood-dot" aria-hidden="true"></span>';
        btn.addEventListener("click", () => goTo(idx));
        dotsWrap.appendChild(btn);
        dotButtons.push(btn);
      });
    }

    function signedOffset(idx, center) {
      let diff = idx - center;
      const half = total / 2;
      if (diff > half) diff -= total;
      if (diff < -half) diff += total;
      return diff;
    }

    function positionLabel(diff) {
      if (diff === 0) return "center";
      if (diff === -1) return "prev";
      if (diff === 1) return "next";
      if (diff === -2) return "far-prev";
      if (diff === 2) return "far-next";
      return "hidden";
    }

    function render() {
      cards.forEach((card, idx) => {
        const diff = signedOffset(idx, activeIndex);
        const pos = positionLabel(diff);
        const isCenter = diff === 0;
        const isVisibleSide = diff === -1 || diff === 1;

        card.setAttribute("data-pos", pos);
        card.setAttribute("aria-hidden", isCenter || isVisibleSide ? "false" : "true");

        if (isCenter) {
          card.removeAttribute("tabindex");
        } else if (isVisibleSide) {
          card.setAttribute("tabindex", "0");
        } else {
          card.setAttribute("tabindex", "-1");
        }
      });

      dotButtons.forEach((btn, idx) => {
        const active = idx === activeIndex;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-current", active ? "true" : "false");
      });

      if (counterEl) {
        counterEl.textContent = `${toArabicDigits(activeIndex + 1)} / ${toArabicDigits(total)}`;
      }

      if (liveTitleEl) {
        const title = cards[activeIndex].getAttribute("data-mood-title") || "";
        liveTitleEl.textContent = title;
      }
    }

    const reduceMotionQuery =
      typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    const AUTOPLAY_DELAY_MS = 3200;
    let autoplayTimer = null;
    let isHovered = false;
    let isFocused = false;
    let isPointerActive = false;

    function shouldAutoplay() {
      if (total <= 1) return false;
      if (document.hidden) return false;
      if (reduceMotionQuery && reduceMotionQuery.matches) return false;
      if (isHovered || isFocused || isPointerActive) return false;
      return true;
    }

    function stopAutoplay() {
      if (autoplayTimer !== null) {
        clearInterval(autoplayTimer);
        autoplayTimer = null;
      }
    }

    function startAutoplay() {
      stopAutoplay();
      if (!shouldAutoplay()) return;
      autoplayTimer = setInterval(() => {
        if (!shouldAutoplay()) {
          stopAutoplay();
          return;
        }
        activeIndex = (activeIndex + 1) % total;
        render();
      }, AUTOPLAY_DELAY_MS);
    }

    function syncAutoplay() {
      if (shouldAutoplay()) {
        if (autoplayTimer === null) startAutoplay();
      } else {
        stopAutoplay();
      }
    }

    function goTo(index, fromUser = true) {
      activeIndex = ((index % total) + total) % total;
      render();
      if (fromUser) startAutoplay();
    }

    function step(delta, fromUser = true) {
      goTo(activeIndex + delta, fromUser);
    }

    cards.forEach((card, idx) => {
      card.addEventListener("click", (event) => {
        if (idx !== activeIndex) {
          event.preventDefault();
          goTo(idx, true);
        }
      });
    });

    if (prevBtn) {
      prevBtn.addEventListener("click", () => step(-1, true));
    }

    if (nextBtn) {
      nextBtn.addEventListener("click", () => step(1, true));
    }

    // Keyboard navigation on stage / controls (RTL: Right -> prev, Left -> next)
    root.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        step(1, true);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        step(-1, true);
      }
    });

    // Pause smoothly on hover or keyboard focus inside the carousel
    root.addEventListener("mouseenter", () => {
      isHovered = true;
      syncAutoplay();
    });
    root.addEventListener("mouseleave", () => {
      isHovered = false;
      syncAutoplay();
    });
    root.addEventListener("focusin", () => {
      isFocused = true;
      syncAutoplay();
    });
    root.addEventListener("focusout", (event) => {
      if (!event.relatedTarget || !root.contains(event.relatedTarget)) {
        isFocused = false;
        syncAutoplay();
      }
    });

    document.addEventListener("visibilitychange", syncAutoplay);
    if (reduceMotionQuery) {
      if (typeof reduceMotionQuery.addEventListener === "function") {
        reduceMotionQuery.addEventListener("change", syncAutoplay);
      } else if (typeof reduceMotionQuery.addListener === "function") {
        reduceMotionQuery.addListener(syncAutoplay);
      }
    }

    // Touch & pointer swipe support on stage
    let startX = 0;
    let startY = 0;
    let tracking = false;
    let moved = false;

    stage.addEventListener(
      "pointerdown",
      (event) => {
        if (event.button !== 0 && event.pointerType === "mouse") return;
        tracking = true;
        moved = false;
        isPointerActive = true;
        syncAutoplay();
        startX = event.clientX;
        startY = event.clientY;
      },
      { passive: true },
    );

    stage.addEventListener(
      "pointermove",
      (event) => {
        if (!tracking) return;
        const dx = event.clientX - startX;
        const dy = event.clientY - startY;
        if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy)) {
          moved = true;
        }
      },
      { passive: true },
    );

    function finishSwipe(event) {
      isPointerActive = false;
      if (!tracking) {
        syncAutoplay();
        return;
      }
      tracking = false;
      if (!moved) {
        syncAutoplay();
        return;
      }
      const dx = event.clientX - startX;
      if (Math.abs(dx) < 36) {
        syncAutoplay();
        return;
      }
      // In RTL: swipe left (dx < 0) goes to next (+1); swipe right (dx > 0) goes to prev (-1)
      if (dx < 0) {
        step(1, true);
      } else {
        step(-1, true);
      }
    }

    stage.addEventListener("pointerup", finishSwipe, { passive: true });
    stage.addEventListener("pointercancel", () => {
      tracking = false;
      moved = false;
      isPointerActive = false;
      syncAutoplay();
    });

    render();
    startAutoplay();
  });
})();
