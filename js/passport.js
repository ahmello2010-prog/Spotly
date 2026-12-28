/* ===== SPOTLY — Exploration Passport, XP & Badges ===== */
(() => {
  const supa = window.SpotlySupabase;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const byId = (id) => document.getElementById(id);

  const SVG_ICONS = {
    pin: `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z"/><circle cx="12" cy="10" r="3"/></svg>`,
    key: `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></svg>`,
    compass: `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/></svg>`,
    map: `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></svg>`,
    crown: `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7zm3 16h14"/></svg>`,
    sparkles: `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>`,
    award: `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/></svg>`,
  };

  function getBadgeSvg(badgeId) {
    const map = {
      first_step: SVG_ICONS.pin,
      first_post: SVG_ICONS.sparkles,
      beginner_explorer: SVG_ICONS.compass,
      city_explorer: SVG_ICONS.map,
      hidden_hunter: SVG_ICONS.key,
      exploration_legend: SVG_ICONS.crown,
    };
    return map[badgeId] || SVG_ICONS.award;
  }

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
              <div class="badge-card__icon">${getBadgeSvg(b.id)}</div>
              <h3 class="badge-card__title">${escapeHtml(b.name_ar)}</h3>
              <p class="badge-card__desc">${escapeHtml(b.description_ar)}</p>
              <span class="badge-card__status ${isEarned ? "is-earned" : ""}">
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
                  <a href="pages/place.html?id=${encodeURIComponent(v.place_id)}" style="font-weight:800;color:var(--navy);text-decoration:none;display:inline-flex;align-items:center;gap:6px;">
                    ${v.is_hidden_spot ? SVG_ICONS.key : SVG_ICONS.pin}<span>${escapeHtml(v.place_name)}</span>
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
