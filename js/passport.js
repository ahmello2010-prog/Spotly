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
    partner: `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m11 17 2 2a1 1 0 1 0 3-3"/><path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4"/><path d="m21 3 1 11h-2"/><path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"/><path d="M3 4h8"/></svg>`,
    ambassador: `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>`,
    award: `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/></svg>`,
  };

  const CONTRIBUTION_BADGE_DEFAULTS = [
    {
      id: "spotly_partner",
      name_ar: "شريك Spotly",
      description_ar: "مبروك بقى ليك بصمة معانا .. اول مكان من اقتراحك بقى متاح للناس",
      level_rank: 6,
      required_approved_places: 1,
    },
    {
      id: "spotly_ambassador",
      name_ar: "سفير Spotly",
      description_ar: "مبروك بقيت سفير رسمي للمنصة و ليك اشتراك سبوتلي بريميوم اول شهرين مجانا كمكافأة",
      level_rank: 7,
      required_approved_places: 20,
    },
  ];

  function getBadgeSvg(badgeId) {
    const map = {
      first_step: SVG_ICONS.pin,
      first_post: SVG_ICONS.sparkles,
      beginner_explorer: SVG_ICONS.compass,
      city_explorer: SVG_ICONS.map,
      hidden_hunter: SVG_ICONS.key,
      exploration_legend: SVG_ICONS.crown,
      spotly_partner: SVG_ICONS.partner,
      spotly_ambassador: SVG_ICONS.ambassador,
    };
    return map[badgeId] || SVG_ICONS.award;
  }

  function mergeBadgesList(dbBadges = []) {
    const merged = new Map();
    for (const row of Array.isArray(dbBadges) ? dbBadges : []) {
      if (row?.id) merged.set(row.id, row);
    }
    for (const def of CONTRIBUTION_BADGE_DEFAULTS) {
      if (!merged.has(def.id)) {
        merged.set(def.id, def);
      }
    }
    return [...merged.values()].sort((a, b) => Number(a.level_rank || 0) - Number(b.level_rank || 0));
  }

  function updatePremiumAmbassadorBanner({ hasAmbassador, approvedPlacesCount }) {
    const banner = byId("premium-ambassador-banner");
    if (!banner) return;

    if (hasAmbassador) {
      banner.className = "prof-premium-ambassador prof-premium-ambassador--earned";
      banner.innerHTML = `
        <strong>مبروك يا سفير Spotly! مكافأتك محفوظة</strong>
        <p>
          حصلت على وسام <strong>سفير Spotly</strong> بعد اعتماد ${Number(approvedPlacesCount || 20)} مكانًا من اقتراحاتك،
          وليك اشتراك <strong>Spotly Premium أول شهرين مجانًا</strong> كمكافأة.
          <span class="prof-premium-ambassador__note">تنويه: لسه باقة بريميوم مش جاهزة لسه — مكافأتك محفوظة في حسابك وهيتم تفعيلها فور إطلاق الباقة رسميًا.</span>
        </p>
      `;
      banner.hidden = false;
      return;
    }

    const current = Math.max(0, Math.min(20, Number(approvedPlacesCount || 0)));
    banner.className = "prof-premium-ambassador";
    banner.innerHTML = `
      <strong>مكافأة سفير Spotly: أول شهرين بريميوم مجانًا</strong>
      <p>
        اقترح 20 مكانًا وتتم الموافقة عليهم لتحصل على وسام <strong>سفير Spotly</strong> واشتراك أول شهرين مجانًا
        (تقدّمك الحالي: <strong>${current} / 20</strong> مكان معتمد).
        <span class="prof-premium-ambassador__note">تنويه: لسه باقة بريميوم مش جاهزة لسه — عند فتح الوسام هتتحفظ مكافأتك لوقت إطلاق الباقة.</span>
      </p>
    `;
    banner.hidden = false;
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
    const badges = mergeBadgesList(badgesRes.data || []);
    let earnedRows = earnedRes.data || [];
    let earnedMap = new Map(earnedRows.map((b) => [b.badge_id, b.earned_at]));
    const visits = visitsRes.data || [];
    const xpLogs = xpRes.data || [];
    const approvedPlacesCount = Number(summary.approved_places_count ?? 0);

    // Ensure server-side earned badges stay synced if user already has approved places
    if (
      (approvedPlacesCount >= 1 && !earnedMap.has("spotly_partner")) ||
      (approvedPlacesCount >= 20 && !earnedMap.has("spotly_ambassador"))
    ) {
      try {
        await client.rpc("sync_my_badges");
        const refreshed = await client.from("user_badges").select("badge_id, earned_at").eq("user_id", userId);
        if (Array.isArray(refreshed.data)) {
          earnedRows = refreshed.data;
          earnedMap = new Map(earnedRows.map((b) => [b.badge_id, b.earned_at]));
        }
      } catch {
        // Ignore if migration 15 hasn't been applied yet
      }
    }

    const hasAmbassador = Boolean(summary.has_ambassador_reward || earnedMap.has("spotly_ambassador"));
    updatePremiumAmbassadorBanner({ hasAmbassador, approvedPlacesCount });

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
          const requiredApproved = Number(
            b.required_approved_places ??
              (b.id === "spotly_partner" ? 1 : b.id === "spotly_ambassador" ? 20 : 0),
          );
          const isContributionBadge = requiredApproved > 0;
          const progressCount = Math.min(approvedPlacesCount, requiredApproved);
          const progressPct = requiredApproved > 0 ? Math.min(100, Math.round((progressCount / requiredApproved) * 100)) : 0;

          const progressHtml = isContributionBadge
            ? `
              <div class="badge-card__progress">
                <span class="badge-card__progress-label">الأماكن المعتمدة: ${progressCount} / ${requiredApproved}</span>
                <div class="badge-card__progress-bar" aria-hidden="true">
                  <span class="badge-card__progress-fill" style="width:${progressPct}%"></span>
                </div>
              </div>
            `
            : "";

          const ambassadorNoticeHtml =
            b.id === "spotly_ambassador"
              ? `
                <p class="badge-card__notice" role="note">
                  تنويه: لسه باقة Spotly Premium مش جاهزة لسه — ${
                    isEarned
                      ? "مكافأتك (أول شهرين مجانًا) محفوظة في حسابك وهيتم تفعيلها تلقائيًا فور إطلاق الباقة."
                      : "عند فتح الوسام هتتحفظ مكافأتك (أول شهرين مجانًا) وتتفعل فور إطلاق الباقة."
                  }
                </p>
              `
              : "";

          return `
            <article class="badge-card ${isEarned ? "badge-card--earned" : "badge-card--locked"}${
              b.id === "spotly_ambassador" ? " badge-card--ambassador" : ""
            }">
              <div class="badge-card__icon">${getBadgeSvg(b.id)}</div>
              <h3 class="badge-card__title">${escapeHtml(b.name_ar)}</h3>
              <p class="badge-card__desc">${escapeHtml(b.description_ar)}</p>
              ${progressHtml}
              ${ambassadorNoticeHtml}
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
