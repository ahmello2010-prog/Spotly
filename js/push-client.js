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
  };

  const PREF_ITEMS = [
    { key: "weekly", label: "خروجات الخميس والجمعة" },
    { key: "cafes", label: "اقتراحات الكافيهات" },
    { key: "restaurants", label: "اقتراحات المطاعم" },
    { key: "planning", label: "تخطيط خروجة" },
    { key: "add_place", label: "تذكير إضافة مكان" },
    { key: "solo", label: "أفكار خروجة لوحدك" },
    { key: "comeback", label: "أماكن جديدة بعد غيابك" },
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

  function urlBase64ToUint8Array(base64String) {
    const clean = String(base64String || "").trim();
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
    return String(data.vapid_public_key).trim();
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
    return { ok: true, subscription: sub, result: data };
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

    // 2) Silently update last_seen_at if already subscribed (for inactivity reminders)
    try {
      const sub = await getCurrentSubscription();
      if (sub) {
        client.rpc("touch_push_last_seen", { p_client_token: supa.getClientToken() }).then(() => {}).catch(() => {});
      }
    } catch {
      // Ignore
    }
  }

  /* Expose small API so admin dashboard can reuse subscription helper for test device */
  window.SpotlyPush = {
    DEFAULT_PREFS,
    detectDeviceInfo,
    isPushSupported,
    subscribeCurrentDevice,
    unsubscribeCurrentDevice,
    updatePreferences,
    getCurrentSubscription,
    fetchPublicVapidKey,
  };

  /* ---------- Render Floating Opt-in UI on Public Pages ---------- */
  function mountOptInUI() {
    if (document.body?.getAttribute("data-disable-push-fab") === "true") return;
    if (document.getElementById("sp-push-fab")) return;

    const fab = document.createElement("button");
    fab.type = "button";
    fab.id = "sp-push-fab";
    fab.className = "sp-push-fab";
    fab.setAttribute("aria-label", "تذكير وإشعارات Spotly");
    fab.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/>
        <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
      </svg>
      <span>تذكيرات الخروجات</span>
      <span class="sp-push-fab__dot" aria-hidden="true"></span>
    `;
    document.body.appendChild(fab);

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
                <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/>
                <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
              </svg>
            </span>
            <div>
              <h2 class="sp-push-dialog__title" id="sp-push-title">تذكيرات Spotly الخفيفة</h2>
              <p class="sp-push-dialog__sub">بدون حساب — وبتوقيتك أنت</p>
            </div>
          </div>
          <button type="button" class="sp-push-close" id="sp-push-close" aria-label="إغلاق">×</button>
        </div>

        <p class="sp-push-desc">
          فكّرك كل خميس وجمعة بأفكار خروجات، كافيهات، مطاعم، أو خروجة رايقة لوحدك. الإشعارات بتوصل باختيارك وتقدر توقفها في أي وقت.
        </p>

        <div id="sp-push-status" class="sp-push-state" hidden></div>
        <div id="sp-push-ios-guide" hidden></div>
        <div id="sp-push-prefs" class="sp-push-prefs" aria-label="أنواع التذكيرات"></div>
        <div id="sp-push-actions" class="sp-push-actions"></div>

        <p class="sp-push-note">
          بنحترم وقتك: بحد أقصى رسالتين أسبوعيًا تلقائيًا، وبدون إزعاج في ساعات الهدوء، ومفيش طلب إذن تلقائي عند فتح الموقع.
        </p>
      </div>
    `;
    document.body.appendChild(backdrop);

    const statusEl = backdrop.querySelector("#sp-push-status");
    const iosGuideEl = backdrop.querySelector("#sp-push-ios-guide");
    const prefsEl = backdrop.querySelector("#sp-push-prefs");
    const actionsEl = backdrop.querySelector("#sp-push-actions");
    const closeBtn = backdrop.querySelector("#sp-push-close");

    function setStatus(text, tone = "") {
      if (!text) {
        statusEl.hidden = true;
        return;
      }
      statusEl.hidden = false;
      statusEl.className = `sp-push-state${tone ? " sp-push-state--" + tone : ""}`;
      statusEl.textContent = text;
    }

    function readSelectedPrefs() {
      const next = { ...DEFAULT_PREFS };
      prefsEl.querySelectorAll("input[data-pref]").forEach((input) => {
        next[input.getAttribute("data-pref")] = input.checked;
      });
      return next;
    }

    function renderPrefs(prefs, disabled = false) {
      prefsEl.innerHTML = PREF_ITEMS.map((item) => {
        const checked = prefs[item.key] !== false ? "checked" : "";
        const dis = disabled ? "disabled" : "";
        return `
          <label class="sp-push-pref">
            <input type="checkbox" data-pref="${item.key}" ${checked} ${dis} />
            <span>${item.label}</span>
          </label>
        `;
      }).join("");
    }

    async function refreshDialog() {
      const device = detectDeviceInfo();
      const prefs = loadLocalPrefs();
      iosGuideEl.hidden = true;
      iosGuideEl.innerHTML = "";
      actionsEl.innerHTML = "";
      setStatus("");

      // 1) iOS / iPadOS outside standalone Home Screen mode
      if (device.isIOS && !device.isStandalone) {
        fab.classList.remove("is-subscribed");
        setStatus("على iPhone وiPad تحتاج إضافة Spotly إلى الشاشة الرئيسية أولًا لتفعيل الإشعارات.", "warn");
        iosGuideEl.hidden = false;
        iosGuideEl.innerHTML = `
          <ol class="sp-push-ios-steps">
            <li>افتح الموقع من متصفح <strong>Safari</strong>.</li>
            <li>اضغط على زر <strong>المشاركة (Share)</strong> أسفل أو أعلى الشاشة.</li>
            <li>اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.</li>
            <li>افتح Spotly من الأيقونة الجديدة على شاشتك الرئيسية، واضغط زر التذكيرات لتفعيلها.</li>
          </ol>
        `;
        renderPrefs(prefs, true);
        return;
      }

      // 2) Unsupported browser / non-HTTPS context
      if (!isPushSupported()) {
        fab.classList.remove("is-subscribed");
        setStatus("جهازك أو المتصفح الحالي لا يدعم إشعارات الويب (Web Push). جرّب Chrome أو Edge أو Firefox على اتصال HTTPS آمن.", "warn");
        renderPrefs(prefs, true);
        return;
      }

      // 3) Permission already denied/blocked — NEVER re-prompt automatically!
      if (Notification.permission === "denied") {
        fab.classList.remove("is-subscribed");
        setStatus("تم رفض أو حظر إذن الإشعارات من المتصفح. مش هنطلب الإذن تاني تلقائيًا — تقدر تسمح به يدويًا من أيقونة القفل/إعدادات الموقع في المتصفح لو غيرت رأيك.", "err");
        renderPrefs(prefs, true);
        return;
      }

      // 4) Check if actively subscribed
      const currentSub = await getCurrentSubscription();
      if (Notification.permission === "granted" && currentSub) {
        fab.classList.add("is-subscribed");
        setStatus("إشعارات Spotly مفعّلة على الجهاز ده ✅ تقدر تعدّل الأنواع اللي تهمك أو توقفها في أي وقت.", "ok");
        renderPrefs(prefs, false);

        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "sp-push-btn sp-push-btn--cyan";
        saveBtn.textContent = "حفظ الاختيارات";
        saveBtn.addEventListener("click", async () => {
          saveBtn.disabled = true;
          try {
            await updatePreferences(readSelectedPrefs());
            setStatus("تم حفظ تفضيلات التذكيرات بنجاح ✅", "ok");
          } catch (err) {
            setStatus(err?.message || "تعذر حفظ التفضيلات حاليًا.", "err");
          } finally {
            saveBtn.disabled = false;
          }
        });

        const offBtn = document.createElement("button");
        offBtn.type = "button";
        offBtn.className = "sp-push-btn sp-push-btn--danger";
        offBtn.textContent = "إيقاف الإشعارات";
        offBtn.addEventListener("click", async () => {
          offBtn.disabled = true;
          try {
            await unsubscribeCurrentDevice();
            setStatus("تم إيقاف التذكيرات وإلغاء اشتراك هذا الجهاز.", "warn");
            await refreshDialog();
          } catch (err) {
            setStatus(err?.message || "تعذر إيقاف الإشعارات.", "err");
            offBtn.disabled = false;
          }
        });

        actionsEl.append(saveBtn, offBtn);
        return;
      }

      // 5) Ready to opt in (default or granted without active push subscription)
      fab.classList.remove("is-subscribed");
      renderPrefs(prefs, false);

      const vapidKey = await fetchPublicVapidKey();
      if (!vapidKey) {
        setStatus("ميزة الإشعارات قيد الإعداد حاليًا من الإدارة. جرّب مرة تانية بعد إكمال الربط.", "warn");
      }

      const enableBtn = document.createElement("button");
      enableBtn.type = "button";
      enableBtn.className = "sp-push-btn sp-push-btn--primary";
      enableBtn.textContent = "فعّل إشعارات Spotly";
      enableBtn.disabled = !vapidKey;
      enableBtn.addEventListener("click", async () => {
        enableBtn.disabled = true;
        enableBtn.textContent = "جاري التفعيل…";
        try {
          await subscribeCurrentDevice({ prefs: readSelectedPrefs(), markAdminDevice: false });
          await refreshDialog();
        } catch (err) {
          setStatus(err?.message || "تعذر تفعيل الإشعارات حاليًا.", err?.code === "permission_denied" ? "err" : "warn");
          if (Notification.permission === "denied") {
            await refreshDialog();
          } else {
            enableBtn.disabled = false;
            enableBtn.textContent = "فعّل إشعارات Spotly";
          }
        }
      });

      const laterBtn = document.createElement("button");
      laterBtn.type = "button";
      laterBtn.className = "sp-push-btn sp-push-btn--ghost";
      laterBtn.textContent = "لاحقًا";
      laterBtn.addEventListener("click", closeDialog);

      actionsEl.append(enableBtn, laterBtn);
    }

    function openDialog() {
      backdrop.hidden = false;
      refreshDialog();
    }

    function closeDialog() {
      backdrop.hidden = true;
    }

    fab.addEventListener("click", openDialog);
    closeBtn.addEventListener("click", closeDialog);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeDialog();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !backdrop.hidden) closeDialog();
    });

    // Reflect current subscription state on the floating button silently (never prompts!)
    getCurrentSubscription().then((sub) => {
      if (sub && Notification.permission === "granted") {
        fab.classList.add("is-subscribed");
      }
    }).catch(() => {});
  }

  function init() {
    handleArrivalTracking();
    mountOptInUI();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
