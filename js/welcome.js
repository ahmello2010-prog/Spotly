/* ===== SPOTLY — Welcome, Email Auth & Password Recovery Controller (index.html) ===== */
(() => {
  const auth = window.SpotlyAuth;
  const supa = window.SpotlySupabase;
  if (!auth) return;

  const authCard = document.getElementById("welcome-auth-card");
  const openLoginBtn = document.getElementById("welcome-open-login-btn");
  const openSignupBtn = document.getElementById("welcome-open-signup-btn");
  const closeCardBtn = document.getElementById("welcome-card-close");
  const actionsWrap = document.getElementById("welcome-actions");
  const loadingBox = document.getElementById("welcome-loading");
  const cardContent = document.getElementById("welcome-auth-content");
  const cardTitle = document.getElementById("welcome-card-title");
  const cardDesc = document.getElementById("welcome-card-desc");
  const tabsWrap = document.getElementById("welcome-tabs-wrap");
  const recoveryHint = document.getElementById("welcome-recovery-hint");
  const guestBtn = document.getElementById("welcome-guest-btn");
  const form = document.getElementById("welcome-auth-form");
  const tabBtns = [...document.querySelectorAll("[data-welcome-tab]")];
  const nameWrap = document.getElementById("welcome-name-wrap");
  const nameInput = document.getElementById("welcome-name");
  const emailWrap = document.getElementById("welcome-email-wrap");
  const emailInput = document.getElementById("welcome-email");
  const passwordWrap = document.getElementById("welcome-password-wrap");
  const passwordLabel = document.getElementById("welcome-password-label");
  const passwordInput = document.getElementById("welcome-password");
  const confirmPasswordWrap = document.getElementById("welcome-confirm-password-wrap");
  const confirmPasswordInput = document.getElementById("welcome-confirm-password");
  const forgotBtn = document.getElementById("welcome-forgot-btn");
  const backLoginBtn = document.getElementById("welcome-back-login-btn");
  const submitBtn = document.getElementById("welcome-submit-btn");
  const feedback = document.getElementById("welcome-feedback");

  // Modes: 'login' | 'signup' | 'forgot' | 'update-password'
  let mode = "login";
  let userOpenedCard = false;
  let resetCooldownSec = 0;
  let resetTimer = null;

  function syncTriggerExpanded() {
    const isCardOpen = Boolean(authCard && !authCard.hidden);
    if (openLoginBtn) {
      openLoginBtn.setAttribute("aria-expanded", String(isCardOpen && mode === "login"));
    }
    if (openSignupBtn) {
      openSignupBtn.setAttribute("aria-expanded", String(isCardOpen && mode === "signup"));
    }
  }

  function openAuthCard(targetMode) {
    userOpenedCard = true;
    if (loadingBox) loadingBox.hidden = true;
    if (cardContent) cardContent.hidden = false;
    if (authCard) authCard.hidden = false;
    setMode(targetMode);
    if (authCard && typeof authCard.scrollIntoView === "function") {
      authCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    if (targetMode === "signup") {
      nameInput?.focus();
    } else if (targetMode === "login") {
      emailInput?.focus();
    }
  }

  function closeAuthCard() {
    if (authCard) authCard.hidden = true;
    syncTriggerExpanded();
  }

  function showFeedback(message = "", type = "error") {
    if (!feedback) return;
    if (!message) {
      feedback.hidden = true;
      feedback.textContent = "";
      return;
    }
    feedback.hidden = false;
    feedback.className = `auth-feedback auth-feedback--${type}`;
    feedback.textContent = message;
  }

  function updateResetButtonState() {
    if (mode !== "forgot" || !submitBtn) return;
    if (resetCooldownSec > 0) {
      submitBtn.disabled = true;
      submitBtn.textContent = `إعادة الإرسال بعد ${resetCooldownSec} ثانية`;
    } else {
      submitBtn.disabled = false;
      submitBtn.textContent = "إرسال رابط إعادة التعيين";
    }
  }

  function startResetCooldown(seconds = 60) {
    clearInterval(resetTimer);
    resetCooldownSec = seconds;
    updateResetButtonState();
    resetTimer = setInterval(() => {
      resetCooldownSec -= 1;
      if (resetCooldownSec <= 0) {
        clearInterval(resetTimer);
        resetCooldownSec = 0;
      }
      updateResetButtonState();
    }, 1000);
  }

  function setMode(nextMode) {
    mode = nextMode;
    showFeedback("");
    if (submitBtn) submitBtn.disabled = false;

    tabBtns.forEach((btn) => {
      const active = btn.dataset.welcomeTab === nextMode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    const isLogin = nextMode === "login";
    const isSignup = nextMode === "signup";
    const isForgot = nextMode === "forgot";
    const isUpdatePassword = nextMode === "update-password";

    if (tabsWrap) tabsWrap.hidden = isForgot || isUpdatePassword;
    if (recoveryHint) recoveryHint.hidden = !isForgot;
    if (nameWrap) nameWrap.hidden = !isSignup;
    if (emailWrap) emailWrap.hidden = isUpdatePassword;
    if (passwordWrap) passwordWrap.hidden = isForgot;
    if (confirmPasswordWrap) confirmPasswordWrap.hidden = !isUpdatePassword;
    if (forgotBtn) forgotBtn.hidden = !isLogin;
    if (backLoginBtn) backLoginBtn.hidden = !isForgot;
    if (actionsWrap) actionsWrap.hidden = isUpdatePassword;
    if (guestBtn) guestBtn.hidden = isUpdatePassword;
    syncTriggerExpanded();

    if (emailInput) emailInput.required = !isUpdatePassword;
    if (passwordInput) {
      passwordInput.required = !isForgot;
      passwordInput.autocomplete = isSignup || isUpdatePassword ? "new-password" : "current-password";
      passwordInput.placeholder = isUpdatePassword ? "6 أحرف على الأقل" : "••••••••";
    }
    if (passwordLabel) {
      passwordLabel.textContent = isUpdatePassword ? "كلمة المرور الجديدة" : "كلمة المرور";
    }
    if (confirmPasswordInput) {
      confirmPasswordInput.required = isUpdatePassword;
      if (!isUpdatePassword) confirmPasswordInput.value = "";
    }

    if (cardTitle && cardDesc) {
      if (isForgot) {
        cardTitle.textContent = "استعادة كلمة المرور";
        cardDesc.textContent = "سنرسل لك رسالة بريدية تحتوي على رابط تعيين كلمة مرور جديدة.";
      } else if (isUpdatePassword) {
        cardTitle.textContent = "تعيين كلمة مرور جديدة";
        cardDesc.textContent = "اختر كلمة مرور قوية جديدة لحسابك في Spotly ثم احفظها.";
      } else {
        cardTitle.textContent = "ابدأ رحلتك في Spotly";
        cardDesc.textContent = "أنشئ حسابًا بالبريد الإلكتروني لتحفظ ذكرياتك وإنجازاتك، أو تصفح التطبيق مباشرة كضيف.";
      }
    }

    if (submitBtn) {
      if (isSignup) submitBtn.textContent = "إنشاء حساب جديد";
      else if (isForgot) updateResetButtonState();
      else if (isUpdatePassword) submitBtn.textContent = "حفظ كلمة المرور الجديدة";
      else submitBtn.textContent = "تسجيل الدخول";
    }

    if (isForgot) {
      emailInput?.focus();
    } else if (isUpdatePassword) {
      passwordInput?.focus();
    }
  }

  tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.dataset.welcomeTab));
  });

  openLoginBtn?.addEventListener("click", () => {
    openAuthCard("login");
  });

  openSignupBtn?.addEventListener("click", () => {
    openAuthCard("signup");
  });

  closeCardBtn?.addEventListener("click", () => {
    closeAuthCard();
  });

  guestBtn?.addEventListener("click", () => {
    auth.continueAsGuest("main.html");
  });

  forgotBtn?.addEventListener("click", () => {
    setMode("forgot");
  });

  backLoginBtn?.addEventListener("click", () => {
    setMode("login");
  });

  async function sendPasswordResetEmail(email) {
    const cleanEmail = String(email || "").trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error("أدخل بريدًا إلكترونيًا صحيحًا أولًا لإرسال رابط إعادة التعيين.");
    }

    // Use central SpotlyAuth wrapper connected directly to supabase.auth.resetPasswordForEmail
    if (typeof auth.resetPassword === "function") {
      await auth.resetPassword(cleanEmail);
      return;
    }

    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) throw new Error("تعذر الاتصال بـ Supabase حاليًا.");
    const redirectTo = new URL("index.html", window.location.href).href;
    const { error } = await client.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
    if (error) throw error;
  }

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    showFeedback("");
    if (submitBtn) submitBtn.disabled = true;

    try {
      if (mode === "forgot") {
        if (submitBtn) submitBtn.textContent = "جاري الإرسال…";
        await sendPasswordResetEmail(emailInput?.value || "");
        showFeedback(
          "تم إرسال رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني. افحص صندوق الوارد أو الرسائل غير المرغوب فيها (Spam).",
          "success",
        );
        startResetCooldown(60);
        return;
      }

      if (mode === "update-password") {
        const newPass = passwordInput?.value || "";
        const confirmPass = confirmPasswordInput?.value || "";
        if (newPass.length < 6) {
          throw new Error("كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.");
        }
        if (newPass !== confirmPass) {
          throw new Error("كلمتا المرور غير متطابقتين. تأكد من كتابتهما بشكل متطابق.");
        }
        if (submitBtn) submitBtn.textContent = "جاري الحفظ…";
        await auth.updatePassword(newPass);
        showFeedback("تم تحديث كلمة المرور بنجاح! جاري تحويلك إلى Spotly…", "success");
        setTimeout(() => {
          window.location.replace("main.html");
        }, 1100);
        return;
      }

      if (mode === "signup") {
        const res = await auth.signUpWithEmail({
          email: emailInput?.value || "",
          password: passwordInput?.value || "",
          displayName: nameInput?.value || "",
        });
        if (res?.session) {
          window.location.replace("main.html");
          return;
        }
        showFeedback("تم إنشاء حسابك! افتح بريدك الإلكتروني لتأكيد الحساب ثم سجّل الدخول.", "success");
        return;
      }

      await auth.signInWithEmail(emailInput?.value || "", passwordInput?.value || "");
      window.location.replace("main.html");
    } catch (err) {
      showFeedback(err?.message || "حدث خطأ غير متوقع. حاول مجددًا.");
      if (mode === "forgot") updateResetButtonState();
    } finally {
      if (submitBtn && mode !== "forgot") {
        submitBtn.disabled = false;
        if (mode === "signup") submitBtn.textContent = "إنشاء حساب جديد";
        else if (mode === "update-password") submitBtn.textContent = "حفظ كلمة المرور الجديدة";
        else submitBtn.textContent = "تسجيل الدخول";
      }
    }
  });

  const client = supa?.getClient ? supa.getClient() : null;
  client?.auth?.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") {
      if (authCard) authCard.hidden = false;
      if (loadingBox) loadingBox.hidden = true;
      if (cardContent) cardContent.hidden = false;
      setMode("update-password");
    }
  });

  auth.init().then((state) => {
    const isRecoveryHash = /type=recovery/i.test(`${window.location.search || ""}${window.location.hash || ""}`);
    if (state.isRecovery || isRecoveryHash) {
      if (authCard) authCard.hidden = false;
      if (loadingBox) loadingBox.hidden = true;
      if (cardContent) cardContent.hidden = false;
      setMode("update-password");
      return;
    }

    if (state.isAuthenticated) {
      window.location.replace("main.html");
      return;
    }

    if (loadingBox) loadingBox.hidden = true;
    if (cardContent) cardContent.hidden = false;
    if (!userOpenedCard) {
      if (authCard) authCard.hidden = true;
      setMode("login");
    }
  });
})();
