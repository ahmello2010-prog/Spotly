/* ===== SPOTLY — User Web Push Opt-In & Preferences Client =====
 * - Never auto-requests browser Notification permission on page load.
 * - Handles default / granted / denied / unsupported / iOS Home Screen guidance.
 * - Stores subscription & category preferences securely via Supabase RPCs.
 * - Logs click attribution when launched from a notification (?push_cid=...).
 * - Updates last_seen_at silently for subscribed devices.
 */
(() => {
  const PREFS_KEY = "spotly_push_prefs_v1";
  const DEFAULT_PREFS = {
    weekly: true,
    cafes: true,
    restaurants: true,
    planning: true,
    add_place: true,
    solo: true,
    comeback: true,
    monthly: true,
  };

  const PREF_ITEMS = [
    { key: "weekly", label: "خروجات الخميس والجمعة" },
    { key: "cafes", label: "اقتراحات الكافيهات" },
    { key: "restaurants", label: "اقتراحات المطاعم" },
    { key: "planning", label: "تخطيط خروجة" },
    { key: "add_place", label: "تذكير إضافة مكان" },
    { key: "solo", label: "أفكار خروجة لوحدك" },
    { key: "comeback", label: "أماكن جديدة بعد غيابك" },
    { key: "monthly", label: "ملخص خروجات الشهر" },
  ];

  const supa = window.SpotlySupabase;

  function loadLocalPrefs() {
    try {
      const parsed = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
      if (parsed && typeof parsed === "object") {
        return { ...DEFAULT_PREFS, ...parsed };
      }
    } catch {
      // Ignore storage errors
    }
    return { ...DEFAULT_PREFS };
  }

  function saveLocalPrefs(prefs) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage errors
    }
  }

  function cleanVapidPublicKey(raw) {
    return String(raw || "")
      .replace(/^VAPID_PUBLIC_KEY=/i, "")
      .replace(/\s+/g, "");
  }

  function urlBase64ToUint8Array(base64String) {
    const clean = cleanVapidPublicKey(base64String);
    const padding = "=".repeat((4 - (clean.length % 4)) % 4);
    const base64 = (clean + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = window.atob(base64);
    const out = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i++) out[i] = rawData.charCodeAt(i);
    return out;
  }

  function arrayBufferToBase64Url(buf) {
    const bytes = new Uint8Array(buf || new ArrayBuffer(0));
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function detectDeviceInfo() {
    const ua = navigator.userAgent || "";
    const isIOS =
      /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isStandalone =
      window.matchMedia?.("(display-mode: standalone)")?.matches ||
      window.navigator?.standalone === true;

    let browser = "unknown";
    if (/Edg\//i.test(ua)) browser = "Edge";
    else if (/OPR\//i.test(ua)) browser = "Opera";
    else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = "Chrome";
    else if (/Firefox\//i.test(ua)) browser = "Firefox";
    else if (/Safari\//i.test(ua)) browser = "Safari";

    return {
      isIOS,
      isAndroid,
      isStandalone,
      platform: isIOS ? "ios" : isAndroid ? "android" : "desktop",
      browser,
    };
  }

  function isPushSupported() {
    return (
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window &&
      window.isSecureContext
    );
  }

  async function ensureServiceWorker() {
    if (!("serviceWorker" in navigator)) return null;
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;
    return reg;
  }

  async function getCurrentSubscription() {
    if (!isPushSupported()) return null;
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      if (!reg) return null;
      return await reg.pushManager.getSubscription();
    } catch {
      return null;
    }
  }

  async function fetchPublicVapidKey() {
    if (!supa?.isConfigured?.()) return null;
    const client = supa.getClient();
    if (!client) return null;
    const { data, error } = await client.rpc("get_push_public_config");
    if (error || !data?.vapid_public_key) return null;
    const cleaned = cleanVapidPublicKey(data.vapid_public_key);
    return cleaned || null;
  }

  async function subscribeCurrentDevice({ prefs = DEFAULT_PREFS, markAdminDevice = false } = {}) {
    if (!isPushSupported()) {
      throw new Error("المتصفح الحالي لا يدعم إشعارات Web Push.");
    }
    if (Notification.permission === "denied") {
      throw new Error("الإشعارات محظورة من إعدادات المتصفح. يمكنك إعادة تفعيلها من إعدادات الموقع في المتصفح.");
    }
    if (!supa?.isConfigured?.()) {
      throw new Error("لم يتم ربط Supabase بعد.");
    }

    // Call requestPermission() synchronously on the user-click tick BEFORE any await
    // so browsers with strict user-activation rules (Edge Quiet Prompts / Safari) show the prompt reliably.
    const permission =
      Notification.permission === "granted"
        ? "granted"
        : await Notification.requestPermission();

    if (permission !== "granted") {
      const err = new Error(
        permission === "denied"
          ? "تم رفض إذن الإشعارات. لن نكرر طلب الإذن تلقائيًا — يمكنك تفعيله من أيقونة القفل بجانب رابط الموقع."
          : "لم يتم تفعيل إذن الإشعارات بعد.",
      );
      err.code = "permission_denied";
      throw err;
    }

    const vapidKey = await fetchPublicVapidKey();
    if (!vapidKey) {
      throw new Error("مفتاح VAPID العام غير مهيأ بعد في إعدادات الإشعارات داخل لوحة الأدمن.");
    }

    const reg = await ensureServiceWorker();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      try {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidKey),
        });
      } catch (subErr) {
        const rawMsg = String(subErr?.message || subErr || "");
        if (/permission denied|notallowederror/i.test(rawMsg)) {
          throw new Error(
            "المتصفح منع تسجيل خدمة الإشعارات. تأكد من فتح الموقع في نافذة عادية (ليست متخفية/ضيفة)، وتفعيل الإشعارات للموقع من أيقونة القفل بجانب الرابط، وتفعيل إشعارات المتصفح في إعدادات ويندوز.",
          );
        }
        throw new Error(`تعذر تسجيل الجهاز في خدمة الإشعارات: ${rawMsg}`);
      }
    }

    const device = detectDeviceInfo();
    const client = supa.getClient();
    const p256dh = arrayBufferToBase64Url(sub.getKey("p256dh"));
    const auth = arrayBufferToBase64Url(sub.getKey("auth"));

    const { data, error } = await client.rpc("upsert_push_subscription", {
      p_client_token: supa.getClientToken(),
      p_endpoint: sub.endpoint,
      p_p256dh: p256dh,
      p_auth: auth,
      p_platform: device.platform,
      p_browser: device.browser,
      p_is_standalone: device.isStandalone,
      p_preferences: prefs,
      p_mark_admin_device: Boolean(markAdminDevice),
    });

    if (error || !data?.ok) {
      throw new Error(error?.message || data?.message || "تعذر حفظ اشتراك الإشعارات.");
    }

    saveLocalPrefs(prefs);
    linkUserSubscription().catch(() => {});
    return { ok: true, subscription: sub, result: data };
  }

  async function linkUserSubscription() {
    if (!supa?.isConfigured?.()) return;
    const client = supa.getClient();
    if (!client) return;
    const session = await supa.getSession?.();
    if (!session?.user?.id) return;
    try {
      await client.rpc("link_push_subscription_user", {
        p_client_token: supa.getClientToken(),
      });
    } catch {
      // Ignore safely if Phase 6 SQL not yet executed
    }
  }

  async function updatePreferences(prefs) {
    saveLocalPrefs(prefs);
    if (!supa?.isConfigured?.()) return { ok: true };
    const client = supa.getClient();
    if (!client) return { ok: false };
    const { data, error } = await client.rpc("update_push_preferences", {
      p_client_token: supa.getClientToken(),
      p_preferences: prefs,
    });
    if (error) throw error;
    return data;
  }

  async function unsubscribeCurrentDevice() {
    const sub = await getCurrentSubscription();
    if (sub) {
      try {
        await sub.unsubscribe();
      } catch {
        // Ignore browser unsubscribe errors
      }
    }
    if (supa?.isConfigured?.()) {
      const client = supa.getClient();
      if (client) {
        await client.rpc("unsubscribe_push", {
          p_client_token: supa.getClientToken(),
        });
      }
    }
    return { ok: true };
  }

  async function handleArrivalTracking() {
    if (!supa?.isConfigured?.()) return;
    const client = supa.getClient();
    if (!client) return;

    // 1) Track click attribution if opened from a push notification
    try {
      const params = new URLSearchParams(window.location.search);
      const cid = params.get("push_cid");
      if (cid && /^[0-9a-f-]{20,64}$/i.test(cid)) {
        client
          .rpc("track_push_click", {
            p_campaign_id: cid,
            p_client_token: supa.getClientToken(),
          })
          .then(() => {})
          .catch(() => {});
        params.delete("push_cid");
        const nextQuery = params.toString();
        const cleanUrl = `${window.location.pathname}${nextQuery ? "?" + nextQuery : ""}${window.location.hash}`;
        window.history.replaceState(null, "", cleanUrl);
      }
    } catch {
      // Ignore invalid URL
    }

    // 2) Silently update last_seen_at & link user profile if already subscribed
    try {
      const sub = await getCurrentSubscription();
      if (sub) {
        client.rpc("touch_push_last_seen", { p_client_token: supa.getClientToken() }).then(() => {}).catch(() => {});
        linkUserSubscription().catch(() => {});
      }
    } catch {
      // Ignore
    }
  }

  const FIRST_VISIT_KEY = "spotly_first_visit_prompt_v1";
  const OUTING_PREFS_KEY = "wtp_user_selection_v1";

  function hasHandledFirstVisit() {
    try {
      return Boolean(localStorage.getItem(FIRST_VISIT_KEY));
    } catch {
      return false;
    }
  }

  function markFirstVisitHandled(val = "done") {
    try {
      localStorage.setItem(FIRST_VISIT_KEY, val);
    } catch {
      // Ignore storage errors
    }
  }

  function saveGeolocationToPrefs(lat, lng) {
    try {
      const raw = localStorage.getItem(OUTING_PREFS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      const next = parsed && typeof parsed === "object" ? parsed : {};
      next.gpsLocation = { lat, lng, label: "موقعك الحالي" };
      if (!next.userLocation || !next.userLocation.isManual) {
        next.userLocation = { lat, lng, label: "موقعك الحالي", isManual: false };
      }
      localStorage.setItem(OUTING_PREFS_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent("spotly:location-ready", { detail: { lat, lng } }));
    } catch {
      // Ignore storage errors
    }
  }

  function requestMapLocationOnce() {
    return new Promise((resolve) => {
      if (!("geolocation" in navigator)) {
        resolve({ ok: false, reason: "unsupported" });
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          saveGeolocationToPrefs(pos.coords.latitude, pos.coords.longitude);
          resolve({ ok: true });
        },
        (err) => {
          resolve({ ok: false, reason: err?.code === 1 ? "denied" : "error" });
        },
        { enableHighAccuracy: false, timeout: 9000, maximumAge: 5 * 60 * 1000 },
      );
    });
  }

  /* Expose small API without any floating corner button */
  window.SpotlyPush = {
    DEFAULT_PREFS,
    detectDeviceInfo,
    isPushSupported,
    subscribeCurrentDevice,
    unsubscribeCurrentDevice,
    updatePreferences,
    getCurrentSubscription,
    fetchPublicVapidKey,
    linkUserSubscription,
  };

  /* ---------- First-Visit One-Time Two-Permission Prompt (Map + Push) ---------- */
  async function mountFirstVisitPrompt() {
    if (document.body?.getAttribute("data-disable-push-fab") === "true") return;
    if (hasHandledFirstVisit()) return;
    if (document.getElementById("sp-push-modal")) return;

    const device = detectDeviceInfo();
    const pushPossible = isPushSupported() && !(device.isIOS && !device.isStandalone);
    const notifState = typeof Notification !== "undefined" ? Notification.permission : "unsupported";
    let geoState = "prompt";
    if (!("geolocation" in navigator)) {
      geoState = "unsupported";
    } else if (navigator.permissions?.query) {
      try {
        const perm = await navigator.permissions.query({ name: "geolocation" });
        geoState = perm.state;
      } catch {
        geoState = "prompt";
      }
    }

    const existingSub = pushPossible ? await getCurrentSubscription() : null;
    const needsPush = pushPossible && (notifState === "default" || (notifState === "granted" && !existingSub));
    let geoDisabledInApp = false;
    try {
      geoDisabledInApp = localStorage.getItem("spotly_geo_enabled_v1") === "false";
    } catch {
      geoDisabledInApp = false;
    }
    const needsGeo = !geoDisabledInApp && geoState === "prompt";

    // If neither permission can/needs to be asked, silently mark handled and do not show modal
    if (!needsPush && !needsGeo) {
      markFirstVisitHandled("skipped_already_set");
      return;
    }

    const backdrop = document.createElement("div");
    backdrop.id = "sp-push-modal";
    backdrop.className = "sp-push-backdrop";
    backdrop.hidden = true;
    backdrop.innerHTML = `
      <div class="sp-push-dialog" role="dialog" aria-modal="true" aria-labelledby="sp-push-title">
        <div class="sp-push-dialog__head">
          <div class="sp-push-dialog__title-wrap">
            <span class="sp-push-dialog__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z"/>
                <circle cx="12" cy="11" r="2.2"/>
              </svg>
            </span>
            <div>
              <h2 class="sp-push-dialog__title" id="sp-push-title">أهلاً بيك في Spotly</h2>
              <p class="sp-push-dialog__sub">خطوة سريعة لأول زيارة فقط</p>
            </div>
          </div>
          <button type="button" class="sp-push-close" id="sp-push-close" aria-label="إغلاق">×</button>
        </div>

        <p class="sp-push-desc">
          عشان نطلعلك أقرب الأماكن على الخريطة ونبعتلك اقتراحات خروجات حلوة، اسمح بالإذنين دول مرة واحدة:
        </p>

        <div class="sp-push-perm-list">
          <div class="sp-push-perm-item">
            <span class="sp-push-perm-item__badge" aria-hidden="true">
              <svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z"/><circle cx="12" cy="10" r="3"/></svg>
            </span>
            <div>
              <p class="sp-push-perm-item__title">إذن الخريطة والموقع</p>
              <p class="sp-push-perm-item__desc">لتحديد موقعك وعرض الكافيهات والمطاعم والخروجات القريبة منك.</p>
            </div>
          </div>
          <div class="sp-push-perm-item">
            <span class="sp-push-perm-item__badge" aria-hidden="true">
              <svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
            </span>
            <div>
              <p class="sp-push-perm-item__title">إذن الإشعارات</p>
              <p class="sp-push-perm-item__desc">لتنبيهات الخروجات والويك إند والأماكن الجديدة (بدون إزعاج).</p>
            </div>
          </div>
        </div>

        <div id="sp-push-status" class="sp-push-state" hidden></div>

        <div class="sp-push-actions">
          <button type="button" class="sp-push-btn sp-push-btn--primary" id="sp-allow-both-btn">
            السماح بالموقع والإشعارات
          </button>
          <button type="button" class="sp-push-btn sp-push-btn--ghost" id="sp-later-btn">
            لاحقًا
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const statusEl = backdrop.querySelector("#sp-push-status");
    const allowBtn = backdrop.querySelector("#sp-allow-both-btn");
    const laterBtn = backdrop.querySelector("#sp-later-btn");
    const closeBtn = backdrop.querySelector("#sp-push-close");

    function closeAndMark(reason = "dismissed") {
      markFirstVisitHandled(reason);
      backdrop.hidden = true;
    }

    allowBtn.addEventListener("click", async () => {
      markFirstVisitHandled("accepted_flow");
      allowBtn.disabled = true;
      allowBtn.textContent = "جاري التفعيل…";

      // Trigger BOTH native browser permission prompts synchronously inside the click gesture
      const notifPromise = needsPush
        ? Notification.requestPermission().catch(() => "default")
        : Promise.resolve(notifState);

      const geoPromise = needsGeo ? requestMapLocationOnce() : Promise.resolve({ ok: true });

      const [permResult] = await Promise.all([notifPromise, geoPromise]);

      if (permResult === "granted" && pushPossible) {
        try {
          await subscribeCurrentDevice({ prefs: DEFAULT_PREFS, markAdminDevice: false });
        } catch {
          // Silently skip if VAPID key not yet set or browser blocked push endpoint
        }
      }

      statusEl.hidden = false;
      statusEl.className = "sp-push-state sp-push-state--ok";
      statusEl.textContent = "تمام! تم حفظ اختياراتك بنجاح";
      setTimeout(() => {
        backdrop.hidden = true;
      }, 750);
    });

    laterBtn.addEventListener("click", () => closeAndMark("later"));
    closeBtn.addEventListener("click", () => closeAndMark("closed"));
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeAndMark("backdrop");
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !backdrop.hidden) closeAndMark("escape");
    });

    // Show softly after page settles on first visit only
    setTimeout(() => {
      if (!hasHandledFirstVisit()) {
        backdrop.hidden = false;
      }
    }, 550);
  }

  function init() {
    handleArrivalTracking();
    mountFirstVisitPrompt();
    window.SpotlyAuth?.onAuthStateChange?.((st) => {
      if (st?.isAuthenticated && st?.user?.id) {
        linkUserSubscription().catch(() => {});
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
