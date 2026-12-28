/* ===== SPOTLY — Blind Date with a Place (Mystery Challenges) ===== */
(() => {
  const supa = window.SpotlySupabase;
  const auth = window.SpotlyAuth;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const byId = (id) => document.getElementById(id);

  const els = {
    loading: byId("challenges-loading"),
    grid: byId("challenges-grid"),
    feedback: byId("challenges-feedback"),
  };

  const DIFF_MAP = {
    easy: "سهل",
    medium: "متوسط",
    hard: "متقدم",
  };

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

  function renderChallenges(list) {
    if (!list.length) {
      els.grid.innerHTML = `<div class="state-box"><h2>لا توجد تحديات نشطة حاليًا</h2><p>تابعنا قريبًا لإطلاق تحديات وأماكن مخفية جديدة.</p></div>`;
      return;
    }

    els.grid.innerHTML = list
      .map((ch) => {
        const hints = Array.isArray(ch.hints) ? ch.hints : [];
        const status = ch.user_status || null;
        const revealed = ch.revealed || null;

        const statusBadge =
          status === "completed"
            ? `<span class="comment-status-badge" style="background:#eafcf7;color:#0a6850;">✓ مكتمل</span>`
            : status === "accepted"
              ? `<span class="comment-status-badge">تم القبول — كُشف المكان</span>`
              : `<span class="comment-status-badge" style="background:#eef4ff;color:#14224a;">مكان غامض 🔒</span>`;

        const revealedBox = revealed
          ? `<div style="padding:14px;border-radius:16px;background:#eefbfe;border:1px solid rgba(15,182,218,0.4);display:grid;gap:6px;">
              <strong style="color:#08687b;">📍 المكان المكشوف: ${escapeHtml(revealed.place_name)}</strong>
              ${revealed.address ? `<span style="font-size:0.86rem;color:#3a4670;">${escapeHtml(revealed.address)}</span>` : ""}
              ${
                typeof revealed.lat === "number" && typeof revealed.lng === "number"
                  ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${revealed.lat},${revealed.lng}`)}" target="_blank" rel="noopener noreferrer" style="color:#087a90;font-weight:800;font-size:0.86rem;">فتح الموقع على Google Maps ↗</a>`
                  : ""
              }
            </div>`
          : "";

        let actionHtml = "";
        if (!status) {
          actionHtml = `<button type="button" class="comm-btn comm-btn--primary" data-accept-challenge="${escapeHtml(ch.id)}">اقبل التحدي واكشف المكان 🗝️</button>`;
        } else if (status === "accepted") {
          actionHtml = `
            <div style="display:grid;gap:8px;">
              <input type="text" data-complete-note="${escapeHtml(ch.id)}" maxlength="300" placeholder="ملاحظة سريعة عن زيارتك (اختياري)" style="padding:9px 11px;border-radius:11px;border:1.5px solid rgba(20,34,74,0.16);font-family:inherit;" />
              <button type="button" class="comm-btn comm-btn--cyan" data-complete-challenge="${escapeHtml(ch.id)}">أكملت الزيارة! استلم +${Number(ch.xp_reward || 100)} XP</button>
            </div>
          `;
        } else {
          actionHtml = `<div style="font-size:0.86rem;font-weight:800;color:#0a6850;">تم احتساب +${Number(ch.xp_reward || 100)} XP في جواز الاستكشاف الخاص بك.</div>`;
        }

        return `
          <article class="comm-card" style="align-content:space-between;">
            <div style="display:grid;gap:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                ${statusBadge}
                <span class="comment-status-badge" style="background:#fff3c4;color:#74500a;">+${Number(ch.xp_reward || 100)} XP · ${escapeHtml(DIFF_MAP[ch.difficulty] || ch.difficulty)}</span>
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

  async function loadChallenges() {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) {
      els.loading.hidden = true;
      return;
    }
    els.loading.hidden = false;
    try {
      const { data, error } = await client.rpc("get_blind_date_challenges");
      if (error) throw error;
      renderChallenges(Array.isArray(data) ? data : []);
    } catch (err) {
      setFeedback(err?.message || "تعذر تحميل التحديات حاليًا.", "error");
    } finally {
      els.loading.hidden = true;
    }
  }

  els.grid?.addEventListener("click", async (e) => {
    const acceptBtn = e.target.closest("[data-accept-challenge]");
    if (acceptBtn) {
      const challengeId = acceptBtn.getAttribute("data-accept-challenge");
      await auth.requireAuth(
        async () => {
          acceptBtn.disabled = true;
          try {
            const client = supa.getClient();
            const { data, error } = await client.rpc("accept_challenge", { p_challenge_id: challengeId });
            if (error) throw error;
            setFeedback(data?.message || "تم قبول التحدي!", data?.ok ? "success" : "error");
            await loadChallenges();
          } catch (err) {
            setFeedback(err?.message || "تعذر قبول التحدي.", "error");
            acceptBtn.disabled = false;
          }
        },
        {
          title: "اقبل تحدي المكان الغامض",
          message: "سجّل دخولك أو أنشئ حسابًا لقبول التحدي وكشف المكان وجمع نقاط XP.",
        },
      );
      return;
    }

    const completeBtn = e.target.closest("[data-complete-challenge]");
    if (completeBtn) {
      const challengeId = completeBtn.getAttribute("data-complete-challenge");
      const noteInput = document.querySelector(`[data-complete-note="${challengeId}"]`);
      const note = noteInput?.value?.trim() || null;

      await auth.requireAuth(
        async () => {
          completeBtn.disabled = true;
          try {
            const client = supa.getClient();
            const { data, error } = await client.rpc("complete_challenge", {
              p_challenge_id: challengeId,
              p_note: note,
            });
            if (error) throw error;
            const badgesNote =
              Array.isArray(data?.new_badges) && data.new_badges.length
                ? ` · أوسمة جديدة: ${data.new_badges.join("، ")}`
                : "";
            setFeedback((data?.message || "تم إكمال التحدي!") + badgesNote, data?.ok ? "success" : "error");
            await loadChallenges();
          } catch (err) {
            setFeedback(err?.message || "تعذر إكمال التحدي.", "error");
            completeBtn.disabled = false;
          }
        },
        {
          title: "إكمال التحدي",
          message: "سجّل دخولك أولًا لإكمال التحدي.",
        },
      );
    }
  });

  async function init() {
    await auth?.init?.();
    await loadChallenges();
    auth?.onAuthStateChange?.(() => {
      loadChallenges();
    });
  }

  init();
})();
