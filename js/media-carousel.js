(() => {
  const ARABIC_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];

  function toArabicDigits(num) {
    return String(num)
      .split("")
      .map((ch) => (ch >= "0" && ch <= "9" ? ARABIC_DIGITS[Number(ch)] : ch))
      .join("");
  }

  function escapeHtml(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function isVideoUrl(url) {
    return /\.(mp4|webm|mov|m4v)(\?|$)/i.test(String(url || ""));
  }

  function buildMediaItemHtml(url, altText, zoomable) {
    const safeUrl = escapeHtml(url);
    const safeAlt = escapeHtml(altText || "صورة الخروجة");
    if (isVideoUrl(url)) {
      return `<video src="${safeUrl}" controls playsinline preload="metadata"></video>`;
    }
    if (zoomable) {
      return `<img src="${safeUrl}" alt="${safeAlt}" loading="lazy" data-zoom-src="${safeUrl}" />`;
    }
    return `<img src="${safeUrl}" alt="${safeAlt}" loading="lazy" />`;
  }

  function buildGalleryHtml(mediaUrls, options = {}) {
    const items = Array.isArray(mediaUrls) ? mediaUrls.filter(Boolean) : [];
    if (!items.length) return "";

    const altText = options.altText || "صورة الخروجة";
    const zoomable = options.zoomable !== false;

    if (items.length === 1) {
      return `<div class="comm-gallery">${buildMediaItemHtml(items[0], altText, zoomable)}</div>`;
    }

    const cardsHtml = items
      .map((url, idx) => {
        const video = isVideoUrl(url);
        const pos = idx === 0 ? "center" : idx === 1 ? "next" : idx === items.length - 1 ? "prev" : "hidden";
        return `
          <div class="comm-coverflow__card" data-mc-card data-pos="${pos}">
            ${buildMediaItemHtml(url, `${altText} — ${idx + 1}`, zoomable)}
            ${
              video
                ? `<span class="comm-coverflow__badge" aria-hidden="true">فيديو</span>`
                : zoomable
                  ? `<span class="comm-coverflow__zoom-hint" aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="11" cy="11" r="7" />
                        <path d="m20 20-3.5-3.5" />
                        <path d="M11 8v6M8 11h6" />
                      </svg>
                    </span>`
                  : ""
            }
          </div>
        `;
      })
      .join("");

    return `
      <div class="comm-coverflow" data-media-carousel dir="rtl" role="region" aria-roledescription="carousel" aria-label="صور وفيديوهات المنشور">
        <div class="comm-coverflow__stage" data-mc-stage>
          ${cardsHtml}
        </div>
        <div class="comm-coverflow__controls">
          <button type="button" class="comm-coverflow__nav comm-coverflow__nav--prev" data-mc-prev aria-label="الصورة السابقة">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>
          <div class="comm-coverflow__dots" data-mc-dots></div>
          <span class="comm-coverflow__counter" data-mc-counter aria-live="polite">${toArabicDigits(1)} / ${toArabicDigits(items.length)}</span>
          <button type="button" class="comm-coverflow__nav comm-coverflow__nav--next" data-mc-next aria-label="الصورة التالية">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
        </div>
      </div>
    `;
  }

  function initCarousel(root) {
    if (!root || root.getAttribute("data-mc-ready") === "1") return;
    const stage = root.querySelector("[data-mc-stage]");
    const cards = Array.from(root.querySelectorAll("[data-mc-card]"));
    const prevBtn = root.querySelector("[data-mc-prev]");
    const nextBtn = root.querySelector("[data-mc-next]");
    const dotsWrap = root.querySelector("[data-mc-dots]");
    const counterEl = root.querySelector("[data-mc-counter]");

    if (!stage || cards.length < 2) return;
    root.setAttribute("data-mc-ready", "1");

    const total = cards.length;
    let activeIndex = 0;

    const dotButtons = [];
    if (dotsWrap) {
      dotsWrap.innerHTML = "";
      cards.forEach((_, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "comm-coverflow__dot-btn";
        btn.setAttribute("aria-label", `عرض العنصر ${idx + 1}`);
        btn.innerHTML = '<span class="comm-coverflow__dot" aria-hidden="true"></span>';
        btn.addEventListener("click", () => goTo(idx, true));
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

    function pauseInactiveVideos() {
      cards.forEach((card, idx) => {
        if (idx === activeIndex) return;
        const vid = card.querySelector("video");
        if (vid && !vid.paused) vid.pause();
      });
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
    }

    const reduceMotionQuery =
      typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    const AUTOPLAY_DELAY_MS = 3400;
    let autoplayTimer = null;
    let isHovered = false;
    let isFocused = false;
    let isPointerActive = false;

    function hasPlayingVideo() {
      return cards.some((card) => {
        const vid = card.querySelector("video");
        return Boolean(vid && !vid.paused && !vid.ended);
      });
    }

    function shouldAutoplay() {
      if (!document.contains(root)) return false;
      if (total <= 1) return false;
      if (document.hidden) return false;
      if (reduceMotionQuery && reduceMotionQuery.matches) return false;
      if (isHovered || isFocused || isPointerActive) return false;
      if (hasPlayingVideo()) return false;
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
        pauseInactiveVideos();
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
      pauseInactiveVideos();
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
          event.stopPropagation();
          goTo(idx, true);
        }
      });

      card.addEventListener("keydown", (event) => {
        if (idx !== activeIndex && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          goTo(idx, true);
        }
      });

      const vid = card.querySelector("video");
      if (vid) {
        vid.addEventListener("play", syncAutoplay);
        vid.addEventListener("pause", syncAutoplay);
        vid.addEventListener("ended", syncAutoplay);
      }
    });

    prevBtn?.addEventListener("click", () => step(-1, true));
    nextBtn?.addEventListener("click", () => step(1, true));

    root.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        step(1, true);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        step(-1, true);
      }
    });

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
  }

  function initAll(container = document) {
    if (!container || typeof container.querySelectorAll !== "function") return;
    container.querySelectorAll("[data-media-carousel]").forEach(initCarousel);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    document.querySelectorAll('[data-media-carousel][data-mc-ready="1"]').forEach((root) => {
      root.dispatchEvent(new Event("mouseleave"));
    });
  });

  window.SpotlyMediaCarousel = {
    buildGalleryHtml,
    initAll,
  };
})();
