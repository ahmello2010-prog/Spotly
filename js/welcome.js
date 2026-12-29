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
  const otpHint = document.getElementById("welcome-otp-hint");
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
  const otpWrap = document.getElementById("welcome-otp-wrap");
  const otpInput = document.getElementById("welcome-otp");
  const otpActions = document.getElementById("welcome-otp-actions");
  const resendOtpBtn = document.getElementById("welcome-resend-otp-btn");
  const backSignupBtn = document.getElementById("welcome-back-signup-btn");
  const forgotBtn = document.getElementById("welcome-forgot-btn");
  const backLoginBtn = document.getElementById("welcome-back-login-btn");
  const goVerifyBtn = document.getElementById("welcome-go-verify-btn");
  const submitBtn = document.getElementById("welcome-submit-btn");
  const feedback = document.getElementById("welcome-feedback");
  const privacyWrap = document.getElementById("welcome-privacy-wrap");
  const privacyRow = document.getElementById("welcome-privacy-row");
  const privacyCheckbox = document.getElementById("welcome-privacy-consent");
  const privacyError = document.getElementById("welcome-privacy-error");

  // Modes: 'login' | 'signup' | 'verify-otp' | 'forgot' | 'update-password'
  let mode = "login";
  let userOpenedCard = false;
  let pendingVerifyEmail = "";
  let resetCooldownSec = 0;
  let resetTimer = null;
  let otpCooldownSec = 0;
  let otpTimer = null;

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

  function showPrivacyError(message = "") {
    if (privacyRow) privacyRow.classList.toggle("is-invalid", Boolean(message));
    if (privacyCheckbox) privacyCheckbox.setAttribute("aria-invalid", message ? "true" : "false");
    if (!privacyError) return;
    if (!message) {
      privacyError.hidden = true;
      privacyError.textContent = "";
      return;
    }
    privacyError.hidden = false;
    privacyError.textContent = message;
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

  function updateResendOtpState() {
    if (!resendOtpBtn) return;
    if (otpCooldownSec > 0) {
      resendOtpBtn.disabled = true;
      resendOtpBtn.textContent = `إعادة الإرسال بعد ${otpCooldownSec} ثانية`;
    } else {
      resendOtpBtn.disabled = false;
      resendOtpBtn.textContent = "إعادة إرسال الكود";
    }
  }

  function startOtpCooldown(seconds = 60) {
    clearInterval(otpTimer);
    otpCooldownSec = seconds;
    updateResendOtpState();
    otpTimer = setInterval(() => {
      otpCooldownSec -= 1;
      if (otpCooldownSec <= 0) {
        clearInterval(otpTimer);
        otpCooldownSec = 0;
      }
      updateResendOtpState();
    }, 1000);
  }

  function setMode(nextMode) {
    mode = nextMode;
    showFeedback("");
    if (goVerifyBtn) goVerifyBtn.hidden = true;
    if (submitBtn) submitBtn.disabled = false;

    tabBtns.forEach((btn) => {
      const active = btn.dataset.welcomeTab === nextMode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    const isLogin = nextMode === "login";
    const isSignup = nextMode === "signup";
    const isVerifyOtp = nextMode === "verify-otp";
    const isForgot = nextMode === "forgot";
    const isUpdatePassword = nextMode === "update-password";

    if (tabsWrap) tabsWrap.hidden = isForgot || isUpdatePassword || isVerifyOtp;
    if (recoveryHint) recoveryHint.hidden = !isForgot;
    if (otpHint) {
      otpHint.hidden = !isVerifyOtp;
      if (isVerifyOtp) {
        otpHint.textContent = pendingVerifyEmail
          ? `أرسلنا كود تأكيد من 6 أرقام إلى ${pendingVerifyEmail}. أدخله هنا لتفعيل حسابك فورًا داخل التطبيق.`
          : "أدخل كود التأكيد المرسل إلى بريدك الإلكتروني لتفعيل حسابك مباشرة داخل التطبيق.";
      }
    }
    if (nameWrap) nameWrap.hidden = !isSignup;
    if (emailWrap) emailWrap.hidden = isUpdatePassword || isVerifyOtp;
    if (passwordWrap) passwordWrap.hidden = isForgot || isVerifyOtp;
    if (confirmPasswordWrap) confirmPasswordWrap.hidden = !isUpdatePassword;
    if (otpWrap) otpWrap.hidden = !isVerifyOtp;
    if (otpActions) otpActions.hidden = !isVerifyOtp;
    if (forgotBtn) forgotBtn.hidden = !isLogin;
    if (backLoginBtn) backLoginBtn.hidden = !isForgot;
    if (actionsWrap) actionsWrap.hidden = isUpdatePassword;
    if (guestBtn) guestBtn.hidden = isUpdatePassword;
    if (privacyWrap) privacyWrap.hidden = !isSignup;
    showPrivacyError("");
    syncTriggerExpanded();

    if (emailInput) emailInput.required = !isUpdatePassword && !isVerifyOtp;
    if (passwordInput) {
      passwordInput.required = !isForgot && !isVerifyOtp;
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
    if (otpInput) {
      otpInput.required = isVerifyOtp;
      if (!isVerifyOtp) otpInput.value = "";
    }

    if (cardTitle && cardDesc) {
      if (isForgot) {
        cardTitle.textContent = "استعادة كلمة المرور";
        cardDesc.textContent = "سنرسل لك رسالة بريدية تحتوي على رابط تعيين كلمة مرور جديدة.";
      } else if (isUpdatePassword) {
        cardTitle.textContent = "تعيين كلمة مرور جديدة";
        cardDesc.textContent = "اختر كلمة مرور قوية جديدة لحسابك في Spotly ثم احفظها.";
      } else if (isVerifyOtp) {
        cardTitle.textContent = "تأكيد الحساب داخل Spotly";
        cardDesc.textContent = "أدخل كود التفعيل المكون من 6 أرقام لإتمام التسجيل بدون مغادرة التطبيق.";
      } else {
        cardTitle.textContent = "ابدأ رحلتك في Spotly";
        cardDesc.textContent = "أنشئ حسابًا بالبريد الإلكتروني لتحفظ ذكرياتك وإنجازاتك، أو تصفح التطبيق مباشرة كضيف.";
      }
    }

    if (submitBtn) {
      if (isSignup) submitBtn.textContent = "إنشاء حساب جديد";
      else if (isVerifyOtp) submitBtn.textContent = "تأكيد الحساب والدخول";
      else if (isForgot) updateResetButtonState();
      else if (isUpdatePassword) submitBtn.textContent = "حفظ كلمة المرور الجديدة";
      else submitBtn.textContent = "تسجيل الدخول";
    }

    if (isForgot) {
      emailInput?.focus();
    } else if (isUpdatePassword) {
      passwordInput?.focus();
    } else if (isVerifyOtp) {
      otpInput?.focus();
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

  privacyCheckbox?.addEventListener("change", () => {
    if (privacyCheckbox.checked) {
      showPrivacyError("");
    }
  });

  forgotBtn?.addEventListener("click", () => {
    setMode("forgot");
  });

  backLoginBtn?.addEventListener("click", () => {
    setMode("login");
  });

  backSignupBtn?.addEventListener("click", () => {
    setMode("signup");
  });

  goVerifyBtn?.addEventListener("click", () => {
    pendingVerifyEmail = String(emailInput?.value || pendingVerifyEmail || "").trim();
    setMode("verify-otp");
  });

  resendOtpBtn?.addEventListener("click", async () => {
    showFeedback("");
    try {
      await auth.resendSignupOtp(pendingVerifyEmail || emailInput?.value || "");
      showFeedback("تم إرسال كود تأكيد جديد إلى بريدك الإلكتروني.", "success");
      startOtpCooldown(60);
    } catch (err) {
      showFeedback(err?.message || "تعذر إعادة إرسال الكود حاليًا.");
    }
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

      if (mode === "verify-otp") {
        if (submitBtn) submitBtn.textContent = "جاري التأكيد…";
        await auth.verifySignupOtp(pendingVerifyEmail || emailInput?.value || "", otpInput?.value || "");
        showFeedback("تم تأكيد حسابك بنجاح! جاري تحويلك إلى Spotly…", "success");
        window.location.replace("main.html");
        return;
      }

      if (mode === "signup") {
        if (!privacyCheckbox?.checked) {
          showPrivacyError("لازم توافق على سياسة الخصوصية الأول");
          privacyCheckbox?.focus();
          return;
        }
        const signupEmail = String(emailInput?.value || "").trim();
        const res = await auth.signUpWithEmail({
          email: signupEmail,
          password: passwordInput?.value || "",
          displayName: nameInput?.value || "",
          privacyAccepted: true,
          privacyAcceptedAt: new Date().toISOString(),
        });
        if (res?.session) {
          window.location.replace("main.html");
          return;
        }
        pendingVerifyEmail = signupEmail;
        setMode("verify-otp");
        startOtpCooldown(60);
        return;
      }

      await auth.signInWithEmail(emailInput?.value || "", passwordInput?.value || "");
      window.location.replace("main.html");
    } catch (err) {
      const msg = err?.message || "حدث خطأ غير متوقع. حاول مجددًا.";
      showFeedback(msg);
      if (mode === "login" && /تأكيد بريدك الإلكتروني|email not confirmed/i.test(msg) && goVerifyBtn) {
        pendingVerifyEmail = String(emailInput?.value || "").trim();
        goVerifyBtn.hidden = false;
      }
      if (mode === "forgot") updateResetButtonState();
    } finally {
      if (submitBtn && mode !== "forgot") {
        submitBtn.disabled = false;
        if (mode === "signup") submitBtn.textContent = "إنشاء حساب جديد";
        else if (mode === "verify-otp") submitBtn.textContent = "تأكيد الحساب والدخول";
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
