/* ===== SPOTLY — Profile Page Controller (Profile Edit, Avatar Upload, User Posts & Logout Modal) ===== */
(() => {
  const supa = window.SpotlySupabase;
  const auth = window.SpotlyAuth;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const sanitizeUrl = supa?.sanitizeUrl || ((u) => String(u || ""));
  const byId = (id) => document.getElementById(id);

  const els = {
    loading: byId("profile-loading"),
    guestGate: byId("profile-guest-gate"),
    shell: byId("profile-shell"),
    openLoginBtn: byId("profile-open-login-btn"),
    avatarBox: byId("prof-avatar-box"),
    avatarInput: byId("prof-avatar-input"),
    displayName: byId("prof-display-name"),
    username: byId("prof-username"),
    bio: byId("prof-bio"),
    editToggle: byId("prof-edit-toggle"),
    editForm: byId("prof-edit-form"),
    inputName: byId("prof-input-name"),
    inputUsername: byId("prof-input-username"),
    inputBio: byId("prof-input-bio"),
    editFeedback: byId("prof-edit-feedback"),
    editSave: byId("prof-edit-save"),
    editCancel: byId("prof-edit-cancel"),
    logoutBtn: byId("prof-logout-btn"),
    postsList: byId("prof-posts-list"),
  };

  function setEditFeedback(msg = "", type = "error") {
    if (!els.editFeedback) return;
    if (!msg) {
      els.editFeedback.hidden = true;
      els.editFeedback.textContent = "";
      return;
    }
    els.editFeedback.hidden = false;
    els.editFeedback.className = `auth-feedback auth-feedback--${type}`;
    els.editFeedback.textContent = msg;
  }

  function switchTab(tabName) {
    document.querySelectorAll("[data-profile-tab]").forEach((btn) => {
      const active = btn.getAttribute("data-profile-tab") === tabName;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    byId("panel-prof-posts").hidden = tabName !== "posts";
    byId("panel-prof-memories").hidden = tabName !== "memories";
    byId("panel-prof-passport").hidden = tabName !== "passport";
  }

  function renderProfileHeader(st) {
    const name = st.displayName || "مستكشف Spotly";
    const uname = st.username ? `@${st.username}` : "";
    const bio = st.profile?.bio || "لا توجد نبذة شخصية بعد.";
    const avatarUrl = sanitizeUrl(st.avatarUrl || "");

    els.displayName.textContent = name;
    els.username.textContent = uname || "—";
    els.bio.textContent = bio;
    els.inputName.value = name;
    els.inputUsername.value = st.username || "";
    els.inputBio.value = st.profile?.bio || "";

    if (avatarUrl) {
      els.avatarBox.outerHTML = `<img id="prof-avatar-box" class="prof-avatar" src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(name)}" />`;
      els.avatarBox = byId("prof-avatar-box");
    } else {
      const initial = (name || "S").trim().charAt(0).toUpperCase();
      els.avatarBox.outerHTML = `<div id="prof-avatar-box" class="prof-avatar">${escapeHtml(initial)}</div>`;
      els.avatarBox = byId("prof-avatar-box");
    }
  }

  async function loadUserPosts(userId) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client || !els.postsList) return;

    const { data, error } = await client
      .from("posts")
      .select("id, title, content, created_at, post_images(image_url)")
      .eq("user_id", userId)
      .eq("is_deleted", false)
      .order("created_at", { ascending: false });

    if (error) {
      els.postsList.innerHTML = `<div class="state-box state-box--error"><p>${escapeHtml(error.message)}</p></div>`;
      return;
    }

    const posts = Array.isArray(data) ? data : [];
    if (!posts.length) {
      els.postsList.innerHTML = `<div class="state-box"><h3>لم تنشر أي خروجات بعد</h3><p>شارك أول تجربة لك في <a href="community.html" style="color:#087a90;font-weight:800;">مجتمع Spotly</a>.</p></div>`;
      return;
    }

    els.postsList.innerHTML = posts
      .map(
        (p) => `
          <article class="comm-card">
            <h3 class="comm-card__title">
              <a href="post.html?id=${encodeURIComponent(p.id)}">${escapeHtml(p.title)}</a>
            </h3>
            <p class="comm-card__body">${escapeHtml(p.content)}</p>
            <div class="comm-card__foot">
              <a class="comm-btn comm-btn--cyan" href="post.html?id=${encodeURIComponent(p.id)}">فتح المنشور والتعليقات</a>
            </div>
          </article>
        `,
      )
      .join("");
  }

  async function syncProfileState(st) {
    els.loading.hidden = true;
    if (!st.isAuthenticated || !st.user) {
      els.shell.hidden = true;
      els.guestGate.hidden = false;
      return;
    }

    els.guestGate.hidden = true;
    els.shell.hidden = false;
    renderProfileHeader(st);

    await Promise.all([
      loadUserPosts(st.user.id),
      window.SpotlyPassport?.load?.(st.user.id),
    ]);
    document.dispatchEvent(new CustomEvent("spotly:profile-ready"));
  }

  /* ---------- Events ---------- */
  document.querySelectorAll("[data-profile-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.getAttribute("data-profile-tab")));
  });

  els.openLoginBtn?.addEventListener("click", () => {
    auth.openAuthModal({
      title: "تسجيل الدخول إلى Spotly",
      message: "سجّل دخولك أو أنشئ حسابًا للوصول إلى ملفك الشخصي وذكرياتك وأوسمتك.",
    });
  });

  els.logoutBtn?.addEventListener("click", () => {
    auth.requestSignOut();
  });

  els.editToggle?.addEventListener("click", () => {
    els.editForm.hidden = !els.editForm.hidden;
    setEditFeedback("");
  });
  els.editCancel?.addEventListener("click", () => {
    els.editForm.hidden = true;
    setEditFeedback("");
  });

  els.editForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    setEditFeedback("");
    els.editSave.disabled = true;
    try {
      await auth.updateProfile({
        displayName: els.inputName.value,
        username: els.inputUsername.value,
        bio: els.inputBio.value,
      });
      setEditFeedback("تم حفظ تعديلات ملفك الشخصي بنجاح.", "success");
      setTimeout(() => {
        els.editForm.hidden = true;
      }, 900);
    } catch (err) {
      setEditFeedback(err?.message || "تعذر حفظ التعديلات.");
    } finally {
      els.editSave.disabled = false;
    }
  });

  els.avatarInput?.addEventListener("change", async () => {
    const file = els.avatarInput.files?.[0];
    const st = auth?.getState();
    const client = supa?.getClient ? supa.getClient() : null;
    if (!file || !st?.user || !client) return;

    const allowed = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
    const ext = allowed[file.type];
    if (!ext || file.size > 3 * 1024 * 1024) {
      setEditFeedback("الصورة يجب أن تكون JPG أو PNG أو WebP وبحد أقصى 3 ميجابايت.");
      els.editForm.hidden = false;
      return;
    }

    const path = `${st.user.id}/avatar-${Date.now()}.${ext}`;
    const { error: uploadErr } = await client.storage.from("avatars").upload(path, file, {
      contentType: file.type,
      cacheControl: "3600",
      upsert: true,
    });
    if (uploadErr) {
      setEditFeedback(`تعذر رفع الصورة: ${uploadErr.message}`);
      els.editForm.hidden = false;
      return;
    }
    const { data: pub } = client.storage.from("avatars").getPublicUrl(path);
    if (pub?.publicUrl) {
      await auth.updateProfile({ avatarUrl: pub.publicUrl });
    }
  });

  async function init() {
    const params = new URLSearchParams(window.location.search);
    const initialTab = params.get("action") === "add-memory" ? "memories" : params.get("tab") || "posts";
    if (["posts", "memories", "passport"].includes(initialTab)) {
      switchTab(initialTab);
    }

    const st = await auth.init();
    await syncProfileState(st);
    auth.onAuthStateChange((nextState) => {
      syncProfileState(nextState);
    });
  }

  init();
})();
