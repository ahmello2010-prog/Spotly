/* ===== SPOTLY — Central Auth, Profile & Guest Mode Controller ===== */
(() => {
  const GUEST_MODE_KEY = "spotly_guest_mode_v1";
  const NEW_SIGNUP_PENDING_KEY = "spotly_official_follow_pending_v1";
  const OFFICIAL_BANNER_DISMISSED_PREFIX = "spotly_official_follow_dismissed_v1:";
  const supa = window.SpotlySupabase;

  const listeners = new Set();
  const state = {
    status: "loading", // 'loading' | 'guest' | 'authenticated'
    session: null,
    user: null,
    profile: null,
    isRecovery: false,
  };

  let initialized = false;
  let initPromise = null;
  let modalEl = null;
  let logoutModalEl = null;
  let explicitSignOutPending = false;
  let hasRedirectedToIndex = false;

  function safeLocalGet(key) {
    try {
      return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }

  function safeLocalSet(key, value) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(key, String(value));
      }
    } catch {
      // Ignore storage errors
    }
  }

  function safeLocalRemove(key) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage errors
    }
  }

  function markNewSignupPending(email = "", userId = "") {
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanUserId = String(userId || "").trim();
    if (!cleanEmail && !cleanUserId) return;
    safeLocalSet(
      NEW_SIGNUP_PENDING_KEY,
      JSON.stringify({ email: cleanEmail, userId: cleanUserId, ts: Date.now() }),
    );
  }

  function hasDismissedOfficialFollowBanner(userId) {
    if (!userId) return true;
    return safeLocalGet(`${OFFICIAL_BANNER_DISMISSED_PREFIX}${userId}`) === "1";
  }

  function dismissOfficialFollowBanner(userId) {
    if (userId) {
      safeLocalSet(`${OFFICIAL_BANNER_DISMISSED_PREFIX}${userId}`, "1");
    }
    safeLocalRemove(NEW_SIGNUP_PENDING_KEY);
  }

  function shouldShowOfficialFollowBanner(user) {
    if (!user?.id) return false;
    const uname = state.profile?.username || user.user_metadata?.username || "";
    if (supa?.isOfficialAdminUsername?.(uname)) return false;
    if (hasDismissedOfficialFollowBanner(user.id)) return false;

    const rawPending = safeLocalGet(NEW_SIGNUP_PENDING_KEY);
    if (rawPending) {
      try {
        const pending = JSON.parse(rawPending);
        const ageMs = Date.now() - Number(pending?.ts || 0);
        const userEmail = String(user.email || "").trim().toLowerCase();
        const matchesUser =
          (pending?.userId && pending.userId === user.id) ||
          (pending?.email && userEmail && pending.email === userEmail);
        if (matchesUser && ageMs >= 0 && ageMs <= 48 * 60 * 60 * 1000) {
          return true;
        }
      } catch {
        // Ignore malformed pending payload
      }
    }

    const createdMs = Date.parse(user.created_at || "");
    const lastSignInMs = Date.parse(user.last_sign_in_at || user.created_at || "");
    if (
      Number.isFinite(createdMs) &&
      Date.now() - createdMs <= 10 * 60 * 1000 &&
      (!Number.isFinite(lastSignInMs) || Math.abs(lastSignInMs - createdMs) <= 120 * 1000)
    ) {
      return true;
    }

    return false;
  }

  function setGuestFlag(enabled) {
    try {
      if (enabled) {
        sessionStorage.setItem(GUEST_MODE_KEY, "1");
      } else {
        sessionStorage.removeItem(GUEST_MODE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }

  function hasGuestFlag() {
    try {
      return sessionStorage.getItem(GUEST_MODE_KEY) === "1";
    } catch {
      return false;
    }
  }

  function getRedirectUrl(targetPage = "main.html") {
    try {
      return new URL(targetPage, window.location.href).href;
    } catch {
      return `${window.location.origin}/${targetPage}`;
    }
  }

  function getPrivacyPageUrl() {
    return /\/pages\//i.test(window.location.pathname || "") ? "../privacy.html" : "privacy.html";
  }

  function getIndexPageUrl() {
    return /\/pages\//i.test(window.location.pathname || "") ? "../index.html" : "index.html";
  }

  function isIndexPage() {
    const path = String(window.location.pathname || "").toLowerCase();
    return path === "/" || path.endsWith("/index.html");
  }

  function redirectToIndex() {
    if (isIndexPage()) return false;
    if (!hasRedirectedToIndex) {
      hasRedirectedToIndex = true;
      window.location.replace(getIndexPageUrl());
    }
    return true;
  }

  function getDisplayName(user = state.user, profile = state.profile) {
    if (profile?.display_name) return profile.display_name;
    if (!user) return "مستخدم Spotly";
    const meta = user.user_metadata || {};
    return (
      meta.display_name ||
      meta.full_name ||
      meta.name ||
      (user.email ? user.email.split("@")[0] : "مستخدم Spotly")
    );
  }

  function getAvatarUrl(user = state.user, profile = state.profile) {
    if (supa?.isOfficialAdminUsername?.(profile?.username)) {
      return supa.OFFICIAL_ADMIN_AVATAR;
    }
    const raw = profile?.avatar_url || user?.user_metadata?.avatar_url || user?.user_metadata?.picture || "";
    if (!raw) return "";
    return supa?.sanitizeUrl ? supa.sanitizeUrl(raw) : raw;
  }

  function notify() {
    renderHeaderAuthSlots();
    const snapshot = getState();
    listeners.forEach((cb) => {
      try {
        cb(snapshot);
      } catch (err) {
        console.error("[SpotlyAuth] Listener error:", err);
      }
    });
  }

  async function syncProfilePrivacyAcceptedAt(user, client) {
    const acceptedAt = user?.user_metadata?.privacy_accepted_at;
    if (!client || !user?.id || !acceptedAt) return;
    try {
      await client
        .from("profiles")
        .update({ privacy_accepted_at: acceptedAt })
        .eq("user_id", user.id)
        .is("privacy_accepted_at", null);
    } catch {
      // Safe no-op if privacy_accepted_at migration has not been applied yet
    }
  }

  async function loadUserProfile(user) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client || !user?.id) return null;
    try {
      const { data, error } = await client
        .from("profiles")
        .select("user_id, display_name, username, avatar_url, bio, created_at")
        .eq("user_id", user.id)
        .maybeSingle();

      if (error) {
        // Table may not exist yet before running 01_profiles_and_auth.sql
        return null;
      }
      if (data) {
        await syncProfilePrivacyAcceptedAt(user, client);
        return data;
      }

      // Fallback creation if user existed before trigger was installed
      const fallbackName = getDisplayName(user, null);
      let baseHandle = String(user.email ? user.email.split("@")[0] : "spotly")
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, "_")
        .replace(/_+/g, "_")
        .replace(/^_|_$/g, "")
        .slice(0, 14) || "user";
      if (supa?.isReservedAdminUsername?.(baseHandle)) {
        baseHandle = "spotly";
      }
      const suffix = String(user.id).replace(/-/g, "").slice(0, 6);
      const { data: inserted } = await client
        .from("profiles")
        .insert({
          user_id: user.id,
          display_name: fallbackName,
          username: `${baseHandle}_${suffix}`,
          avatar_url: getAvatarUrl(user, null) || null,
        })
        .select("user_id, display_name, username, avatar_url, bio, created_at")
        .maybeSingle();
      if (inserted) {
        await syncProfilePrivacyAcceptedAt(user, client);
      }
      return inserted || null;
    } catch {
      return null;
    }
  }

  function isRecoveryUrl() {
    const combined = `${window.location.search || ""}${window.location.hash || ""}`;
    return /type=recovery/i.test(combined);
  }

  async function applySession(session, eventName = "") {
    if (eventName === "PASSWORD_RECOVERY" || isRecoveryUrl()) {
      state.isRecovery = true;
    }
    if (session?.user) {
      state.status = "authenticated";
      state.session = session;
      state.user = session.user;
      setGuestFlag(false);
      state.profile = await loadUserProfile(session.user);
    } else {
      state.status = "guest";
      state.session = null;
      state.user = null;
      state.profile = null;
    }
    notify();
  }

  async function init() {
    if (initPromise) return initPromise;

    initPromise = (async () => {
      const client = supa?.getClient ? supa.getClient() : null;
      if (!client) {
        state.status = "guest";
        state.session = null;
        state.user = null;
        state.profile = null;
        initialized = true;
        notify();
        return getState();
      }

      client.auth.onAuthStateChange(async (event, session) => {
        const wasAuthenticated = state.status === "authenticated";
        if (event === "SIGNED_OUT" && !isIndexPage()) {
          if (explicitSignOutPending) return;
          if (wasAuthenticated) {
            setGuestFlag(false);
            redirectToIndex();
            return;
          }
        }
        await applySession(session, event);
        if (event === "PASSWORD_RECOVERY" && !document.getElementById("welcome-auth-form")) {
          openAuthModal({
            mode: "update-password",
            title: "تعيين كلمة مرور جديدة",
            message: "أدخل كلمة المرور الجديدة لحسابك في Spotly.",
          });
        }
      });

      try {
        const { data, error } = await client.auth.getSession();
        if (error) {
          console.warn("[SpotlyAuth] getSession warning:", error.message);
        }
        await applySession(data?.session || null);
      } catch (err) {
        console.warn("[SpotlyAuth] Session check failed:", err);
        await applySession(null);
      }

      initialized = true;
      return getState();
    })();

    return initPromise;
  }

  function getState() {
    return {
      status: state.status,
      session: state.session,
      user: state.user,
      profile: state.profile,
      isGuest: state.status === "guest",
      isAuthenticated: state.status === "authenticated",
      isLoading: state.status === "loading",
      isRecovery: Boolean(state.isRecovery),
      displayName: getDisplayName(state.user, state.profile),
      username: state.profile?.username || null,
      avatarUrl: getAvatarUrl(state.user, state.profile),
    };
  }

  function onAuthStateChange(callback) {
    if (typeof callback !== "function") return () => {};
    listeners.add(callback);
    if (initialized) {
      callback(getState());
    }
    return () => listeners.delete(callback);
  }

  function mapAuthError(err) {
    const msg = String(err?.message || "").toLowerCase();
    if (!msg) return "حدث خطأ غير متوقع. حاول مرة أخرى.";
    if (msg.includes("invalid login credentials")) {
      return "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
    }
    if (msg.includes("email not confirmed")) {
      return "يرجى تأكيد بريدك الإلكتروني أولًا من خلال إدخال كود التفعيل داخل التطبيق.";
    }
    if (msg.includes("token has expired") || msg.includes("otp_expired") || (msg.includes("token") && msg.includes("invalid"))) {
      return "كود التأكيد غير صحيح أو انتهت صلاحيته. اطلب كودًا جديدًا وحاول مرة أخرى.";
    }
    if (msg.includes("user already registered")) {
      return "هذا البريد الإلكتروني مسجل بالفعل. جرّب تسجيل الدخول.";
    }
    if (msg.includes("password should be at least")) {
      return "كلمة المرور يجب أن تكون 6 أحرف على الأقل.";
    }
    if (msg.includes("rate limit")) {
      return "تم إرسال محاولات كثيرة خلال وقت قصير. انتظر قليلاً ثم حاول مجددًا.";
    }
    return err.message;
  }

  async function signInWithEmail(email, password) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) throw new Error("تعذر الاتصال بـ Supabase حاليًا.");
    const cleanEmail = String(email || "").trim();
    if (!cleanEmail || !password) {
      throw new Error("أدخل البريد الإلكتروني وكلمة المرور.");
    }
    const { data, error } = await client.auth.signInWithPassword({
      email: cleanEmail,
      password: String(password),
    });
    if (error) throw new Error(mapAuthError(error));
    await applySession(data?.session || null, "SIGNED_IN");
    return data;
  }

  async function signUpWithEmail({
    email,
    password,
    displayName = "",
    privacyAccepted = false,
    privacyAcceptedAt = "",
  }) {
    if (!privacyAccepted) {
      throw new Error("لازم توافق على سياسة الخصوصية الأول");
    }
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) throw new Error("تعذر الاتصال بـ Supabase حاليًا.");
    const cleanEmail = String(email || "").trim();
    const cleanName = String(displayName || "").trim();
    if (!cleanEmail || !password) {
      throw new Error("أدخل البريد الإلكتروني وكلمة المرور.");
    }
    if (String(password).length < 6) {
      throw new Error("كلمة المرور يجب أن تكون 6 أحرف على الأقل.");
    }
    const acceptedAt =
      privacyAcceptedAt && !Number.isNaN(Date.parse(privacyAcceptedAt))
        ? new Date(privacyAcceptedAt).toISOString()
        : new Date().toISOString();
    const userData = { privacy_accepted_at: acceptedAt };
    if (cleanName) {
      userData.full_name = cleanName;
      userData.display_name = cleanName;
    }
    const { data, error } = await client.auth.signUp({
      email: cleanEmail,
      password: String(password),
      options: {
        emailRedirectTo: getRedirectUrl("main.html"),
        data: userData,
      },
    });
    if (error) throw new Error(mapAuthError(error));
    markNewSignupPending(cleanEmail, data?.user?.id || "");
    if (data?.session) {
      await applySession(data.session, "SIGNED_IN");
    }
    return data;
  }

  async function verifySignupOtp(email, token) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) throw new Error("تعذر الاتصال بـ Supabase حاليًا.");
    const cleanEmail = String(email || "").trim();
    const cleanToken = String(token || "").replace(/\s+/g, "").trim();
    if (!cleanEmail) {
      throw new Error("أدخل البريد الإلكتروني أولًا.");
    }
    if (!/^\d{6,8}$/.test(cleanToken)) {
      throw new Error("أدخل كود التأكيد المكوّن من 6 أرقام.");
    }
    const { data, error } = await client.auth.verifyOtp({
      email: cleanEmail,
      token: cleanToken,
      type: "signup",
    });
    if (error) throw new Error(mapAuthError(error));
    markNewSignupPending(cleanEmail, data?.user?.id || "");
    if (data?.session) {
      await applySession(data.session, "SIGNED_IN");
    }
    return data;
  }

  async function resendSignupOtp(email) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) throw new Error("تعذر الاتصال بـ Supabase حاليًا.");
    const cleanEmail = String(email || "").trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error("أدخل بريدًا إلكترونيًا صحيحًا أولًا.");
    }
    const { error } = await client.auth.resend({
      type: "signup",
      email: cleanEmail,
      options: {
        emailRedirectTo: getRedirectUrl("main.html"),
      },
    });
    if (error) throw new Error(mapAuthError(error));
    return true;
  }

  async function resetPassword(email) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) throw new Error("تعذر الاتصال بـ Supabase حاليًا.");
    const cleanEmail = String(email || "").trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error("أدخل بريدًا إلكترونيًا صحيحًا أولًا لإرسال رابط إعادة التعيين.");
    }
    const { error } = await client.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: getRedirectUrl("index.html"),
    });
    if (error) throw new Error(mapAuthError(error));
    return true;
  }

  async function updatePassword(newPassword) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) throw new Error("تعذر الاتصال بـ Supabase حاليًا.");
    if (String(newPassword || "").length < 6) {
      throw new Error("كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.");
    }
    const { error } = await client.auth.updateUser({ password: String(newPassword) });
    if (error) throw new Error(mapAuthError(error));
    state.isRecovery = false;
    return true;
  }

  async function refreshProfile() {
    if (!state.user) return null;
    state.profile = await loadUserProfile(state.user);
    notify();
    return state.profile;
  }

  async function updateProfile({ displayName, username, bio, avatarUrl }) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client || !state.user) throw new Error("يجب تسجيل الدخول أولًا.");
    const patch = {};
    if (displayName !== undefined) {
      const clean = String(displayName).trim().slice(0, 50);
      if (!clean) throw new Error("اسم العرض مطلوب.");
      patch.display_name = clean;
    }
    const isOfficialStaff = supa?.isOfficialAdminUsername?.(state.profile?.username);
    if (username !== undefined) {
      const cleanUser = String(username).trim().toLowerCase();
      if (isOfficialStaff) {
        if (cleanUser !== String(state.profile.username).toLowerCase()) {
          throw new Error("اسم المستخدم الخاص بحسابات الإدارة والدعم الفني ثابت ولا يمكن تغييره.");
        }
      } else {
        if (!/^[a-z0-9_]{3,24}$/.test(cleanUser)) {
          throw new Error("اسم المستخدم يجب أن يكون من 3 إلى 24 حرفًا إنجليزيًا أو أرقامًا أو _.");
        }
        if (supa?.isReservedAdminUsername?.(cleanUser)) {
          throw new Error("اسم المستخدم spotlyadmin ومشتقاته محجوز لإدارة وفريق دعم Spotly فقط.");
        }
        const { data: existingUser } = await client
          .from("profiles")
          .select("user_id")
          .ilike("username", cleanUser)
          .neq("user_id", state.user.id)
          .maybeSingle();
        if (existingUser?.user_id) {
          throw new Error("اسم المستخدم مستخدم بالفعل في حساب آخر. اختر اسمًا آخر.");
        }
        patch.username = cleanUser;
      }
    }
    if (bio !== undefined) {
      if (isOfficialStaff) {
        const officialBio = supa?.OFFICIAL_ADMIN_BIO || "الصفحة الرسمية للمنصة";
        if (String(bio).trim() !== officialBio) {
          throw new Error("النبذة الخاصة بحسابات الإدارة ثابتة (الصفحة الرسمية للمنصة) ولا يمكن تعديلها.");
        }
        patch.bio = officialBio;
      } else {
        patch.bio = String(bio).trim().slice(0, 160) || null;
      }
    }
    if (avatarUrl !== undefined) {
      if (isOfficialStaff) {
        throw new Error("الصورة الرسمية لحسابات الإدارة والدعم الفني ثابتة ولا يمكن تغييرها.");
      }
      patch.avatar_url = avatarUrl || null;
    }
    patch.updated_at = new Date().toISOString();

    const { data, error } = await client
      .from("profiles")
      .update(patch)
      .eq("user_id", state.user.id)
      .select("user_id, display_name, username, avatar_url, bio, created_at")
      .single();
    if (error) {
      if (String(error.message).toLowerCase().includes("duplicate") || error.code === "23505") {
        throw new Error("اسم المستخدم مستخدم بالفعل في حساب آخر. اختر اسمًا آخر.");
      }
      throw new Error(error.message || "تعذر تحديث الملف الشخصي.");
    }
    state.profile = data;
    notify();
    return data;
  }

  async function signOut() {
    explicitSignOutPending = true;
    const client = supa?.getClient ? supa.getClient() : null;
    try {
      if (client) {
        try {
          await client.auth.signOut();
        } catch {
          await client.auth.signOut({ scope: "local" }).catch(() => {});
        }
      }
    } finally {
      setGuestFlag(false);
      const redirected = redirectToIndex();
      if (!redirected) {
        await applySession(null, "SIGNED_OUT");
      }
      explicitSignOutPending = false;
    }
  }

  async function deleteAccount() {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client || !state.user?.id) {
      throw new Error("يجب تسجيل الدخول أولاً لحذف الحساب.");
    }
    if (supa?.isOfficialAdminUsername?.(state.profile?.username)) {
      throw new Error("لا يمكن حذف حسابات الإدارة والدعم الفني من هنا.");
    }

    const { error } = await client.rpc("delete_my_account");
    if (error) {
      const msg = String(error.message || "");
      if (error.code === "PGRST202" || /delete_my_account|does not exist|schema cache/i.test(msg)) {
        throw new Error("يلزم تشغيل ملف supabase/12_delete_account.sql في Supabase SQL Editor لتفعيل حذف الحساب.");
      }
      throw new Error(msg || "تعذر حذف الحساب حاليًا. حاول مرة أخرى.");
    }

    explicitSignOutPending = true;
    try {
      await client.auth.signOut({ scope: "local" }).catch(() => {});
    } finally {
      setGuestFlag(false);
      const redirected = redirectToIndex();
      if (!redirected) {
        await applySession(null, "SIGNED_OUT");
      }
      explicitSignOutPending = false;
    }
  }

  function continueAsGuest(targetPage = "main.html") {
    setGuestFlag(true);
    if (targetPage) {
      window.location.href = targetPage;
    }
  }

  /* ---------- Header Slot Rendering ---------- */
  function renderHeaderAuthSlots() {
    const slots = document.querySelectorAll("[data-spotly-auth-slot]");
    if (!slots.length) return;
    const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));

    slots.forEach((slot) => {
      if (state.status === "loading") {
        slot.innerHTML = "";
        return;
      }

      if (state.status === "authenticated" && state.user) {
        // Keep top navbar clean across all pages (profile & sign-out live inside Profile page)
        slot.innerHTML = "";
      } else {
        slot.innerHTML = `
          <button type="button" class="auth-pill-btn auth-pill-btn--primary" data-spotly-login>
            تسجيل الدخول
          </button>
        `;
        const loginBtn = slot.querySelector("[data-spotly-login]");
        if (loginBtn) {
          loginBtn.addEventListener("click", () => {
            openAuthModal({
              title: "تسجيل الدخول إلى Spotly",
              message: "سجّل دخولك أو أنشئ حسابًا لحفظ ذكرياتك وجواز الاستكشاف والمشاركة في المجتمع.",
            });
          });
        }
      }
    });
  }

  /* ---------- Reusable Guest Prompt Modal ---------- */
  function ensureAuthModal() {
    if (modalEl) return modalEl;

    modalEl = document.createElement("dialog");
    modalEl.id = "spotly-auth-modal";
    modalEl.className = "spotly-auth-dialog";
    modalEl.setAttribute("aria-labelledby", "spotly-auth-modal-title");
    modalEl.innerHTML = `
      <div class="spotly-auth-dialog__head">
        <div>
          <h2 id="spotly-auth-modal-title" class="spotly-auth-dialog__title">سجّل حسابك في Spotly</h2>
          <p id="spotly-auth-modal-msg" class="spotly-auth-dialog__msg"></p>
        </div>
        <button type="button" class="spotly-auth-dialog__close" data-auth-close aria-label="إغلاق">×</button>
      </div>

      <div id="spotly-auth-modal-main" style="display:grid;gap:14px;">
        <div class="auth-tabs" role="tablist">
          <button type="button" class="auth-tab is-active" data-modal-tab="login">تسجيل الدخول</button>
          <button type="button" class="auth-tab" data-modal-tab="signup">إنشاء حساب جديد</button>
        </div>

        <form id="spotly-modal-form" class="auth-form" novalidate>
          <div class="auth-field" id="spotly-modal-name-wrap" hidden>
            <label for="spotly-modal-name">الاسم</label>
            <input id="spotly-modal-name" type="text" placeholder="اسمك الذي يظهر في المجتمع" autocomplete="name" />
          </div>
          <div class="auth-field">
            <label for="spotly-modal-email">البريد الإلكتروني</label>
            <input id="spotly-modal-email" type="email" dir="ltr" placeholder="you@example.com" autocomplete="email" required />
          </div>
          <div class="auth-field">
            <label for="spotly-modal-password">كلمة المرور</label>
            <input id="spotly-modal-password" type="password" dir="ltr" placeholder="••••••••" autocomplete="current-password" required />
          </div>
          <button type="button" class="auth-link-btn" id="spotly-modal-forgot">نسيت كلمة المرور؟</button>
          <p id="spotly-modal-feedback" class="auth-feedback" hidden></p>
          <div class="auth-consent" id="spotly-modal-privacy-wrap" hidden>
            <div class="auth-consent__row" id="spotly-modal-privacy-row">
              <input
                type="checkbox"
                id="spotly-modal-privacy-consent"
                class="auth-consent__input"
                aria-describedby="spotly-modal-privacy-error"
                aria-invalid="false" />
              <label for="spotly-modal-privacy-consent" class="auth-consent__label">
                أوافق إني قرأت
                <a href="${getPrivacyPageUrl()}" target="_blank" rel="noopener noreferrer">سياسة الخصوصية</a>
              </label>
            </div>
            <p id="spotly-modal-privacy-error" class="auth-consent__error" role="alert" hidden></p>
          </div>
          <button type="submit" class="auth-submit-btn" id="spotly-modal-submit">تسجيل الدخول</button>
        </form>
      </div>

      <form id="spotly-modal-otp-form" class="auth-form" hidden novalidate>
        <p id="spotly-modal-otp-hint" style="margin:0;padding:10px 12px;border-radius:12px;background:#eefbfe;border:1px solid rgba(15,182,218,0.3);color:#08687b;font-size:0.86rem;font-weight:700;line-height:1.55;">
          أدخل كود التأكيد المرسل إلى بريدك الإلكتروني لتفعيل حسابك داخل التطبيق.
        </p>
        <div class="auth-field">
          <label for="spotly-modal-otp">كود التأكيد (6 أرقام)</label>
          <input id="spotly-modal-otp" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8" dir="ltr" placeholder="123456" required />
        </div>
        <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <button type="button" class="auth-link-btn" id="spotly-modal-otp-resend">إعادة إرسال الكود</button>
          <button type="button" class="auth-link-btn" id="spotly-modal-otp-back">تعديل البريد</button>
        </div>
        <p id="spotly-modal-otp-feedback" class="auth-feedback" hidden></p>
        <button type="submit" class="auth-submit-btn" id="spotly-modal-otp-submit">تأكيد الحساب والدخول</button>
      </form>

      <form id="spotly-modal-recovery-form" class="auth-form" hidden novalidate>
        <div class="auth-field">
          <label for="spotly-modal-new-password">كلمة المرور الجديدة</label>
          <input id="spotly-modal-new-password" type="password" dir="ltr" placeholder="6 أحرف على الأقل" required />
        </div>
        <p id="spotly-modal-recovery-feedback" class="auth-feedback" hidden></p>
        <button type="submit" class="auth-submit-btn">حفظ كلمة المرور الجديدة</button>
      </form>
    `;

    document.body.appendChild(modalEl);

    let mode = "login";
    let pendingModalEmail = "";
    let pendingOnSuccess = null;
    const titleEl = modalEl.querySelector("#spotly-auth-modal-title");
    const msgEl = modalEl.querySelector("#spotly-auth-modal-msg");
    const mainWrap = modalEl.querySelector("#spotly-auth-modal-main");
    const otpForm = modalEl.querySelector("#spotly-modal-otp-form");
    const otpHint = modalEl.querySelector("#spotly-modal-otp-hint");
    const otpInput = modalEl.querySelector("#spotly-modal-otp");
    const otpResendBtn = modalEl.querySelector("#spotly-modal-otp-resend");
    const otpBackBtn = modalEl.querySelector("#spotly-modal-otp-back");
    const otpFeedback = modalEl.querySelector("#spotly-modal-otp-feedback");
    const otpSubmitBtn = modalEl.querySelector("#spotly-modal-otp-submit");
    const recForm = modalEl.querySelector("#spotly-modal-recovery-form");
    const nameWrap = modalEl.querySelector("#spotly-modal-name-wrap");
    const nameInput = modalEl.querySelector("#spotly-modal-name");
    const emailInput = modalEl.querySelector("#spotly-modal-email");
    const passInput = modalEl.querySelector("#spotly-modal-password");
    const submitBtn = modalEl.querySelector("#spotly-modal-submit");
    const forgotBtn = modalEl.querySelector("#spotly-modal-forgot");
    const feedback = modalEl.querySelector("#spotly-modal-feedback");
    const privacyWrap = modalEl.querySelector("#spotly-modal-privacy-wrap");
    const privacyRow = modalEl.querySelector("#spotly-modal-privacy-row");
    const privacyCheckbox = modalEl.querySelector("#spotly-modal-privacy-consent");
    const privacyError = modalEl.querySelector("#spotly-modal-privacy-error");
    const tabBtns = [...modalEl.querySelectorAll("[data-modal-tab]")];

    function setPrivacyError(text = "") {
      if (privacyRow) privacyRow.classList.toggle("is-invalid", Boolean(text));
      if (privacyCheckbox) privacyCheckbox.setAttribute("aria-invalid", text ? "true" : "false");
      if (!privacyError) return;
      if (!text) {
        privacyError.hidden = true;
        privacyError.textContent = "";
        return;
      }
      privacyError.hidden = false;
      privacyError.textContent = text;
    }

    function setFeedback(text = "", type = "error") {
      if (!text) {
        feedback.hidden = true;
        feedback.textContent = "";
        return;
      }
      feedback.hidden = false;
      feedback.className = `auth-feedback auth-feedback--${type}`;
      feedback.textContent = text;
    }

    function setOtpFeedback(text = "", type = "error") {
      if (!text) {
        otpFeedback.hidden = true;
        otpFeedback.textContent = "";
        return;
      }
      otpFeedback.hidden = false;
      otpFeedback.className = `auth-feedback auth-feedback--${type}`;
      otpFeedback.textContent = text;
    }

    function setMode(nextMode) {
      mode = nextMode;
      setFeedback("");
      setOtpFeedback("");
      if (nextMode === "update-password") {
        mainWrap.hidden = true;
        otpForm.hidden = true;
        recForm.hidden = false;
        return;
      }
      if (nextMode === "verify-otp") {
        mainWrap.hidden = true;
        recForm.hidden = true;
        otpForm.hidden = false;
        if (otpHint) {
          otpHint.textContent = pendingModalEmail
            ? `أرسلنا كود تأكيد إلى ${pendingModalEmail}. أدخل الكود هنا لتفعيل حسابك داخل التطبيق.`
            : "أدخل كود التأكيد المرسل إلى بريدك الإلكتروني لتفعيل حسابك داخل التطبيق.";
        }
        if (otpInput) {
          otpInput.value = "";
          otpInput.focus();
        }
        return;
      }
      mainWrap.hidden = false;
      otpForm.hidden = true;
      recForm.hidden = true;
      tabBtns.forEach((b) => b.classList.toggle("is-active", b.dataset.modalTab === nextMode));
      const isSignup = nextMode === "signup";
      nameWrap.hidden = !isSignup;
      forgotBtn.hidden = isSignup;
      if (privacyWrap) privacyWrap.hidden = !isSignup;
      setPrivacyError("");
      passInput.autocomplete = isSignup ? "new-password" : "current-password";
      submitBtn.textContent = isSignup ? "إنشاء حساب جديد" : "تسجيل الدخول";
    }

    privacyCheckbox?.addEventListener("change", () => {
      if (privacyCheckbox.checked) {
        setPrivacyError("");
      }
    });

    tabBtns.forEach((btn) => {
      btn.addEventListener("click", () => setMode(btn.dataset.modalTab));
    });

    modalEl.querySelector("[data-auth-close]").addEventListener("click", () => modalEl.close());
    modalEl.addEventListener("click", (e) => {
      if (e.target === modalEl) modalEl.close();
    });
    modalEl.addEventListener("close", () => {
      const fn = pendingOnSuccess;
      pendingOnSuccess = null;
      if (fn && state.status === "authenticated" && state.session) {
        Promise.resolve(fn(state.session, state.user, state.profile)).catch((err) => {
          console.warn("[SpotlyAuth] Post-auth action error:", err);
        });
      }
    });

    forgotBtn.addEventListener("click", async () => {
      setFeedback("");
      try {
        await resetPassword(emailInput.value);
        setFeedback("تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني.", "success");
      } catch (err) {
        setFeedback(err.message);
      }
    });

    otpBackBtn.addEventListener("click", () => {
      setMode("signup");
    });

    otpResendBtn.addEventListener("click", async () => {
      setOtpFeedback("");
      otpResendBtn.disabled = true;
      try {
        await resendSignupOtp(pendingModalEmail || emailInput.value);
        setOtpFeedback("تم إرسال كود تأكيد جديد إلى بريدك الإلكتروني.", "success");
      } catch (err) {
        setOtpFeedback(err.message);
      } finally {
        otpResendBtn.disabled = false;
      }
    });

    otpForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      setOtpFeedback("");
      otpSubmitBtn.disabled = true;
      try {
        await verifySignupOtp(pendingModalEmail || emailInput.value, otpInput.value);
        modalEl.close();
      } catch (err) {
        setOtpFeedback(err.message);
      } finally {
        otpSubmitBtn.disabled = false;
      }
    });

    modalEl.querySelector("#spotly-modal-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      setFeedback("");
      setPrivacyError("");
      submitBtn.disabled = true;
      try {
        if (mode === "signup") {
          if (!privacyCheckbox?.checked) {
            setPrivacyError("لازم توافق على سياسة الخصوصية الأول");
            privacyCheckbox?.focus();
            return;
          }
          const res = await signUpWithEmail({
            email: emailInput.value,
            password: passInput.value,
            displayName: nameInput.value,
            privacyAccepted: true,
            privacyAcceptedAt: new Date().toISOString(),
          });
          if (res?.session) {
            modalEl.close();
          } else {
            pendingModalEmail = String(emailInput.value || "").trim();
            setMode("verify-otp");
          }
        } else {
          await signInWithEmail(emailInput.value, passInput.value);
          modalEl.close();
        }
      } catch (err) {
        setFeedback(err.message);
      } finally {
        submitBtn.disabled = false;
      }
    });

    recForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const recFeedback = modalEl.querySelector("#spotly-modal-recovery-feedback");
      recFeedback.hidden = true;
      try {
        await updatePassword(modalEl.querySelector("#spotly-modal-new-password").value);
        recFeedback.hidden = false;
        recFeedback.className = "auth-feedback auth-feedback--success";
        recFeedback.textContent = "تم تحديث كلمة المرور بنجاح!";
        setTimeout(() => modalEl.close(), 1200);
      } catch (err) {
        recFeedback.hidden = false;
        recFeedback.className = "auth-feedback auth-feedback--error";
        recFeedback.textContent = err.message;
      }
    });

    modalEl._setOptions = ({ title, message, mode: nextMode = "login", onSuccess = null }) => {
      titleEl.textContent = title || "أنشئ حساب Spotly";
      msgEl.textContent = message || "سجّل دخولك للاستفادة من جميع ميزات Spotly.";
      pendingOnSuccess = typeof onSuccess === "function" ? onSuccess : null;
      setMode(nextMode);
    };

    return modalEl;
  }

  function openAuthModal(options = {}) {
    const modal = ensureAuthModal();
    modal._setOptions(options);
    if (!modal.open) {
      modal.showModal();
    }
  }

  async function requireAuth(actionFn, promptOptions = {}) {
    await init();
    if (state.status === "authenticated" && state.session) {
      if (typeof actionFn === "function") {
        return actionFn(state.session, state.user, state.profile);
      }
      return true;
    }
    const modalOptions = { ...promptOptions };
    if (promptOptions?.continueAfterAuth && typeof actionFn === "function" && !modalOptions.onSuccess) {
      modalOptions.onSuccess = actionFn;
    }
    openAuthModal(modalOptions);
    return false;
  }

  function ensureLogoutModal() {
    if (logoutModalEl) return logoutModalEl;

    logoutModalEl = document.createElement("dialog");
    logoutModalEl.id = "spotly-logout-modal";
    logoutModalEl.className = "spotly-auth-dialog";
    logoutModalEl.setAttribute("aria-labelledby", "spotly-logout-title");
    logoutModalEl.innerHTML = `
      <div class="spotly-auth-dialog__head">
        <div>
          <h2 id="spotly-logout-title" class="spotly-auth-dialog__title">تأكيد تسجيل الخروج</h2>
          <p class="spotly-auth-dialog__msg">
            هل أنت متأكد من تسجيل خروجك؟ بياناتك وذكرياتك وإنجازاتك سيتم حفظها بأمان على هذا الحساب، ويمكنك تسجيل
            الدخول مجددًا في أي وقت.
          </p>
        </div>
        <button type="button" class="spotly-auth-dialog__close" data-logout-cancel aria-label="إغلاق">×</button>
      </div>
      <div class="spotly-confirm-actions">
        <button type="button" class="spotly-confirm-danger" id="spotly-logout-confirm">نعم، تسجيل الخروج</button>
        <button type="button" class="spotly-confirm-cancel" data-logout-cancel>إلغاء</button>
      </div>
    `;
    document.body.appendChild(logoutModalEl);

    const confirmBtn = logoutModalEl.querySelector("#spotly-logout-confirm");
    logoutModalEl.querySelectorAll("[data-logout-cancel]").forEach((btn) => {
      btn.addEventListener("click", () => logoutModalEl.close());
    });
    logoutModalEl.addEventListener("click", (e) => {
      if (e.target === logoutModalEl) logoutModalEl.close();
    });
    confirmBtn.addEventListener("click", async () => {
      confirmBtn.disabled = true;
      try {
        logoutModalEl.close();
        await signOut();
      } finally {
        confirmBtn.disabled = false;
      }
    });

    return logoutModalEl;
  }

  function requestSignOut() {
    const modal = ensureLogoutModal();
    if (!modal.open) {
      modal.showModal();
    }
  }

  window.SpotlyAuth = {
    init,
    getState,
    isAuthenticated: () => state.status === "authenticated",
    isGuest: () => state.status !== "authenticated",
    hasGuestFlag,
    onAuthStateChange,
    signInWithEmail,
    signUpWithEmail,
    verifySignupOtp,
    resendSignupOtp,
    resetPassword,
    updatePassword,
    refreshProfile,
    updateProfile,
    signOut,
    deleteAccount,
    requestSignOut,
    continueAsGuest,
    openAuthModal,
    requireAuth,
    getDisplayName,
    getAvatarUrl,
    shouldShowOfficialFollowBanner,
    dismissOfficialFollowBanner,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      init();
    });
  } else {
    init();
  }
})();
