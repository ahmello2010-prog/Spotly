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

  const BATCH_STORAGE_PREFIX = "spotly_mystery_batch_v1:";
  const SEEN_STORAGE_PREFIX = "spotly_mystery_seen_v1:";
  const CHOSEN_PLACE_STORAGE_KEY = "spotly_mystery_chosen_place_v1";
  const FALLBACK_REPEAT_PROBABILITY = 0.01;
  const FALLBACK_BATCH_DURATION_MS = 24 * 60 * 60 * 1000;
  const SUPPORTED_CATEGORIES = new Set([
    "cafe",
    "cafe_complex",
    "restaurant",
    "park",
    "attraction",
    "entertainment",
    "cinema",
    "theater",
    "mall",
    "sports",
  ]);
  const GENERIC_UNSUITABLE_RE =
    /^(?:مطعم|كافيه|كافية|مقهى|مقهي|قهوة|قهوه|ملعب(?:\s*تدريب)?(?:\s*\d+)?|مركز\s*شباب|نادي\s*رياضي|حديقة|حديقه|سوق|مول|سينما|مسرح|حالة\s*\d*|test|unnamed|cafe|coffee|coffee\s*shop|restaurant|cafeteria|snack\s*bar|pool\s*bar|beach\s*bar|main\s*restaurant|lobby\s*bar|bakery|small\s*shop|small\s*cafe|local\s*market|open\s*market|shopping\s*center|shopping\s*centre|juice\s*bar|gym|health\s*club(?:\s*&\s*gym)?|olympic\s*swimming\s*pool|egyptian\s*cafe|italian\s*restaurant|chinese\s*restaurant|grill\s*restaurant|fast\s*food|kids\s*area|swimming\s*pool|bar|lounge)$/i;
  const OFFSHORE_HAZARD_RE =
    /(?:\bdive\s*(?:site|spot|cent(?:re|er)|club)\b|\bdivers\b|\bwreck\b|\breef\b|\bdugong\b|\bshaab\b|\babu\s*dabab\b|\bgotta\s*abu\s*ramada\b|\belphinstone\b|\bras\s*bob\b|موقع\s*الغوص)/i;
  const HARD_EXCLUDED_RE =
    /(صرف|محطة\s*محولات|مدفن|مقابر|مخر\s*سيل|سحارة|ماسورة|مزلقان|سفارة|قنصلية|\bembassy\b|\bconsulate\b|\bhospital\b|مستشفى|مستشفي|ديوان\s*محافظة|قسم\s*شرطة|مرور|محكمة|نيابة|إسمنت|خضروات|فواكه|لحوم|بيع\s*الحيوانات)/i;
  const HOTEL_ONLY_RE = /^(?:hotel|resort|فندق|منتجع)\b|\b(?:hotel|resort)\s*$/i;

  function cryptoRandomFloatClient() {
    if (window.crypto?.getRandomValues) {
      const arr = new Uint32Array(1);
      window.crypto.getRandomValues(arr);
      return arr[0] / 4294967296;
    }
    return Math.random();
  }

  function makeUuidClient() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = Math.floor(cryptoRandomFloatClient() * 16);
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function haversineKmClient(lat1, lng1, lat2, lng2) {
    if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return Infinity;
    const toRad = (d) => (d * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const s1 = Math.sin(dLat / 2);
    const s2 = Math.sin(dLng / 2);
    const h = s1 * s1 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * s2 * s2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function resolveGovAndAreaClient(lat, lng, existingGov = "", existingArea = "") {
    const govs = window.WTPEgyptLocations?.GOVERNORATES || [];
    let bestGov = null;
    let bestArea = null;
    let bestDist = Infinity;
    for (const gov of govs) {
      const areas = Array.isArray(gov.areas) ? gov.areas : [];
      for (const area of areas) {
        const d = haversineKmClient(lat, lng, Number(area.lat), Number(area.lng));
        if (d < bestDist) {
          bestDist = d;
          bestArea = area;
          bestGov = gov;
        }
      }
    }
    return {
      governorateName: String(existingGov || "").trim() || bestGov?.name || "مصر",
      areaName: String(existingArea || "").trim() || bestArea?.name || bestGov?.name || "وسط المدينة",
      nearestAreaDistKm: bestDist,
    };
  }

  function resolveGovernorateFromCoordsClient(lat, lng) {
    const govs = window.WTPEgyptLocations?.GOVERNORATES || [];
    if (!isWithinEgyptClient(lat, lng) || !govs.length) return null;
    let bestGov = null;
    let bestDist = Infinity;
    for (const gov of govs) {
      const areas = Array.isArray(gov.areas) ? gov.areas : [];
      for (const area of areas) {
        const d = haversineKmClient(lat, lng, Number(area.lat), Number(area.lng));
        if (d < bestDist) {
          bestDist = d;
          bestGov = gov;
        }
      }
      if (!areas.length) {
        const d = haversineKmClient(lat, lng, Number(gov.lat), Number(gov.lng));
        if (d < bestDist) {
          bestDist = d;
          bestGov = gov;
        }
      }
    }
    if (bestGov && Array.isArray(bestGov.bbox)) {
      const [s, w, n, e] = bestGov.bbox;
      if (!(lat >= s && lat <= n && lng >= w && lng <= e)) {
        const insideGov = govs.find((g) => {
          if (!Array.isArray(g.bbox)) return false;
          const [gs, gw, gn, ge] = g.bbox;
          return lat >= gs && lat <= gn && lng >= gw && lng <= ge;
        });
        if (insideGov && bestDist > 12) {
          bestGov = insideGov;
        }
      }
    }
    return bestGov;
  }

  function isWithinEgyptClient(lat, lng) {
    return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 21.5 && lat <= 31.9 && lng >= 24.5 && lng <= 37.2;
  }

  function isVerifiedSafePlaceClient(place, nearestAreaDistKm = 0) {
    if (!place || typeof place !== "object") return false;
    const id = String(place.id || "").trim();
    const name = String(place.name || place.name_ar || place.name_en || "").trim();
    const lat = Number(place.lat);
    const lng = Number(place.lng);
    const category = String(place.category || "").trim().toLowerCase();
    if (!id || id.toLowerCase().startsWith("custom:")) return false;
    if (!name || name.length < 3) return false;
    if (!SUPPORTED_CATEGORIES.has(category)) return false;
    if (!isWithinEgyptClient(lat, lng) || nearestAreaDistKm > 30) return false;
    if (place.access_private === true || place.verification?.hardRejected === true) return false;

    const allNames = [place.name, place.name_ar, place.name_en].filter(Boolean).join(" ").trim();
    if (GENERIC_UNSUITABLE_RE.test(name) || /^nice\s+view\s+towards\b/i.test(name)) return false;
    if (OFFSHORE_HAZARD_RE.test(allNames) || HARD_EXCLUDED_RE.test(allNames)) return false;
    if (window.WTPOverpass?.isBannedCompanyMarketOrCenter?.(place)) return false;
    if (
      /(?:^|[\s\-_/().,،؛"'])(?:ال|ل|ب|ك|و|ف|وال|بال|كال|لل|فلل)?شرك(?:ة|ه|ات|ت[يكنه]?)(?=[\s\-_/().,،؛"']|$)|(?:^|[\s\-_/().,،؛"'])(?:ال|ل|ب|و)?(?:سوق|أسواق|اسواق|سويقة|سويقه|بازار|ماركت|مركز(?:ين)?\s+(?:[\p{L}\p{N}]+\s+){0,2}(?:ال)?تجار[يى]|مراكز\s+(?:[\p{L}\p{N}]+\s+){0,2}(?:ال)?تجاري[ةه]|مجمع\s+(?:[\p{L}\p{N}]+\s+){0,2}(?:ال)?تجار[يى])(?=[\s\-_/().,،؛"']|$)|\b(?:market|markets|marketplace|souk|souq|bazar|bazaar|supermarket|hypermarket|shopping\s*(?:cent(?:re|er)|area|arcade))\b/iu.test(
        allNames,
      )
    ) {
      return false;
    }

    const tags = place.osm_tags || {};
    if (tags.amenity === "marketplace" || tags.shop === "department_store" || tags.company) return false;
    if (
      tags.amenity === "dive_centre" ||
      ((tags.tourism === "hotel" || tags.tourism === "resort" || HOTEL_ONLY_RE.test(name)) && category !== "entertainment")
    ) {
      return false;
    }
    if (
      String(tags.junction || "").toLowerCase() === "roundabout" ||
      String(tags.junction || "").toLowerCase() === "circular" ||
      String(tags.highway || "").toLowerCase() === "turning_circle" ||
      ((String(tags.landuse || "").toLowerCase() === "grass" ||
        String(tags.landuse || "").toLowerCase() === "village_green") &&
        !tags.tourism &&
        !tags.amenity &&
        !tags.shop) ||
      (/(?:^|\s)(?:دوار|صيني[ةه]|صينيه|تقاطع|مفترق|جزير[ةه]\s*خضراء|مسطح\s*أخضر|مساح[ةه]\s*خضراء|roundabout|traffic\s*(?:circle|island)|green\s*(?:belt|median|island))(?:\s|$)/i.test(
        allNames,
      ) &&
        !["cafe", "cafe_complex", "restaurant", "mall", "cinema", "theater", "entertainment"].includes(category))
    ) {
      return false;
    }

    if (
      place.sourceType === "verified-curated" ||
      (String(place.source || "").toLowerCase().includes("curated") && place.coordinatesVerified === true)
    ) {
      return place.coordinatesVerified === true;
    }
    if (place.source === "community") return true;

    const status = place.quality?.status;
    if (status !== "verified" && status !== "limited_data") return false;
    if (place.quality?.suitableForOuting !== true) return false;
    if (place.quality?.existenceConfidence?.level === "low") return false;
    const visitStatus = place.quality?.visitability?.status;
    if (visitStatus === "closed" || visitStatus === "restricted") return false;
    if (status !== "verified" && visitStatus === "unknown") {
      const hasDetail = Boolean(
        place.address ||
          place.website ||
          place.phone ||
          place.opening_hours ||
          tags.check_date ||
          tags.historic ||
          tags.tourism === "museum" ||
          tags.tourism === "viewpoint",
      );
      if (!hasDetail) return false;
    }
    return true;
  }

  function inferDifficultyClient(place) {
    const cat = String(place?.category || "").toLowerCase();
    if (cat === "attraction" || cat === "sports" || cat === "park") {
      return place?.verification?.reasons?.includes("wikidata") ? "medium" : "hard";
    }
    if (cat === "cafe" || cat === "restaurant") return "easy";
    return "medium";
  }

  function formatFallbackBatchForClient(batch) {
    if (!batch) return null;
    const remHours = Math.max(1, Math.ceil(Math.max(0, Date.parse(batch.expires_at) - Date.now()) / (60 * 60 * 1000)));
    return {
      id: batch.id,
      status: batch.status,
      chosen_challenge_id: batch.chosen_challenge_id || null,
      completion_post_id: batch.completion_post_id || null,
      activated_at: batch.activated_at,
      expires_at: batch.expires_at,
      retry_after_hours: remHours,
      challenges: (batch.items || []).map((item) => {
        const isChosen = batch.chosen_challenge_id === item.id;
        const isLocked = Boolean(batch.chosen_challenge_id && batch.chosen_challenge_id !== item.id);
        const isCompleted = batch.status === "completed" && isChosen;
        return {
          id: item.id,
          category: item.category,
          area_name: item.area_name,
          governorate_name: item.governorate_name,
          difficulty: item.difficulty,
          xp_reward: 100,
          is_chosen: isChosen,
          is_locked: isLocked,
          is_completed: isCompleted,
          revealed: isChosen
            ? {
                place_id: item.place_id,
                lat: item.lat,
                lng: item.lng,
              }
            : null,
        };
      }),
    };
  }

  function readLocalBatch(userId) {
    if (!userId) return null;
    try {
      const raw = localStorage.getItem(`${BATCH_STORAGE_PREFIX}${userId}`);
      if (!raw) return null;
      const batch = JSON.parse(raw);
      if (!batch || Date.parse(batch.expires_at) <= Date.now()) return null;
      return batch;
    } catch {
      return null;
    }
  }

  function writeLocalBatch(userId, batch) {
    if (!userId || !batch) return;
    try {
      localStorage.setItem(`${BATCH_STORAGE_PREFIX}${userId}`, JSON.stringify(batch));
    } catch {
      // Ignore storage quota errors
    }
  }

  function persistChosenChallengePlace(userId, batch, item) {
    if (!userId || !batch || !item) return;
    try {
      localStorage.setItem(
        CHOSEN_PLACE_STORAGE_KEY,
        JSON.stringify({
          userId,
          batchId: batch.id,
          challengeId: item.id,
          expiresAt: batch.expires_at,
          place: {
            id: item.place_id,
            name: item.place_name,
            address: item.address || [item.area_name, item.governorate_name].filter(Boolean).join("، "),
            lat: item.lat,
            lng: item.lng,
            category: item.category,
            subcategory: item.category,
            area: item.area_name,
            governorateName: item.governorate_name,
            source: item.source || "OpenStreetMap",
            verified: true,
          },
        }),
      );
    } catch {
      // Ignore storage errors
    }
  }

  const GOV_OVERPASS_CACHE_PREFIX = "spotly_osm_gov_pool_v1:";

  function bboxesOverlap(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length < 4 || b.length < 4) return false;
    return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
  }

  function readGovOverpassCache(govId) {
    if (!govId) return [];
    try {
      const raw = localStorage.getItem(`${GOV_OVERPASS_CACHE_PREFIX}${govId}`);
      const parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed?.places) ? parsed.places : [];
    } catch {
      return [];
    }
  }

  function writeGovOverpassCache(govId, placesList) {
    if (!govId || !Array.isArray(placesList)) return;
    try {
      localStorage.setItem(
        `${GOV_OVERPASS_CACHE_PREFIX}${govId}`,
        JSON.stringify({ updatedAt: Date.now(), places: placesList.slice(0, 1200) }),
      );
    } catch {
      // Ignore storage quota
    }
  }

  async function buildClientVerifiedPool(hiddenIds, targetGov) {
    const overpass = window.WTPOverpass;
    const byId = new Map();

    // 1. Load ALL local tiles belonging to user's governorate (no arbitrary cap) + curated places
    const rawOsm = [];
    const curatedAdded = [];
    const [manifestRes, curatedRes] = await Promise.all([
      fetch("data/local/manifest.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("data/curated-places.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);

    if (manifestRes?.tiles && typeof manifestRes.tiles === "object") {
      const tileFilesSet = new Set();
      const govEntry = Array.isArray(manifestRes.governorates)
        ? manifestRes.governorates.find((g) => g.id === targetGov.id || g.name === targetGov.name)
        : null;
      for (const tileKey of govEntry?.tiles || []) {
        const meta = manifestRes.tiles[tileKey];
        if (meta?.file && Number(meta.count || 0) > 0) tileFilesSet.add(meta.file);
      }
      if (Array.isArray(targetGov.bbox)) {
        for (const [, meta] of Object.entries(manifestRes.tiles)) {
          if (meta?.file && Number(meta.count || 0) > 0 && bboxesOverlap(meta.bbox, targetGov.bbox)) {
            tileFilesSet.add(meta.file);
          }
        }
      }
      const tilePayloads = await Promise.all(
        [...tileFilesSet].map((file) =>
          fetch(`data/local/${file}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        ),
      );
      for (const tile of tilePayloads) {
        for (const p of tile?.places || []) {
          if (p?.id && !hiddenIds.has(String(p.id))) rawOsm.push(p);
        }
      }
    }

    // 2. Include cached & live OpenStreetMap Overpass queries across 4 random areas inside targetGov
    const cachedGovPlaces = readGovOverpassCache(targetGov.id);
    for (const cached of cachedGovPlaces) {
      if (cached?.id && !hiddenIds.has(cached.id) && String(cached.governorateName || "") === targetGov.name) {
        byId.set(cached.id, cached);
      }
    }

    if (overpass?.buildOverpassQuery && overpass?.postOverpass && overpass?.processElements && Array.isArray(targetGov.areas) && targetGov.areas.length) {
      const areaPool = targetGov.areas.slice();
      const pickedAreas = [];
      while (pickedAreas.length < 4 && areaPool.length > 0) {
        const idx = Math.floor(cryptoRandomFloatClient() * areaPool.length);
        pickedAreas.push(areaPool.splice(idx, 1)[0]);
      }
      await Promise.all(
        pickedAreas.map(async (area) => {
          try {
            const q = overpass.buildOverpassQuery(area.lat, area.lng, 7500);
            const json = await overpass.postOverpass(q, { timeoutMs: 4500, maxConcurrent: 1 });
            if (Array.isArray(json?.elements)) {
              const processed = overpass.processElements(json.elements, { lat: area.lat, lng: area.lng });
              for (const p of processed?.places || []) {
                if (p?.id && !hiddenIds.has(String(p.id))) {
                  rawOsm.push({ ...p, governorateName: targetGov.name, district: p.district || area.name, _fromLiveOverpass: true });
                }
              }
            }
          } catch {
            // Non-blocking: local tiles + curated + Supabase + cache guarantee verified results
          }
        }),
      );
    }

    // Apply Spotly source verification to OSM places
    const evaluatedOsm = overpass?.applySourceVerification
      ? await overpass.applySourceVerification(rawOsm)
      : rawOsm;

    const liveOsmDiscovered = [];
    for (const p of evaluatedOsm) {
      const id = String(p?.id || "").trim();
      if (!id || hiddenIds.has(id) || byId.has(id)) continue;
      const lat = Number(p.lat);
      const lng = Number(p.lng);
      const loc = resolveGovAndAreaClient(lat, lng, p.governorateName, p.district || p.city);
      if (loc.governorateName !== targetGov.name) continue;
      if (!isVerifiedSafePlaceClient(p, loc.nearestAreaDistKm)) continue;
      const entry = {
        id,
        name: String(p.name || p.name_ar || p.name_en).trim(),
        category: String(p.category).toLowerCase(),
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        governorateName: loc.governorateName,
        areaName: loc.areaName,
        address: String(p.address || "").trim() || [loc.areaName, loc.governorateName].filter(Boolean).join("، "),
        difficulty: inferDifficultyClient(p),
        source: p.source || "OpenStreetMap",
        ...(p.osm_tags && Object.keys(p.osm_tags).length ? { osm_tags: p.osm_tags } : {}),
      };
      byId.set(id, entry);
      if (p._fromLiveOverpass) liveOsmDiscovered.push(entry);
    }

    if (liveOsmDiscovered.length > 0) {
      const mergedCacheMap = new Map(cachedGovPlaces.map((pl) => [pl.id, pl]));
      for (const pl of liveOsmDiscovered) mergedCacheMap.set(pl.id, pl);
      writeGovOverpassCache(targetGov.id, [...mergedCacheMap.values()]);
    }

    // 3. Curated verified places in targetGov
    const curatedList = Array.isArray(curatedRes) ? curatedRes : Array.isArray(curatedRes?.places) ? curatedRes.places : [];
    for (const c of curatedList) {
      const id = String(c?.id || "").trim();
      if (!id || hiddenIds.has(id) || byId.has(id) || c.coordinatesVerified !== true) continue;
      const lat = Number(c.lat);
      const lng = Number(c.lng);
      const loc = resolveGovAndAreaClient(lat, lng, c.governorateName, c.district || c.city);
      if (loc.governorateName !== targetGov.name) continue;
      if (!isVerifiedSafePlaceClient(c, loc.nearestAreaDistKm)) continue;
      curatedAdded.push({
        id,
        name: String(c.name || c.name_ar || c.name_en).trim(),
        category: String(c.category).toLowerCase(),
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        governorateName: loc.governorateName,
        areaName: loc.areaName,
        address: String(c.address || "").trim() || [loc.areaName, loc.governorateName].filter(Boolean).join("، "),
        difficulty: inferDifficultyClient(c),
        source: "Curated Directory",
      });
    }
    for (const c of curatedAdded) byId.set(c.id, c);

    // 4. Community verified places from Supabase in targetGov
    const client = supa?.getClient ? supa.getClient() : null;
    if (client) {
      try {
        const { data: rows } = await client
          .from("places")
          .select("id,name_ar,name_en,category,governorate_name,area_name,address,lat,lng")
          .eq("is_trashed", false)
          .limit(300);
        for (const r of rows || []) {
          const id = String(r.id || "").trim();
          const name = String(r.name_ar || r.name_en || "").trim();
          const lat = Number(r.lat);
          const lng = Number(r.lng);
          if (!id || !name || hiddenIds.has(id) || byId.has(id)) continue;
          const loc = resolveGovAndAreaClient(lat, lng, r.governorate_name, r.area_name);
          if (loc.governorateName !== targetGov.name) continue;
          const cand = {
            id,
            name,
            name_ar: r.name_ar,
            name_en: r.name_en,
            category: String(r.category || "").toLowerCase(),
            lat,
            lng,
            source: "community",
          };
          if (!isVerifiedSafePlaceClient(cand, loc.nearestAreaDistKm)) continue;
          byId.set(id, {
            id,
            name,
            category: cand.category,
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
            governorateName: loc.governorateName,
            areaName: loc.areaName,
            address: String(r.address || "").trim() || [loc.areaName, loc.governorateName].filter(Boolean).join("، "),
            difficulty: inferDifficultyClient(cand),
            source: "community",
          });
        }
      } catch {
        // Optional enrichment
      }
    }

    return [...byId.values()];
  }

  function pickClientRandomPlaces(pool, seenSet, count = 4) {
    const unseen = [];
    const seen = [];
    for (const pl of pool) {
      if (seenSet.has(pl.id)) seen.push(pl);
      else unseen.push(pl);
    }
    const picked = [];
    const pickedIds = new Set();
    const target = Math.min(count, pool.length);
    for (let i = 0; i < target; i++) {
      const roll = cryptoRandomFloatClient();
      let arr = null;
      if (unseen.length > 0 && (seen.length === 0 || roll >= FALLBACK_REPEAT_PROBABILITY)) {
        arr = unseen;
      } else if (seen.length > 0) {
        arr = seen;
      } else if (unseen.length > 0) {
        arr = unseen;
      }
      if (!arr || !arr.length) break;
      const idx = Math.floor(cryptoRandomFloatClient() * arr.length);
      const chosen = arr.splice(Math.min(idx, arr.length - 1), 1)[0];
      if (chosen && !pickedIds.has(chosen.id)) {
        pickedIds.add(chosen.id);
        picked.push(chosen);
      }
    }
    return picked;
  }

  async function getCurrentUser() {
    try {
      await auth?.init?.();
    } catch {
      // Ignore init warning
    }
    const authUser = auth?.getState?.()?.user;
    if (authUser?.id) return authUser;

    const session = supa?.getSession ? await supa.getSession().catch(() => null) : null;
    if (session?.user?.id) return session.user;

    const client = supa?.getClient ? supa.getClient() : null;
    if (client?.auth?.getUser) {
      const { data } = await client.auth.getUser().catch(() => ({ data: null }));
      if (data?.user?.id) return data.user;
    }
    return null;
  }

  async function runClientChallengeFallback(endpoint, body = {}) {
    const user = await getCurrentUser();
    if (!user?.id) {
      if (endpoint === "/api/challenges/state") {
        return {
          status: 200,
          ok: true,
          data: { authenticated: false, can_activate: true, retry_after_hours: 0, active_batch: null },
        };
      }
      return {
        status: 401,
        ok: false,
        data: { ok: false, code: "unauthenticated", message: "سجّل دخولك أولًا." },
      };
    }

    if (endpoint === "/api/challenges/state") {
      const batch = readLocalBatch(user.id);
      if (!batch) {
        return {
          status: 200,
          ok: true,
          data: { authenticated: true, can_activate: true, retry_after_hours: 0, active_batch: null },
        };
      }
      const formatted = formatFallbackBatchForClient(batch);
      return {
        status: 200,
        ok: true,
        data: {
          authenticated: true,
          can_activate: false,
          retry_after_hours: formatted.retry_after_hours,
          active_batch: formatted,
        },
      };
    }

    if (endpoint === "/api/challenges/activate") {
      const existing = readLocalBatch(user.id);
      if (existing) {
        const formatted = formatFallbackBatchForClient(existing);
        return {
          status: 200,
          ok: true,
          data: {
            ok: false,
            code: "cooldown",
            retry_after_hours: formatted.retry_after_hours,
            active_batch: formatted,
            message: `أعد المحاولة بعد ${formatted.retry_after_hours} ساعة.`,
          },
        };
      }

      const nLat = body?.lat === null || body?.lat === undefined || body?.lat === "" ? NaN : Number(body.lat);
      const nLng = body?.lng === null || body?.lng === undefined || body?.lng === "" ? NaN : Number(body.lng);
      const userGov = resolveGovernorateFromCoordsClient(nLat, nLng);
      if (!userGov) {
        return {
          status: 400,
          ok: false,
          data: {
            ok: false,
            code: "location_required",
            message: "لازم تسمح بتحديد موقعك الجغرافي داخل مصر علشان نعرف محافظتك ونختار لك 4 خروجات فيها.",
          },
        };
      }

      const client = supa?.getClient ? supa.getClient() : null;
      const hiddenIds = new Set();
      const passportIds = [];
      if (client) {
        const [hidRes, visRes] = await Promise.all([
          Promise.resolve(client.rpc("get_public_hidden_place_ids")).catch(() => ({ data: null })),
          Promise.resolve(
            client.from("passport_visits").select("place_id").eq("user_id", user.id).limit(1000),
          ).catch(() => ({ data: null })),
        ]);
        for (const r of hidRes?.data || []) {
          if (r?.place_id) hiddenIds.add(String(r.place_id));
        }
        for (const r of visRes?.data || []) {
          if (r?.place_id) passportIds.push(String(r.place_id));
        }
      }

      const pool = await buildClientVerifiedPool(hiddenIds, userGov);
      if (!pool.length) {
        throw new Error(`لا توجد أماكن موثقة متاحة حاليًا في محافظة ${userGov.name}، أعد المحاولة بعد قليل.`);
      }

      let seenLocal = [];
      try {
        const rawSeen = localStorage.getItem(`${SEEN_STORAGE_PREFIX}${user.id}`);
        if (rawSeen) seenLocal = JSON.parse(rawSeen) || [];
      } catch {
        seenLocal = [];
      }
      const overpassApi = window.WTPOverpass;
      const seenSet = new Set([...seenLocal, ...passportIds]);
      let picked = [];
      if (overpassApi?.filterPlacesWithGemini) {
        const candidateBatch = pickClientRandomPlaces(pool, seenSet, 24);
        const filteredBatch = await overpassApi.filterPlacesWithGemini(candidateBatch, { maxPlaces: 24 });
        picked = filteredBatch.slice(0, 4);
        if (!picked.length) {
          picked = candidateBatch.slice(0, 4);
        }
      } else {
        picked = pickClientRandomPlaces(pool, seenSet, 4);
      }
      if (!picked.length) {
        throw new Error("تعذر اختيار أماكن عشوائية موثقة حاليًا.");
      }

      for (const p of picked) seenSet.add(p.id);
      try {
        localStorage.setItem(`${SEEN_STORAGE_PREFIX}${user.id}`, JSON.stringify([...seenSet].slice(-2500)));
      } catch {
        // Ignore storage quota
      }

      const nowMs = Date.now();
      const batch = {
        id: makeUuidClient(),
        user_id: user.id,
        governorate_name: userGov.name,
        status: "active",
        chosen_challenge_id: null,
        completion_post_id: null,
        activated_at: new Date(nowMs).toISOString(),
        expires_at: new Date(nowMs + FALLBACK_BATCH_DURATION_MS).toISOString(),
        items: picked.map((p) => ({
          id: makeUuidClient(),
          place_id: p.id,
          place_name: p.name,
          category: p.category,
          area_name: p.areaName,
          governorate_name: p.governorateName,
          address: p.address,
          lat: p.lat,
          lng: p.lng,
          difficulty: p.difficulty,
          source: p.source,
        })),
      };
      writeLocalBatch(user.id, batch);
      const formatted = formatFallbackBatchForClient(batch);
      return {
        status: 200,
        ok: true,
        data: {
          ok: true,
          retry_after_hours: 24,
          governorate_name: userGov.name,
          verified_pool_size: pool.length,
          active_batch: formatted,
          message: `تم تحديد محافظتك (${userGov.name}) واختيار 4 أماكن موثقة عشوائيًا في نطاق المحافظة من بين ${pool.length.toLocaleString("en-US")} مكان!`,
        },
      };
    }

    if (endpoint === "/api/challenges/choose") {
      const batch = readLocalBatch(user.id);
      if (!batch || (body?.batchId && batch.id !== String(body.batchId).trim())) {
        return {
          status: 404,
          ok: false,
          data: { ok: false, message: "انتهت مدة هذه التشكيلة أو غير موجودة. فعّل تحديًا جديدًا." },
        };
      }
      const targetId = String(body?.challengeId || "").trim();
      const targetItem = (batch.items || []).find((it) => it.id === targetId);
      if (!targetItem) {
        return {
          status: 400,
          ok: false,
          data: { ok: false, message: "هذا المكان لا ينتمي للتشكيلة الحالية." },
        };
      }
      if (batch.chosen_challenge_id && batch.chosen_challenge_id !== targetId) {
        return {
          status: 409,
          ok: false,
          data: { ok: false, message: "تم قفل باقي الأماكن بعد اختيارك الأول حتى انتهاء الـ 24 ساعة." },
        };
      }
      if (!batch.chosen_challenge_id) {
        batch.chosen_challenge_id = targetId;
        batch.status = "chosen";
        batch.chosen_at = new Date().toISOString();
        writeLocalBatch(user.id, batch);
      }
      persistChosenChallengePlace(user.id, batch, targetItem);
      return {
        status: 200,
        ok: true,
        data: {
          ok: true,
          active_batch: formatFallbackBatchForClient(batch),
          message: "تم كشف الإحداثيات وإغلاق باقي الأماكن! زُره وانشر صوره في بوست جديد لكسب +100 نقطة.",
        },
      };
    }

    throw new Error("تعذر الاتصال بخادم التحديات حاليًا.");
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

    let res = null;
    try {
      res = await makeRequest(token);
      if (res.status === 401) {
        const refreshedToken = await getAccessToken(true);
        if (refreshedToken && refreshedToken !== token) {
          res = await makeRequest(refreshedToken);
        }
      }
    } catch {
      res = null;
    }

    // If /api/challenges/* backend isn't mounted (e.g. static deployment on Vercel/GitHub Pages), use verified client fallback
    if (!res || res.status === 404 || res.status === 405 || res.status === 501 || res.status >= 502) {
      return runClientChallengeFallback(endpoint, body);
    }

    const ct = String(res.headers?.get?.("content-type") || "").toLowerCase();
    const payload = ct.includes("application/json") ? await res.json().catch(() => null) : null;
    if (!payload) {
      return runClientChallengeFallback(endpoint, body);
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

  async function requestUserLocationCoords() {
    const readSessionRealGps = () => {
      try {
        const raw = sessionStorage.getItem("wtp_real_gps_session");
        const parsed = raw ? JSON.parse(raw) : null;
        if (
          parsed &&
          Number.isFinite(Number(parsed.lat)) &&
          Number.isFinite(Number(parsed.lng)) &&
          (!parsed.ts || Date.now() - Number(parsed.ts) < 30 * 60 * 1000) &&
          isWithinEgyptClient(Number(parsed.lat), Number(parsed.lng))
        ) {
          return { lat: Number(parsed.lat), lng: Number(parsed.lng) };
        }
      } catch {
        // Ignore sessionStorage error
      }
      return null;
    };

    if (!navigator.geolocation?.getCurrentPosition) {
      const cached = readSessionRealGps();
      if (cached) return cached;
      throw new Error("متصفحك لا يدعم تحديد الموقع الجغرافي. يرجى استخدام متصفح يدعم GPS لتحديد محافظتك.");
    }

    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos?.coords?.latitude);
          const lng = Number(pos?.coords?.longitude);
          if (!isWithinEgyptClient(lat, lng)) {
            reject(new Error("موقعك الحالي خارج نطاق محافظات مصر المتاحة للتحديات حاليًا."));
            return;
          }
          try {
            sessionStorage.setItem("wtp_real_gps_session", JSON.stringify({ lat, lng, ts: Date.now() }));
          } catch {
            // Ignore sessionStorage quota
          }
          resolve({ lat, lng });
        },
        (err) => {
          if (err?.code === 1) {
            reject(
              new Error(
                "لازم تسمح بتحديد موقعك الجغرافي علشان نعرف محافظتك فقط ونختار لك 4 خروجات عشوائية جواها.",
              ),
            );
            return;
          }
          const cached = readSessionRealGps();
          if (cached) {
            resolve(cached);
            return;
          }
          reject(
            new Error(
              "تعذر تحديد موقعك الجغرافي حاليًا. تأكد من تشغيل خدمة الموقع (GPS) وحاول مرة أخرى.",
            ),
          );
        },
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 },
      );
    });
  }

  els.activateBtn?.addEventListener("click", async () => {
    setFeedback("");
    await auth.requireAuth(
      async () => {
        els.activateBtn.disabled = true;
        els.activateBtn.textContent = "جاري تحديد محافظتك من الموقع الجغرافي…";
        try {
          const coords = await requestUserLocationCoords();
          els.activateBtn.textContent = "جاري اختيار 4 أماكن موثقة عشوائيًا في محافظتك…";
          const { data } = await callChallengeApi("/api/challenges/activate", {
            method: "POST",
            body: { lat: coords.lat, lng: coords.lng },
          });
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
          updateActivateControl(currentState || {});
        }
      },
      {
        title: "تفعيل تحدي الأماكن الغامضة",
        message: "سجّل دخولك أولًا للحصول على 4 خروجات غامضة موثقة داخل محافظتك كل 24 ساعة.",
        continueAfterAuth: true,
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
        continueAfterAuth: true,
      },
    );
  });

  let lastAuthUserId = undefined;

  async function init() {
    const st = await auth?.init?.();
    lastAuthUserId = st?.user?.id || null;
    await loadState();
    auth?.onAuthStateChange?.((nextState) => {
      const nextUid = nextState?.user?.id || null;
      if (nextUid !== lastAuthUserId) {
        lastAuthUserId = nextUid;
        loadState();
      }
    });
  }

  init();
})();
