/* ===== SPOTLY — Nationwide 4-Spot Daily Mystery Challenges (24h Lock) ===== */
(() => {
  const supa = window.SpotlySupabase;
  const auth = window.SpotlyAuth;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const byId = (id) => document.getElementById(id);

  const els = {
    activateBtn: byId("challenges-activate-btn"),
    cooldownNote: byId("challenges-cooldown-note"),
    loading: byId("challenges-loading"),
    empty: byId("challenges-empty"),
    grid: byId("challenges-grid"),
    feedback: byId("challenges-feedback"),
  };

  const DIFF_MAP = {
    easy: "سهل",
    medium: "متوسط",
    hard: "متقدم",
  };

  const OUTING_ACTIVITY_MAP = {
    cafe: {
      type: "كافيه ومشروبات",
      activities: [
        "هتقعد في أجواء مميزة، تطلب مشروبك المفضل، وتستمتع بقعدة رايقة وتصور تفاصيل التجربة.",
        "هتجرب ركن قهوة بأجواء دافئة ومختلفة، وتعيش لحظة استرخاء مع مشروب سخن أو بارد وتشارك اللقطة.",
        "هتاخد بريك في قعدة لطيفة بعيد عن الروتين، وتختار مشروب جديد وتوثق المكان بصورك.",
      ],
    },
    cafe_complex: {
      type: "مجمع كافيهات",
      activities: [
        "هتختار قعدة من بين أكتر من مكان في نقطة واحدة، وتستمتع بأجواء حيوية مع صحابك أو لوحدك.",
        "هتتمشى بين كافيهات مختلفة وتجرب أجواء جديدة ومناسبة للصور واللمة.",
      ],
    },
    restaurant: {
      type: "مطعم وأكل",
      activities: [
        "هتجرب وجبة أو أكلة مميزة في مكان مختلف، وتستمتع بالقعدة وتشارك تقييمك وصور الأكل مع المجتمع.",
        "هتكتشف طعم وأجواء جديدة للأكل وتعيش تجربة خروجة لذيذة وتصوّر لحظتك هناك.",
      ],
    },
    park: {
      type: "حديقة ومكان مفتوح",
      activities: [
        "هتتمشى في الهوا الطلق وسط المساحات الخضراء أو الإطلالة المفتوحة، وتفصل من الزحمة وتصوّر المشهد.",
        "هتقضي وقت هادي ومفتوح في الطبيعة، تتمشى وتغير جو وتلتقط صور حلوة للخروجة.",
        "هتخرج تشم هوا نقي وتستمتع بتمشية مريحة وتوثق أجواء المكان بعدستك.",
      ],
    },
    attraction: {
      type: "معلم واستكشاف",
      activities: [
        "هتزور نقطة استكشاف مميزة، تتفرج على تفاصيلها وأجوائها الفريدة وتلتقط صور تذكارية من زاوية مختلفة.",
        "هتعيش تجربة استكشاف حقيقية في مكان له طابع خاص، وتصور اللقطات اللي تلفت نظر المستكشفين.",
        "هتتمشى وتستكشف مشهد مميز وإطلالة مختلفة، وتشاركنا انطباعك وصورك على المجتمع.",
      ],
    },
    entertainment: {
      type: "ترفيه وأنشطة",
      activities: [
        "هتلعب وتجرب أنشطة حماسية تخرجك من المود العادي، وتشارك لحظات المرح والتجربة مع المجتمع.",
        "هتقضي وقت مليان حركة وأنشطة ممتعة مع صحابك أو لوحدك وتصور أجمل لقطة في اليوم.",
      ],
    },
    cinema: {
      type: "سينما",
      activities: [
        "هتحجز فيلم وتعيش أجواء السينما والشاشة الكبيرة، وتشارك رأيك في التجربة والمكان.",
      ],
    },
    theater: {
      type: "مسرح وعروض",
      activities: [
        "هتحضر عرض فني أو ثقافي مختلف وتستمتع بالأجواء الحية وتوثق تجربتك.",
      ],
    },
    mall: {
      type: "مول وتسوق",
      activities: [
        "هتتمشى وتلف بين المحلات والأنشطة وتجرب قعدة سريعة أو أكلة حلوة وتشاركنا يومك.",
      ],
    },
    sports: {
      type: "رياضة ونشاط",
      activities: [
        "هتتحرك وتمارس نشاط رياضي يجدد طاقتك، وتشارك تجربتك الحماسية بالصور.",
      ],
    },
  };

  const DEFAULT_OUTING = {
    type: "خروجة استكشاف",
    activities: [
      "هتكتشف مكان جديد بنفسك، تعيش أجوائه على الطبيعة، وتصور تجربتك وتشاركها مع المجتمع.",
    ],
  };

  const KEY_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></svg>`;
  const CHECK_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;
  const LOCK_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`;
  const PIN_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z"/><circle cx="12" cy="10" r="3"/></svg>`;
  const CAMERA_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>`;
  const NAV_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg>`;

  let currentState = null;
  let countdownTimerId = null;

  function setFeedback(msg = "", type = "success") {
    if (!els.feedback) return;
    if (!msg) {
      els.feedback.hidden = true;
      els.feedback.textContent = "";
      return;
    }
    els.feedback.hidden = false;
    els.feedback.className = `auth-feedback auth-feedback--${type}`;
    els.feedback.textContent = msg;
  }

  function computeRemainingHours(expiresAtIso, serverHours) {
    if (expiresAtIso) {
      const ms = Date.parse(expiresAtIso) - Date.now();
      if (Number.isFinite(ms) && ms > 0) {
        return Math.min(24, Math.max(1, Math.ceil(ms / (60 * 60 * 1000))));
      }
      return 0;
    }
    return Math.min(24, Math.max(0, Number(serverHours || 0)));
  }

  function formatCountdownText(remHours) {
    const hrs = Math.max(0, Number(remHours || 0));
    if (hrs <= 0) {
      return "انتهت الـ 24 ساعة — يمكنك الآن تفعيل تحدي جديد من الأعلى";
    }
    return `الحق اخرج و شارك تجربتك خلال ${hrs} ساعة قبل اختفاء الرابط و فتح تحدي جديد`;
  }

  function getBlindActivityInfo(ch, idx) {
    const cat = String(ch?.category || "").trim().toLowerCase();
    const cfg = OUTING_ACTIVITY_MAP[cat] || DEFAULT_OUTING;
    const list = cfg.activities;
    const idSeed = Array.from(String(ch?.id || "")).reduce((acc, c) => acc + c.charCodeAt(0), 0);
    const activity = list[(idSeed + idx) % list.length];
    return {
      outingType: cfg.type,
      whatToDo: activity,
    };
  }

  function updateActivateControl(state) {
    const batch = state?.active_batch || null;
    const remHours = batch
      ? computeRemainingHours(batch.expires_at, batch.retry_after_hours)
      : Number(state?.retry_after_hours || 0);

    if (batch && remHours > 0) {
      els.activateBtn.disabled = true;
      els.activateBtn.textContent = `أعد المحاولة بعد ${remHours} ساعة`;
      els.cooldownNote.hidden = false;
      els.cooldownNote.textContent = `التشكيلة الحالية مفعّلة — يمكنك تفعيل تشكيلة جديدة بعد ${remHours} ساعة.`;
    } else {
      els.activateBtn.disabled = false;
      els.activateBtn.innerHTML = `${KEY_SVG}<span>تفعيل التحدي (4 أماكن جديدة)</span>`;
      els.cooldownNote.hidden = true;
      els.cooldownNote.textContent = "";
    }

    document.querySelectorAll("[data-challenge-countdown]").forEach((el) => {
      el.textContent = formatCountdownText(remHours);
    });
  }

  function ensureCountdownTicker() {
    if (countdownTimerId) return;
    countdownTimerId = window.setInterval(() => {
      if (currentState) updateActivateControl(currentState);
    }, 60 * 1000);
  }

  function renderBatch(state, { animateFlipId = null } = {}) {
    updateActivateControl(state);
    ensureCountdownTicker();

    const batch = state?.active_batch || null;
    const list = Array.isArray(batch?.challenges) ? batch.challenges : [];

    if (!batch || !list.length) {
      els.empty.hidden = false;
      els.grid.innerHTML = "";
      return;
    }
    els.empty.hidden = true;

    const remHours = computeRemainingHours(batch.expires_at, batch.retry_after_hours);

    els.grid.innerHTML = list
      .map((ch, idx) => {
        const isChosen = Boolean(ch.is_chosen);
        const isLocked = Boolean(ch.is_locked);
        const isCompleted = Boolean(ch.is_completed);
        const revealed = ch.revealed || null;
        const shouldAnimateFlip = Boolean(isChosen && animateFlipId && String(ch.id) === String(animateFlipId));
        const { outingType, whatToDo } = getBlindActivityInfo(ch, idx);

        let frontBadgeHtml = `<span class="comment-status-badge" style="background:#eef4ff;color:#14224a;">مكان غامض #${idx + 1}</span>`;
        if (isLocked) {
          frontBadgeHtml = `<span class="comment-status-badge" style="background:#f2f5fb;color:#5b678c;">${LOCK_SVG}<span>مقفول حتى التحدي القادم</span></span>`;
        }

        const frontActionHtml = isLocked
          ? `<button type="button" class="comm-btn comm-btn--ghost" disabled style="width:100%;">
              ${LOCK_SVG}<span>تم إغلاق بقية الأماكن لاختيارك مكانًا آخر</span>
            </button>`
          : `<button type="button" class="comm-btn comm-btn--cyan" data-choose-challenge="${escapeHtml(ch.id)}" style="width:100%;">
              ${CHECK_SVG}<span>تم — اخترت هذا المكان للخروجة</span>
            </button>`;

        // Back face (revealed ONLY after choosing — coordinates ONLY, never place name or address)
        let backHtml = "";
        if (isChosen && revealed) {
          const hasCoords = typeof revealed.lat === "number" && typeof revealed.lng === "number";
          const coordsLabel = hasCoords ? `${revealed.lat.toFixed(5)}, ${revealed.lng.toFixed(5)}` : "";
          const gpsHref = hasCoords
            ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${revealed.lat},${revealed.lng}`)}`
            : "";

          const postParams = new URLSearchParams({
            action: "new-post",
            challengeId: String(ch.id),
            batchId: String(batch.id),
            placeCategory: String(ch.category || ""),
          });

          const backBadge = isCompleted
            ? `<span class="comment-status-badge" style="background:#eafcf7;color:#0a6850;">${CHECK_SVG}<span>تم نشر التجربة (+100 XP)</span></span>`
            : `<span class="comment-status-badge" style="background:#fff3c4;color:#74500a;">${KEY_SVG}<span>وجهة سرية</span></span>`;

          const gpsButtonHtml = gpsHref
            ? `<a class="comm-btn comm-btn--cyan" href="${escapeHtml(gpsHref)}" target="_blank" rel="noopener noreferrer">
                ${NAV_SVG}<span>روح المكان على طول</span>
              </a>`
            : "";

          const shareButtonHtml = isCompleted
            ? `<div style="font-size:0.88rem;font-weight:800;color:#0a6850;text-align:center;padding:8px 0;">
                مبروك! تم نشر صور تجربتك واحتساب +100 XP في جوازك.
              </div>`
            : `<a class="comm-btn comm-btn--primary" href="profile.html?${postParams.toString()}">
                ${CAMERA_SVG}<span>شارك تجربتك المثيرة على المجتمع +100XP</span>
              </a>
              <p class="chal-expire-warning" data-challenge-countdown>${escapeHtml(formatCountdownText(remHours))}</p>`;

          backHtml = `
            <div style="display:grid;gap:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                ${backBadge}
                <span class="comment-status-badge" style="background:#fff3c4;color:#74500a;">+100 XP</span>
              </div>

              <p class="chal-back-quote">
                مش انت مستكشف فضولي.. روح اتعرف على المكان حالا و قولنا انت روحت فين و صور تجربتك و شاركها على المجتمع
              </p>

              ${
                coordsLabel
                  ? `<div class="chal-coords-chip" dir="ltr" aria-label="إحداثيات المكان">
                      ${PIN_SVG}<span>${escapeHtml(coordsLabel)}</span>
                    </div>`
                  : ""
              }
            </div>

            <div class="chal-back-actions" style="padding-top:10px;border-top:1px solid rgba(20,34,74,0.08);">
              ${gpsButtonHtml}
              ${shareButtonHtml}
            </div>
          `;
        }

        const flipClasses = [
          "chal-flip-card",
          isChosen && !shouldAnimateFlip ? "is-flipped" : "",
          isLocked ? "is-locked" : "",
        ]
          .filter(Boolean)
          .join(" ");

        const govName = String(ch.governorate_name || "").trim();
        const areaName = String(ch.area_name || "").trim();
        const locationLabel =
          govName && areaName && govName !== areaName
            ? `${govName} - ${areaName}`
            : govName || areaName || "وجهة سرية في مصر";
        const cardTitle = `خروجتك النهاردة في ${locationLabel}`;

        return `
          <article class="${flipClasses}" data-challenge-card="${escapeHtml(ch.id)}">
            <div class="chal-flip-card__inner">
              <div class="chal-flip-card__face chal-flip-card__face--front comm-card">
                <div style="display:grid;gap:12px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                    ${frontBadgeHtml}
                    <span class="comment-status-badge" style="background:#fff3c4;color:#74500a;">+100 XP · ${escapeHtml(DIFF_MAP[ch.difficulty] || ch.difficulty)}</span>
                  </div>

                  <h2 class="chal-card-title">${escapeHtml(cardTitle)}</h2>

                  <div class="chal-type-pill">
                    <span>نوع الخروجة:</span>
                    <strong>${escapeHtml(outingType)}</strong>
                  </div>

                  <div class="chal-activity-box">
                    <span class="chal-activity-box__label">هتروح تعمل إيه هناك؟</span>
                    <p class="chal-activity-box__text">${escapeHtml(whatToDo)}</p>
                  </div>
                </div>

                <div style="padding-top:10px;border-top:1px solid rgba(20,34,74,0.08);">
                  ${frontActionHtml}
                </div>
              </div>

              <div class="chal-flip-card__face chal-flip-card__face--back comm-card">
                ${backHtml}
              </div>
            </div>
          </article>
        `;
      })
      .join("");

    if (animateFlipId) {
      const targetCard = els.grid.querySelector(`[data-challenge-card="${CSS.escape(String(animateFlipId))}"]`);
      if (targetCard) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            targetCard.classList.add("is-flipped");
          });
        });
      }
    }
  }

  async function getAccessToken(forceRefresh = false) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) return "";
    let session = supa?.getSession ? await supa.getSession() : null;
    if (forceRefresh || (session?.expires_at && session.expires_at * 1000 - Date.now() < 30000)) {
      const { data: refreshed } = await client.auth.refreshSession().catch(() => ({ data: null }));
      if (refreshed?.session) session = refreshed.session;
    }
    return session?.access_token || "";
  }

  async function callChallengeApi(endpoint, { method = "GET", body = undefined } = {}) {
    let token = await getAccessToken(false);
    const makeRequest = (jwt) =>
      fetch(endpoint, {
        method,
        headers: {
          ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });

    let res = await makeRequest(token);
    if (res.status === 401) {
      const refreshedToken = await getAccessToken(true);
      if (refreshedToken && refreshedToken !== token) {
        res = await makeRequest(refreshedToken);
      }
    }
    const payload = await res.json().catch(() => null);
    if (!payload) {
      throw new Error("تعذر الاتصال بخادم التحديات حاليًا.");
    }
    if (!res.ok && res.status >= 500) {
      throw new Error(payload.message || "حدث خطأ غير متوقع في التحديات.");
    }
    return { status: res.status, ok: res.ok, data: payload };
  }

  async function loadState() {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) {
      els.loading.hidden = true;
      return;
    }
    els.loading.hidden = false;
    try {
      const { data } = await callChallengeApi("/api/challenges/state", { method: "GET" });
      currentState = data || {};
      renderBatch(currentState);
    } catch (err) {
      setFeedback(err?.message || "تعذر تحميل التحديات حاليًا.", "error");
    } finally {
      els.loading.hidden = true;
    }
  }

  els.activateBtn?.addEventListener("click", async () => {
    setFeedback("");
    await auth.requireAuth(
      async () => {
        els.activateBtn.disabled = true;
        els.activateBtn.textContent = "جاري اختيار 4 أماكن موثقة عشوائيًا…";
        try {
          const { data } = await callChallengeApi("/api/challenges/activate", { method: "POST", body: {} });
          if (data?.active_batch) {
            currentState = {
              authenticated: true,
              can_activate: false,
              retry_after_hours: data.retry_after_hours,
              active_batch: data.active_batch,
            };
            renderBatch(currentState);
          } else {
            await loadState();
          }
          setFeedback(data?.message || "تم التفعيل!", data?.ok ? "success" : "error");
        } catch (err) {
          setFeedback(err?.message || "تعذر تفعيل التحدي.", "error");
          await loadState();
        }
      },
      {
        title: "تفعيل تحدي الأماكن الغامضة",
        message: "سجّل دخولك أولًا للحصول على 4 خروجات غامضة موثقة كل 24 ساعة.",
      },
    );
  });

  els.grid?.addEventListener("click", async (e) => {
    const chooseBtn = e.target.closest("[data-choose-challenge]");
    if (!chooseBtn || !currentState?.active_batch?.id) return;

    const challengeId = chooseBtn.getAttribute("data-choose-challenge");
    const batchId = currentState.active_batch.id;

    await auth.requireAuth(
      async () => {
        chooseBtn.disabled = true;
        try {
          const { data } = await callChallengeApi("/api/challenges/choose", {
            method: "POST",
            body: { batchId, challengeId },
          });
          if (data?.active_batch) {
            currentState.active_batch = data.active_batch;
            renderBatch(currentState, { animateFlipId: challengeId });
          } else {
            await loadState();
          }
          setFeedback(
            data?.ok
              ? "تم اختيار التحدي! افتح الإحداثيات وانطلق لاكتشاف المكان بنفسك."
              : data?.message || "تعذر اختيار المكان.",
            data?.ok ? "success" : "error",
          );
        } catch (err) {
          setFeedback(err?.message || "تعذر اختيار المكان.", "error");
          chooseBtn.disabled = false;
        }
      },
      {
        title: "اختيار مكان التحدي",
        message: "سجّل دخولك لاختيار التحدي والحصول على إحداثياته.",
      },
    );
  });

  async function init() {
    await auth?.init?.();
    await loadState();
    auth?.onAuthStateChange?.(() => {
      loadState();
    });
  }

  init();
})();
