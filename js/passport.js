/* ===== SPOTLY — Exploration Passport, 12 Levels & Badges ===== */
(() => {
  const supa = window.SpotlySupabase;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const byId = (id) => document.getElementById(id);

  const TOP_EXPLORER_CREST_SVG =
    supa?.TOP_EXPLORER_CREST_SVG ||
    `<svg class="sp-crest-ic" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2 14.9 7.6 21 6.5 18.6 14.5H5.4L3 6.5 9.1 7.6 12 2ZM5.5 17h13a1.5 1.5 0 0 1 0 3h-13a1.5 1.5 0 0 1 0-3Z"/></svg>`;

  const SPOTLY_LEVELS = supa?.SPOTLY_LEVELS || [
    { level: 1, name: "مبتدئ", minXp: 0 },
    { level: 2, name: "مستكشف", minXp: 200 },
    { level: 3, name: "هاوي خروجات", minXp: 500 },
    { level: 4, name: "اجتماعي", minXp: 950 },
    { level: 5, name: "صانع ذكريات", minXp: 1550 },
    { level: 6, name: "خبير أماكن", minXp: 2300 },
    { level: 7, name: "مكتشف المدينة", minXp: 3200 },
    { level: 8, name: "نجم Spotly", minXp: 4250 },
    { level: 9, name: "ملهم الخروجات", minXp: 5450 },
    { level: 10, name: "قائد المجتمع", minXp: 6800 },
    { level: 11, name: "مستكشف أول", minXp: 8300 },
    { level: 12, name: "أيقونة Spotly", minXp: 10000, isTopRank: true },
  ];

  const LEVEL_NOTES = [
    "إجمالي الحد الأقصى للمستويات: 10,000 نقطة.",
    "النقاط تراكمية ولا تُصفّر عند الانتقال لمستوى جديد.",
    "يتم احتساب جميع مصادر النقاط ضمن التقدم، سواء نشر بوستات الخروجات أو إكمال التحديات والمهام.",
    "كل مستوى يتطلب نقاطًا أكثر من المستوى السابق، لضمان تدرج الصعوبة وقيمة الوصول للمستويات العليا.",
  ];

  let latestTotalXp = 0;

  function formatXpNumber(val) {
    const n = Math.max(0, Math.floor(Number(val || 0)));
    return n.toLocaleString("en-US");
  }

  function resolveSpotlyLevel(xp) {
    const totalXp = Math.max(0, Math.floor(Number(xp || 0)));
    let currentIndex = 0;
    for (let i = 0; i < SPOTLY_LEVELS.length; i++) {
      if (totalXp >= SPOTLY_LEVELS[i].minXp) {
        currentIndex = i;
      }
    }
    const current = SPOTLY_LEVELS[currentIndex];
    const next = currentIndex < SPOTLY_LEVELS.length - 1 ? SPOTLY_LEVELS[currentIndex + 1] : null;
    const remainingToNext = next ? Math.max(0, next.minXp - totalXp) : 0;
    const span = next ? Math.max(1, next.minXp - current.minXp) : 1;
    const progressPct = next ? Math.min(100, Math.max(0, Math.round(((totalXp - current.minXp) / span) * 100))) : 100;

    return {
      current,
      next,
      index: currentIndex,
      totalXp,
      remainingToNext,
      progressPct,
    };
  }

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

  function renderLevelsSheet(xpVal) {
    const body = byId("prof-levels-sheet-body");
    if (!body) return;

    const info = resolveSpotlyLevel(xpVal);
    const nextHint = info.next
      ? `متبقي <strong>${formatXpNumber(info.remainingToNext)} نقطة</strong> للوصول إلى <strong>${escapeHtml(info.next.name)}</strong>`
      : `وصلت إلى أعلى مستوى في Spotly!`;

    const rowsHtml = SPOTLY_LEVELS.map((lvl, idx) => {
      const isCurrent = idx === info.index;
      const isReached = info.totalXp >= lvl.minXp;
      const isTopRank = lvl.level === 12;
      const stateClass = `${isCurrent ? "is-current" : isReached ? "is-reached" : "is-upcoming"}${
        isTopRank ? " prof-levels-row--top" : ""
      }`;
      const badgeText = isCurrent
        ? "مستواك الحالي"
        : isReached
          ? "تم الوصول"
          : `${formatXpNumber(lvl.minXp)} نقطة`;

      return `
        <div class="prof-levels-row ${stateClass}">
          <div class="prof-levels-row__main">
            <span class="prof-levels-row__num${isTopRank ? " is-crest" : ""}" aria-hidden="true">${
              isTopRank ? TOP_EXPLORER_CREST_SVG : lvl.level
            }</span>
            <div class="prof-levels-row__text">
              <strong>
                ${escapeHtml(lvl.name)}
                ${isTopRank ? `<span class="prof-top-rank-tag">شارة القمة</span>` : ""}
              </strong>
              <span>بداية من ${formatXpNumber(lvl.minXp)} نقطة</span>
            </div>
          </div>
          <span class="prof-levels-row__status">${badgeText}</span>
        </div>
      `;
    }).join("");

    const notesHtml = LEVEL_NOTES.map((note) => `<li>${escapeHtml(note)}</li>`).join("");

    body.innerHTML = `
      <div class="prof-levels-summary${info.current.level === 12 ? " is-top-rank" : ""}">
        <div class="prof-levels-summary__top">
          <div>
            <span class="prof-levels-summary__label">المستوى ${info.current.level} من 12</span>
            <strong class="prof-levels-summary__title">
              ${info.current.level === 12 ? `<span class="prof-top-rank-crest">${TOP_EXPLORER_CREST_SVG}</span>` : ""}
              ${escapeHtml(info.current.name)}
            </strong>
          </div>
          <span class="prof-levels-summary__xp">${formatXpNumber(info.totalXp)} XP</span>
        </div>
        <div class="prof-levels-summary__bar" aria-hidden="true">
          <span class="prof-levels-summary__fill" style="width:${info.progressPct}%"></span>
        </div>
        <p class="prof-levels-summary__hint">${nextHint}</p>
      </div>

      <div class="prof-levels-list" role="list" aria-label="قائمة مستويات Spotly الـ 12">
        ${rowsHtml}
      </div>

      <div class="prof-levels-notes">
        <h3>ملاحظات نظام المستويات</h3>
        <ul>${notesHtml}</ul>
      </div>
    `;
  }

  function closeLevelsSheet() {
    const sheet = byId("prof-levels-sheet");
    const backdrop = byId("prof-levels-sheet-backdrop");
    if (!sheet) return;
    sheet.classList.remove("is-open");
    if (backdrop) backdrop.hidden = true;
    document.body.style.overflow = "";
    setTimeout(() => {
      if (!sheet.classList.contains("is-open")) {
        sheet.hidden = true;
      }
    }, 260);
  }

  function openLevelsSheet() {
    const sheet = byId("prof-levels-sheet");
    const backdrop = byId("prof-levels-sheet-backdrop");
    if (!sheet) return;
    const domXp = Number(byId("prof-total-xp")?.textContent?.replace(/,/g, "") || latestTotalXp || 0);
    renderLevelsSheet(Number.isFinite(domXp) ? domXp : latestTotalXp);
    if (backdrop) backdrop.hidden = false;
    sheet.hidden = false;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => {
      sheet.classList.add("is-open");
    });
  }

  function initLevelsSheetEvents() {
    const triggerBtn = byId("prof-level-card-btn");
    const closeBtn = byId("prof-levels-sheet-close");
    const backdrop = byId("prof-levels-sheet-backdrop");
    if (triggerBtn && !triggerBtn.dataset.boundLevels) {
      triggerBtn.dataset.boundLevels = "1";
      triggerBtn.addEventListener("click", openLevelsSheet);
    }
    if (closeBtn && !closeBtn.dataset.boundLevels) {
      closeBtn.dataset.boundLevels = "1";
      closeBtn.addEventListener("click", closeLevelsSheet);
    }
    if (backdrop && !backdrop.dataset.boundLevels) {
      backdrop.dataset.boundLevels = "1";
      backdrop.addEventListener("click", closeLevelsSheet);
    }
    if (!document.documentElement.dataset.boundLevelsEsc) {
      document.documentElement.dataset.boundLevelsEsc = "1";
      document.addEventListener("keydown", (e) => {
        const sheet = byId("prof-levels-sheet");
        if (e.key === "Escape" && sheet && !sheet.hidden) {
          closeLevelsSheet();
        }
      });
    }
  }

  async function loadPassport(userId) {
    initLevelsSheetEvents();
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client || !userId) return;

    const [summaryRes, badgesRes, earnedRes] = await Promise.all([
      client.rpc("get_user_passport_summary", { p_user_id: userId }),
      client.from("badges").select("*").order("level_rank", { ascending: true }),
      client.from("user_badges").select("badge_id, earned_at").eq("user_id", userId),
    ]);

    const summary = summaryRes.data || {};
    const badges = mergeBadgesList(badgesRes.data || []);
    let earnedRows = earnedRes.data || [];
    let earnedMap = new Map(earnedRows.map((b) => [b.badge_id, b.earned_at]));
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

    latestTotalXp = Math.max(0, Number(summary.total_xp ?? 0));
    const levelInfo = resolveSpotlyLevel(latestTotalXp);
    const levelCardBtn = byId("prof-level-card-btn");
    const levelNameEl = byId("prof-level-name");
    if (levelCardBtn) {
      levelCardBtn.classList.toggle("prof-stat--top-explorer", levelInfo.current.level === 12);
    }
    if (levelNameEl) {
      levelNameEl.innerHTML =
        levelInfo.current.level === 12
          ? `<span class="prof-top-rank-inline">${TOP_EXPLORER_CREST_SVG}<span>${escapeHtml(levelInfo.current.name)}</span></span>`
          : escapeHtml(levelInfo.current.name);
    }
    if (byId("prof-total-xp")) byId("prof-total-xp").textContent = formatXpNumber(latestTotalXp);
    if (byId("prof-visits-count")) byId("prof-visits-count").textContent = String(summary.visits_count ?? 0);
    if (byId("prof-badges-count")) byId("prof-badges-count").textContent = String(earnedMap.size);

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
  }

  initLevelsSheetEvents();

  window.SpotlyPassport = {
    load: loadPassport,
    levels: SPOTLY_LEVELS,
    resolveLevel: resolveSpotlyLevel,
    openLevelsSheet,
    closeLevelsSheet,
  };

  document.addEventListener("spotly:passport-updated", () => {
    const uid = window.SpotlyAuth?.getState()?.user?.id;
    if (uid) loadPassport(uid);
  });
})();
