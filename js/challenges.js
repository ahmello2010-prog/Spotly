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

  const KEY_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></svg>`;
  const CHECK_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;
  const LOCK_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`;
  const PIN_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z"/><circle cx="12" cy="10" r="3"/></svg>`;
  const CAMERA_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>`;
  const EXT_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;

  let currentState = null;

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
        return Math.max(1, Math.ceil(ms / (60 * 60 * 1000)));
      }
      return 0;
    }
    return Math.max(0, Number(serverHours || 0));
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
  }

  function renderBatch(state) {
    updateActivateControl(state);
    const batch = state?.active_batch || null;
    const list = Array.isArray(batch?.challenges) ? batch.challenges : [];

    if (!batch || !list.length) {
      els.empty.hidden = false;
      els.grid.innerHTML = "";
      return;
    }
    els.empty.hidden = true;

    els.grid.innerHTML = list
      .map((ch, idx) => {
        const hints = Array.isArray(ch.hints) ? ch.hints : [];
        const isChosen = Boolean(ch.is_chosen);
        const isLocked = Boolean(ch.is_locked);
        const isCompleted = Boolean(ch.is_completed);
        const revealed = ch.revealed || null;

        let badgeHtml = `<span class="comment-status-badge" style="background:#eef4ff;color:#14224a;">مكان غامض #${idx + 1}</span>`;
        if (isCompleted) {
          badgeHtml = `<span class="comment-status-badge" style="background:#eafcf7;color:#0a6850;">${CHECK_SVG}<span>تم النشر واحتساب +100 XP</span></span>`;
        } else if (isChosen) {
          badgeHtml = `<span class="comment-status-badge" style="background:#fff3c4;color:#74500a;">${KEY_SVG}<span>تم اختيار هذا المكان</span></span>`;
        } else if (isLocked) {
          badgeHtml = `<span class="comment-status-badge" style="background:#f2f5fb;color:#5b678c;">${LOCK_SVG}<span>مقفول حتى التشكيلة القادمة</span></span>`;
        }

        const revealedBox = revealed
          ? `<div style="padding:12px;border-radius:14px;background:#eefbfe;border:1px solid rgba(15,182,218,0.4);display:grid;gap:6px;">
              <strong style="color:#08687b;display:flex;align-items:center;gap:6px;">${PIN_SVG}<span>المكان المكشوف: ${escapeHtml(revealed.place_name)}</span></strong>
              ${revealed.address ? `<span style="font-size:0.86rem;color:#3a4670;">${escapeHtml(revealed.address)}</span>` : ""}
              ${
                typeof revealed.lat === "number" && typeof revealed.lng === "number"
                  ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${revealed.lat},${revealed.lng}`)}" target="_blank" rel="noopener noreferrer" style="color:#087a90;font-weight:800;font-size:0.86rem;display:inline-flex;align-items:center;gap:5px;"><span>فتح الموقع على Google Maps</span>${EXT_SVG}</a>`
                  : ""
              }
            </div>`
          : "";

        let actionHtml = "";
        if (isCompleted) {
          actionHtml = `<div style="font-size:0.88rem;font-weight:800;color:#0a6850;">مبروك! تم نشر صور الخروجة واحتساب +100 XP في جوازك.</div>`;
        } else if (isChosen && revealed) {
          const postParams = new URLSearchParams({
            action: "new-post",
            challengeId: String(ch.id),
            batchId: String(batch.id),
            placeId: String(revealed.place_id || ""),
            placeName: String(revealed.place_name || ""),
            placeAddress: String(revealed.address || ""),
            placeCategory: String(ch.category || ""),
            govName: String(ch.governorate_name || ""),
          });
          if (typeof revealed.lat === "number" && typeof revealed.lng === "number") {
            postParams.set("placeLat", String(revealed.lat));
            postParams.set("placeLng", String(revealed.lng));
          }
          actionHtml = `
            <div style="display:grid;gap:8px;">
              <a class="comm-btn comm-btn--primary" href="profile.html?${postParams.toString()}">
                ${CAMERA_SVG}<span>قبول التحدي والخروجة — انشر صور المكان (+100 XP)</span>
              </a>
              <span style="font-size:0.8rem;color:#5b678c;font-weight:700;">
                شرط كسب الـ 100 نقطة: ارفع صور المكان كخروجة في بوست جديد.
              </span>
            </div>
          `;
        } else if (isLocked) {
          actionHtml = `
            <button type="button" class="comm-btn comm-btn--ghost" disabled style="width:100%;">
              ${LOCK_SVG}<span>تم إغلاق بقية الأماكن لاختيارك مكانًا آخر</span>
            </button>
          `;
        } else {
          actionHtml = `
            <button type="button" class="comm-btn comm-btn--cyan" data-choose-challenge="${escapeHtml(ch.id)}" style="width:100%;">
              ${CHECK_SVG}<span>تم — اخترت هذا المكان للخروجة</span>
            </button>
          `;
        }

        return `
          <article class="comm-card" style="align-content:space-between;${isLocked ? "opacity:0.58;filter:grayscale(0.35);" : ""}">
            <div style="display:grid;gap:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                ${badgeHtml}
                <span class="comment-status-badge" style="background:#fff3c4;color:#74500a;">+100 XP · ${escapeHtml(DIFF_MAP[ch.difficulty] || ch.difficulty)}</span>
              </div>

              <h2 class="comm-card__title">${escapeHtml(ch.title)}</h2>
              <p class="comm-card__body">${escapeHtml(ch.mystery_description)}</p>

              <div style="font-size:0.85rem;color:#4a567a;font-weight:700;">
                المنطقة التقريبية: <strong>${escapeHtml(ch.area_name)} — ${escapeHtml(ch.governorate_name)}</strong>
              </div>

              ${
                hints.length
                  ? `<ul style="margin:0;padding-inline-start:18px;display:grid;gap:4px;font-size:0.86rem;color:#2e3a61;">
                      ${hints.map((h) => `<li>${escapeHtml(h)}</li>`).join("")}
                    </ul>`
                  : ""
              }

              ${revealedBox}
            </div>

            <div style="padding-top:10px;border-top:1px solid rgba(20,34,74,0.08);">
              ${actionHtml}
            </div>
          </article>
        `;
      })
      .join("");
  }

  async function loadState() {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) {
      els.loading.hidden = true;
      return;
    }
    els.loading.hidden = false;
    try {
      const { data, error } = await client.rpc("get_mystery_challenge_state");
      if (error) throw error;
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
        const client = supa.getClient();
        els.activateBtn.disabled = true;
        els.activateBtn.textContent = "جاري اختيار 4 أماكن…";
        try {
          const { data, error } = await client.rpc("activate_mystery_batch");
          if (error) throw error;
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
        message: "سجّل دخولك أولًا للحصول على 4 أماكن غامضة من أنحاء الجمهورية كل 24 ساعة.",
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
          const client = supa.getClient();
          const { data, error } = await client.rpc("choose_mystery_challenge", {
            p_batch_id: batchId,
            p_challenge_id: challengeId,
          });
          if (error) throw error;
          if (data?.active_batch) {
            currentState.active_batch = data.active_batch;
            renderBatch(currentState);
          } else {
            await loadState();
          }
          setFeedback(data?.message || "تم كشف المكان!", data?.ok ? "success" : "error");
        } catch (err) {
          setFeedback(err?.message || "تعذر اختيار المكان.", "error");
          chooseBtn.disabled = false;
        }
      },
      {
        title: "اختيار مكان التحدي",
        message: "سجّل دخولك لاختيار المكان وكشفه.",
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
