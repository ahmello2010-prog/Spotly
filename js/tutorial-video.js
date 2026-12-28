/* ===== Spotly — Vertical 9:16 Tutorial Video (Onboarding + Permanent Access) ===== */
(() => {
  const VIDEO_SRC = "img/xp-guide.mp4";
  const SEEN_KEY = "spotly_xp_guide_seen_v1";

  let modalEl = null;
  let videoAvailabilityPromise = null;

  function hasSeenGuide() {
    try {
      return localStorage.getItem(SEEN_KEY) === "1";
    } catch {
      return false;
    }
  }

  function markGuideSeen() {
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {
      // Ignore storage errors
    }
  }

  function checkVideoAvailable() {
    if (!videoAvailabilityPromise) {
      videoAvailabilityPromise = fetch(VIDEO_SRC, { method: "HEAD" })
        .then((res) => res.ok)
        .catch(() => false);
    }
    return videoAvailabilityPromise;
  }

  function buildFrameMarkup(idPrefix) {
    return `
      <div class="sp-tut-frame">
        <video
          id="${idPrefix}-video"
          class="sp-tut-video"
          controls
          playsinline
          preload="metadata"
          aria-label="فيديو شرح نظام النقاط وجواز الاستكشاف في Spotly">
          <source src="${VIDEO_SRC}" type="video/mp4" />
        </video>
        <div id="${idPrefix}-placeholder" class="sp-tut-placeholder" hidden>
          <span class="sp-tut-placeholder__badge">فيديو عمودي 9:16 · ~1 دقيقة</span>
          <div class="sp-tut-placeholder__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5.14v14l11-7-11-7Z" />
            </svg>
          </div>
          <h4>مكان الفيديو الإرشادي جاهز</h4>
          <p>أضف ملف الفيديو العمودي هنا ليظهر للمستخدمين تلقائيًا:</p>
          <code>${VIDEO_SRC}</code>
        </div>
      </div>
    `;
  }

  function wireVideoSlot(videoEl, placeholderEl) {
    if (!videoEl || !placeholderEl) return;
    const showPlaceholder = () => {
      videoEl.hidden = true;
      placeholderEl.hidden = false;
    };
    const showVideo = () => {
      placeholderEl.hidden = true;
      videoEl.hidden = false;
    };

    videoEl.addEventListener("error", showPlaceholder);
    const sourceEl = videoEl.querySelector("source");
    sourceEl?.addEventListener("error", showPlaceholder);

    checkVideoAvailable().then((ok) => {
      if (ok) {
        showVideo();
      } else {
        showPlaceholder();
      }
    });
  }

  function ensureModal() {
    if (modalEl) return modalEl;

    const wrap = document.createElement("div");
    wrap.id = "spotly-tutorial-modal";
    wrap.className = "sp-tut-modal";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-labelledby", "sp-tut-modal-title");
    wrap.hidden = true;

    wrap.innerHTML = `
      <div class="sp-tut-modal__card">
        <div class="sp-tut-modal__head">
          <div>
            <span class="sp-tut-modal__eyebrow">دليل سريع في دقيقة</span>
            <h2 class="sp-tut-modal__title" id="sp-tut-modal-title">إزاي تكسب نقاط XP في Spotly؟</h2>
            <p class="sp-tut-modal__desc">
              كل خروجة حقيقية بتسجلها بترفع مستواك في جواز الاستكشاف وتفتحلك أوسمة جديدة.
            </p>
          </div>
          <button type="button" class="sp-tut-modal__close" id="sp-tut-close-btn" aria-label="إغلاق">×</button>
        </div>

        ${buildFrameMarkup("sp-tut-modal")}

        <div class="sp-tut-summary">
          <div class="sp-tut-summary__item">
            <strong>+50 XP</strong>
            <span>بوست مرتبط بمكان حقيقي من البحث</span>
          </div>
          <div class="sp-tut-summary__item">
            <strong>+100 XP</strong>
            <span>تحدي مكان غامض + صورة أو فيديو</span>
          </div>
        </div>

        <div class="sp-tut-modal__actions">
          <button type="button" class="sp-tut-modal__primary" id="sp-tut-done-btn">فهمت، ابدأ الاستكشاف</button>
          <button type="button" class="sp-tut-modal__skip" id="sp-tut-skip-btn">تخطي</button>
        </div>
      </div>
    `;

    document.body.appendChild(wrap);
    modalEl = wrap;

    const videoEl = wrap.querySelector("#sp-tut-modal-video");
    const placeholderEl = wrap.querySelector("#sp-tut-modal-placeholder");
    wireVideoSlot(videoEl, placeholderEl);

    const close = () => {
      markGuideSeen();
      if (videoEl && !videoEl.paused) {
        videoEl.pause();
      }
      wrap.hidden = true;
    };

    wrap.addEventListener("click", (e) => {
      if (e.target === wrap) close();
    });
    wrap.querySelector("#sp-tut-close-btn")?.addEventListener("click", close);
    wrap.querySelector("#sp-tut-done-btn")?.addEventListener("click", close);
    wrap.querySelector("#sp-tut-skip-btn")?.addEventListener("click", close);

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !wrap.hidden) {
        close();
      }
    });

    return wrap;
  }

  function openModal() {
    const modal = ensureModal();
    modal.hidden = false;
  }

  function initInlineSlots() {
    const inlineSlots = document.querySelectorAll("[data-spotly-tutorial-inline]");
    inlineSlots.forEach((slot, idx) => {
      const idPrefix = `sp-tut-inline-${idx}`;
      slot.innerHTML = buildFrameMarkup(idPrefix);
      wireVideoSlot(
        slot.querySelector(`#${idPrefix}-video`),
        slot.querySelector(`#${idPrefix}-placeholder`),
      );
    });
  }

  function bindTriggers() {
    document.addEventListener("click", (e) => {
      const trigger = e.target.closest("[data-spotly-tutorial-open]");
      if (!trigger) return;
      e.preventDefault();
      openModal();
    });
  }

  async function maybeAutoOpenOnFirstVisit() {
    if (!document.body.hasAttribute("data-spotly-tutorial-auto")) return;
    if (hasSeenGuide()) return;
    const available = await checkVideoAvailable();
    if (!available) return;
    openModal();
  }

  window.SpotlyTutorial = {
    open: openModal,
    videoSrc: VIDEO_SRC,
  };

  initInlineSlots();
  bindTriggers();
  maybeAutoOpenOnFirstVisit();
})();
