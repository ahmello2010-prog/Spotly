/* ===== WHAT'S THE PLAN? — Client-Side Outing Planner (Live OSM Places) ===== */
(() => {
  const SAVED_PLANS_KEY = "wtp_saved_plans_v2";

  // تقديرات استرشادية تقريبية للفئة فقط عند عدم توفر الأسعار الفعلية من الخريطة
  const CATEGORY_ROUGH_COST = {
    park: 25,
    attraction: 60,
    cafe: 120,
    cafe_complex: 180,
    restaurant: 200,
    mall: 150,
    cinema: 200,
    theater: 180,
    entertainment: 220,
    sports: 150,
  };

  const CATEGORY_DURATION_HOURS = {
    park: 1.5,
    attraction: 1.5,
    cafe: 1.25,
    cafe_complex: 2,
    restaurant: 1.5,
    cinema: 2.25,
    theater: 2.25,
    entertainment: 2,
    mall: 2,
    sports: 1.5,
  };

  const CATEGORY_LABELS_AR = {
    restaurant: "مطعم",
    cafe: "كافيه",
    cafe_complex: "مجمع كافيهات",
    park: "حديقة ومتنزه",
    cinema: "سينما",
    theater: "مسرح / مركز ثقافي",
    mall: "مركز تسوق",
    entertainment: "ترفيه وألعاب",
    attraction: "معلم سياحي",
    sports: "نشاط رياضي",
  };

  const PLAN_STYLES = [
    {
      id: "active",
      title: "خطة مليانة حركة وأنشطة",
      subtitle: "أماكن ترفيه أو رياضة قريبة منك مع أكل وكافيه",
      sequence: ["entertainment", "restaurant", "cafe"],
      altCategories: ["sports", "attraction", "cinema", "theater", "park", "mall"],
    },
    {
      id: "explore",
      title: "جولة استكشاف وفسحة",
      subtitle: "معلم أو حديقة قريبة + مطعم + قعدة رايقة",
      sequence: ["attraction", "park", "cafe"],
      altCategories: ["mall", "restaurant", "cinema", "theater", "entertainment"],
    },
    {
      id: "chill",
      title: "خروجة هادية ومريحة",
      subtitle: "مول أو سينما أو مسرح مع أكل خفيف ومشروب قريب",
      sequence: ["mall", "cinema", "restaurant"],
      altCategories: ["theater", "cafe", "park", "attraction", "sports"],
    },
    {
      id: "theater",
      title: "ليلة مسرح وعروض حية",
      subtitle: "دار أوبرا أو مسرح تمثيل أو عرائس أو ستاند أب مع كافيه ومطعم قريب",
      sequence: ["theater", "cafe", "restaurant"],
      altCategories: ["attraction", "park", "mall"],
    },
  ];

  const OUTING_TYPE_BOOST = {
    friends: ["entertainment", "restaurant", "cafe", "cafe_complex", "cinema", "theater"],
    date: ["park", "cafe", "cafe_complex", "restaurant", "attraction", "theater"],
    theater: ["theater", "cafe", "restaurant"],
    budget: ["park", "attraction", "cafe", "restaurant"],
    adventure: ["entertainment", "sports", "attraction", "park"],
    food: ["restaurant", "cafe", "cafe_complex", "mall"],
    family: ["park", "mall", "cafe_complex", "restaurant", "attraction", "theater"],
    sports: ["sports", "park", "cafe", "restaurant"],
  };

  const toRad = (deg) => (deg * Math.PI) / 180;

  function haversineKm(a, b) {
    if (
      !a ||
      !b ||
      typeof a.lat !== "number" ||
      typeof a.lng !== "number" ||
      typeof b.lat !== "number" ||
      typeof b.lng !== "number"
    ) {
      return 0;
    }
    const R = 6371;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const sinLat = Math.sin(dLat / 2);
    const sinLng = Math.sin(dLng / 2);
    const h =
      sinLat * sinLat +
      Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function getRoughCategoryCost(place) {
    if (place.subcategory === "فاست فود") return 110;
    return CATEGORY_ROUGH_COST[place.category] ?? 150;
  }

  function pickClosestCandidate(candidates, anchor, userLocation, preferredCats, maxPerStop, usedIds) {
    const available = candidates.filter((p) => !usedIds.has(p.id) && !p.access_private);
    if (!available.length) return null;

    const scored = available.map((place) => {
      const refPoint = anchor || userLocation;
      const dist = refPoint ? haversineKm(refPoint, place) : 0;
      const roughCost = getRoughCategoryCost(place);
      const costPenalty = roughCost <= maxPerStop ? roughCost / Math.max(maxPerStop, 1) * 0.45 : 2.5;
      const prefBonus = preferredCats.includes(place.category) ? 1.2 : 0;
      const detailsBonus = (place.opening_hours ? 0.15 : 0) + (place.address ? 0.15 : 0);
      const verifyBonus =
        place.verification?.level === "high"
          ? 0.6
          : place.verification?.level === "medium"
            ? 0.25
            : -0.6;
      return {
        place,
        score: prefBonus + detailsBonus + verifyBonus - dist * 0.45 - costPenalty,
      };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored[0].place;
  }

  function buildAlternatives(stops, pool, perPersonBudget) {
    const total = stops.reduce((sum, p) => sum + getRoughCategoryCost(p), 0);
    if (total <= perPersonBudget) return [];

    const usedIds = new Set(stops.map((p) => p.id));
    const alts = [];
    stops.forEach((stop) => {
      const stopCost = getRoughCategoryCost(stop);
      const cheaper = pool
        .filter(
          (p) =>
            !usedIds.has(p.id) &&
            !p.access_private &&
            getRoughCategoryCost(p) < stopCost,
        )
        .sort((a, b) => (a.distance_km ?? 99) - (b.distance_km ?? 99))[0];
      if (cheaper) {
        alts.push({
          replaceName: stop.name,
          withPlace: cheaper,
          savingPerPerson: stopCost - getRoughCategoryCost(cheaper),
        });
      }
    });
    return alts.slice(0, 2);
  }

  function generatePlans(places, userLocation, options) {
    const budgetTotal = Math.max(50, Number(options.budget) || 500);
    const people = Math.max(1, Number(options.people) || 2);
    const stopCount = Math.min(4, Math.max(2, Number(options.stops) || 3));
    const outingType = options.type || "friends";
    const maxDistanceKm = Math.max(1, Number(options.maxDistanceKm) || 5);

    const perPersonBudget = budgetTotal / people;
    const perStopBudget = Math.max(40, perPersonBudget / stopCount);

    const pool = places.filter(
      (p) =>
        !p.access_private &&
        !(p.quality && p.quality.suitableForOuting === false) &&
        p.quality?.status !== "excluded" &&
        p.quality?.status !== "needs_review" &&
        p.quality?.visitability?.status !== "closed" &&
        p.quality?.visitability?.status !== "restricted" &&
        typeof p.lat === "number" &&
        typeof p.lng === "number" &&
        (typeof p.distance_km !== "number" || p.distance_km <= maxDistanceKm),
    );
    if (pool.length < 2) return [];

    const typeCats = OUTING_TYPE_BOOST[outingType] || OUTING_TYPE_BOOST.friends;

    return PLAN_STYLES.map((style, idx) => {
      const sequence = [...style.sequence];
      if (stopCount === 4) sequence.splice(1, 0, style.altCategories[0]);
      else if (stopCount === 2) sequence.splice(1, 1);

      const usedIds = new Set();
      const stops = [];
      let anchor = null;

      for (let i = 0; i < stopCount; i += 1) {
        const desiredCat = sequence[i % sequence.length];
        const sameCat = pool.filter((p) => p.category === desiredCat);
        let picked = pickClosestCandidate(
          sameCat,
          anchor,
          userLocation,
          typeCats,
          perStopBudget,
          usedIds,
        );
        if (!picked) {
          picked = pickClosestCandidate(
            pool,
            anchor,
            userLocation,
            [...style.altCategories, ...typeCats],
            perStopBudget,
            usedIds,
          );
        }
        if (picked) {
          usedIds.add(picked.id);
          stops.push(picked);
          anchor = picked;
        }
      }

      if (stops.length < 2) return null;

      const legs = [];
      let totalDistanceKm = 0;
      let totalDurationHours = 0;
      let roughPerPerson = 0;

      stops.forEach((stop, i) => {
        roughPerPerson += getRoughCategoryCost(stop);
        totalDurationHours += CATEGORY_DURATION_HOURS[stop.category] || 1.5;
        if (i > 0) {
          const d = haversineKm(stops[i - 1], stop);
          totalDistanceKm += d;
          legs.push(Number(d.toFixed(1)));
        }
      });

      const estimatedGroupCost = Math.round(roughPerPerson * people);
      const overBudget = estimatedGroupCost > budgetTotal;

      return {
        id: `${style.id}-${idx}-${Date.now()}`,
        title: style.title,
        subtitle: style.subtitle,
        people,
        budgetTotal,
        maxDistanceKm,
        estimatedPerPerson: Math.round(roughPerPerson),
        estimatedGroupCost,
        overBudget,
        totalDistanceKm: Number(totalDistanceKm.toFixed(1)),
        totalDurationHours: Number(totalDurationHours.toFixed(1)),
        legs,
        stops,
        alternatives: overBudget ? buildAlternatives(stops, pool, perPersonBudget) : [],
        createdAt: new Date().toISOString(),
      };
    }).filter(Boolean);
  }

  function loadSavedPlans() {
    try {
      const raw = localStorage.getItem(SAVED_PLANS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function savePlan(plan) {
    const existing = loadSavedPlans();
    const filtered = existing.filter(
      (p) => !(p.title === plan.title && p.stops?.[0]?.id === plan.stops?.[0]?.id),
    );
    filtered.unshift({
      ...plan,
      savedId: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    });
    const trimmed = filtered.slice(0, 10);
    localStorage.setItem(SAVED_PLANS_KEY, JSON.stringify(trimmed));
    return trimmed;
  }

  function deleteSavedPlan(savedId) {
    const next = loadSavedPlans().filter((p) => p.savedId !== savedId);
    localStorage.setItem(SAVED_PLANS_KEY, JSON.stringify(next));
    return next;
  }

  function formatPlanShareText(plan) {
    const lines = [
      "خطة خروجة من WHAT'S THE PLAN?",
      `${plan.title} — ${plan.people} أشخاص`,
      `المدة التقريبية: ${plan.totalDurationHours} ساعة | المسافة بين المحطات: ~${plan.totalDistanceKm} كم`,
      `تقدير تقريبي للفئة (الأسعار الفعلية غير متوفرة من OpenStreetMap): ~${plan.estimatedGroupCost} ج.م للإجمالي`,
      "",
      "المحطات:",
    ];
    plan.stops.forEach((stop, i) => {
      const label = stop.subcategory || CATEGORY_LABELS_AR[stop.category] || stop.category;
      lines.push(`${i + 1}. ${stop.name} (${label})`);
    });
    return lines.join("\n");
  }

  window.WTPPlanner = {
    generatePlans,
    loadSavedPlans,
    savePlan,
    deleteSavedPlan,
    formatPlanShareText,
    getRoughCategoryCost,
    CATEGORY_LABELS_AR,
  };
})();
