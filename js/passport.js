/* ===== SPOTLY — Exploration Passport, XP & Badges ===== */
(() => {
  const supa = window.SpotlySupabase;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const byId = (id) => document.getElementById(id);

  function formatDateAr(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    try {
      return new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium" }).format(new Date(ms));
    } catch {
      return new Date(ms).toLocaleDateString("ar-EG");
    }
  }

  async function loadPassport(userId) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client || !userId) return;

    const [summaryRes, badgesRes, earnedRes, visitsRes, xpRes] = await Promise.all([
      client.rpc("get_user_passport_summary", { p_user_id: userId }),
      client.from("badges").select("*").order("level_rank", { ascending: true }),
      client.from("user_badges").select("badge_id, earned_at").eq("user_id", userId),
      client.from("passport_visits").select("*").eq("user_id", userId).order("visited_at", { ascending: false }),
      client.from("xp_transactions").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(30),
    ]);

    const summary = summaryRes.data || {};
    const badges = badgesRes.data || [];
    const earnedMap = new Map((earnedRes.data || []).map((b) => [b.badge_id, b.earned_at]));
    const visits = visitsRes.data || [];
    const xpLogs = xpRes.data || [];

    if (byId("prof-level-name")) byId("prof-level-name").textContent = summary.level_name || "مستكشف جديد";
    if (byId("prof-total-xp")) byId("prof-total-xp").textContent = String(summary.total_xp ?? 0);
    if (byId("prof-visits-count")) byId("prof-visits-count").textContent = String(summary.visits_count ?? 0);
    if (byId("prof-badges-count")) byId("prof-badges-count").textContent = String(earnedMap.size);
    if (byId("passport-areas-count")) byId("passport-areas-count").textContent = String(summary.areas_count ?? 0);
    if (byId("passport-hidden-count")) byId("passport-hidden-count").textContent = String(summary.hidden_count ?? 0);

    const badgesGrid = byId("passport-badges-grid");
    if (badgesGrid) {
      badgesGrid.innerHTML = badges
        .map((b) => {
          const earnedAt = earnedMap.get(b.id);
          const isEarned = Boolean(earnedAt);
          return `
            <article class="badge-card ${isEarned ? "badge-card--earned" : "badge-card--locked"}">
              <div class="badge-card__icon">${escapeHtml(b.icon)}</div>
              <h3 class="badge-card__title">${escapeHtml(b.name_ar)}</h3>
              <p class="badge-card__desc">${escapeHtml(b.description_ar)}</p>
              <span style="font-size:0.78rem;font-weight:800;color:${isEarned ? "#0a6850" : "#5b678c"};">
                ${isEarned ? `مكتسب في ${escapeHtml(formatDateAr(earnedAt))}` : "لم يُفتح بعد"}
              </span>
            </article>
          `;
        })
        .join("");
    }

    const visitsList = byId("passport-visits-list");
    if (visitsList) {
      if (!visits.length) {
        visitsList.innerHTML = `<p style="margin:0;color:#5b678c;font-weight:700;">لم تسجّل أي زيارات في جوازك بعد. أضف منشورًا بخروجة ومكان جديد من صفحتك لتسجيل الزيارة وكسب نقاط XP!</p>`;
      } else {
        visitsList.innerHTML = visits
          .map(
            (v) => `
              <div class="passport-row">
                <div>
                  <a href="pages/place.html?id=${encodeURIComponent(v.place_id)}" style="font-weight:800;color:var(--navy);text-decoration:none;">
                    ${v.is_hidden_spot ? "🗝️" : "📍"} ${escapeHtml(v.place_name)}
                  </a>
                  <div style="font-size:0.82rem;color:#5b678c;">
                    ${v.area_name ? `${escapeHtml(v.area_name)} · ` : ""}${escapeHtml(formatDateAr(v.visited_at))}
                  </div>
                </div>
                <span class="passport-xp-pill">+${Number(v.xp_awarded || 0)} XP</span>
              </div>
            `,
          )
          .join("");
      }
    }

    const xpList = byId("passport-xp-list");
    if (xpList) {
      if (!xpLogs.length) {
        xpList.innerHTML = `<p style="margin:0;color:#5b678c;font-weight:700;">لا توجد نقاط خبرة مسجّلة حتى الآن.</p>`;
      } else {
        xpList.innerHTML = xpLogs
          .map(
            (x) => `
              <div class="passport-row">
                <div>
                  <strong>${escapeHtml(x.description)}</strong>
                  <div style="font-size:0.8rem;color:#5b678c;">${escapeHtml(formatDateAr(x.created_at))}</div>
                </div>
                <span class="passport-xp-pill">+${Number(x.xp_amount || 0)} XP</span>
              </div>
            `,
          )
          .join("");
      }
    }
  }

  window.SpotlyPassport = { load: loadPassport };

  document.addEventListener("spotly:passport-updated", () => {
    const uid = window.SpotlyAuth?.getState()?.user?.id;
    if (uid) loadPassport(uid);
  });
})();
