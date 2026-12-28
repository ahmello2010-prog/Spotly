/* ===== SPOTLY — Welcome & Auth Gate Page Controller (index.html) ===== */
(() => {
  const auth = window.SpotlyAuth;
  if (!auth) return;

  const loadingBox = document.getElementById("welcome-loading");
  const cardContent = document.getElementById("welcome-auth-content");
  const guestBtn = document.getElementById("welcome-guest-btn");
  const form = document.getElementById("welcome-auth-form");
  const tabBtns = [...document.querySelectorAll("[data-welcome-tab]")];
  const nameWrap = document.getElementById("welcome-name-wrap");
  const nameInput = document.getElementById("welcome-name");
  const emailInput = document.getElementById("welcome-email");
  const passwordInput = document.getElementById("welcome-password");
  const forgotBtn = document.getElementById("welcome-forgot-btn");
  const submitBtn = document.getElementById("welcome-submit-btn");
  const feedback = document.getElementById("welcome-feedback");

  let mode = "login";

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

  function setMode(nextMode) {
    mode = nextMode;
    showFeedback("");
    tabBtns.forEach((btn) => {
      const active = btn.dataset.welcomeTab === nextMode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    const isSignup = nextMode === "signup";
    if (nameWrap) nameWrap.hidden = !isSignup;
    if (forgotBtn) forgotBtn.hidden = isSignup;
    if (passwordInput) passwordInput.autocomplete = isSignup ? "new-password" : "current-password";
    if (submitBtn) submitBtn.textContent = isSignup ? "إنشاء حساب جديد" : "تسجيل الدخول";
  }

  tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.dataset.welcomeTab));
  });

  if (guestBtn) {
    guestBtn.addEventListener("click", () => {
      auth.continueAsGuest("main.html");
    });
  }

  if (forgotBtn) {
    forgotBtn.addEventListener("click", async () => {
      showFeedback("");
      try {
        await auth.resetPassword(emailInput?.value || "");
        showFeedback("تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني.", "success");
      } catch (err) {
        showFeedback(err.message);
      }
    });
  }

  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      showFeedback("");
      if (submitBtn) submitBtn.disabled = true;
      try {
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
        } else {
          await auth.signInWithEmail(emailInput?.value || "", passwordInput?.value || "");
          window.location.replace("main.html");
          return;
        }
      } catch (err) {
        showFeedback(err.message);
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  auth.init().then((state) => {
    if (state.isAuthenticated) {
      window.location.replace("main.html");
      return;
    }
    if (loadingBox) loadingBox.hidden = true;
    if (cardContent) cardContent.hidden = false;
  });
})();
