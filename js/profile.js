/* ===== SPOTLY — Profile Controller (Flowing View, Sidebar Drawer, Fast Post Composer + XP Rewards) ===== */
import { searchPlaces } from "./search-matching.js";

(() => {
  const supa = window.SpotlySupabase;
  const auth = window.SpotlyAuth;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const sanitizeUrl = supa?.sanitizeUrl || ((u) => String(u || ""));
  const byId = (id) => document.getElementById(id);

  const PIN_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z"/><circle cx="12" cy="10" r="3"/></svg>`;
  const KEY_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></svg>`;
  const MSG_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z"/></svg>`;
  const HEART_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.8 8.6c0 4.2-5.1 8-8.8 11-3.7-3-8.8-6.8-8.8-11a4.6 4.6 0 0 1 8.8-1.9 4.6 4.6 0 0 1 8.8 1.9Z"/></svg>`;
  const LOCK_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`;
  const EXPAND_DASHED_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3"/></svg>`;
  const MINUS_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/></svg>`;
  const VIDEO_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="6" width="13.5" height="12" rx="2.5"/><path d="m16 10 5.5-3.2v10.4L16 14z"/></svg>`;
  const AWARD_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/></svg>`;

  const CATEGORY_LABELS = {
    cafe: "كافيه ومشروبات",
    restaurant: "مطعم وأكل",
    park: "حديقة أو مكان مفتوح",
    entertainment: "ترفيه وفسح",
    cinema: "سينما",
    mall: "مول وتسوق",
    attraction: "معلم سياحي / خروجة",
    club: "نادي",
    hotel: "فندق",
  };

  const ALLOWED_MEDIA = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
  };
  const MAX_MEDIA_BYTES = 25 * 1024 * 1024; // 25 MB for photos/videos

  const els = {
    loading: byId("profile-loading"),
    guestGate: byId("profile-guest-gate"),
    notFound: byId("profile-not-found"),
    shell: byId("profile-shell"),
    openLoginBtn: byId("profile-open-login-btn"),
    sidebarToggle: byId("prof-sidebar-toggle"),
    sidebarBackdrop: byId("prof-sidebar-backdrop"),
    sidebar: byId("prof-sidebar"),
    sidebarClose: byId("prof-sidebar-close"),
    sidebarAvatar: byId("prof-sidebar-avatar"),
    sidebarName: byId("prof-sidebar-name"),
    sidebarUsername: byId("prof-sidebar-username"),
    logoutBtn: byId("prof-logout-btn"),
    avatarBox: byId("prof-avatar-box"),
    editAvatarBox: byId("prof-edit-avatar-box"),
    avatarInput: byId("prof-avatar-input"),
    avatarUploadLabel: byId("prof-avatar-upload-label"),
    avatarHelp: byId("prof-avatar-help"),
    displayName: byId("prof-display-name"),
    staffBadge: byId("prof-staff-badge"),
    rankBadges: byId("prof-rank-badges"),
    username: byId("prof-username"),
    bioDisplay: byId("prof-bio"),
    followersBtn: byId("prof-followers-btn"),
    followingBtn: byId("prof-following-btn"),
    followersCount: byId("prof-followers-count"),
    followingCount: byId("prof-following-count"),
    followActionWrap: byId("prof-follow-action-wrap"),
    followBtn: byId("prof-follow-btn"),
    editForm: byId("prof-edit-form"),
    inputName: byId("prof-input-name"),
    inputUsername: byId("prof-input-username"),
    usernameLockNote: byId("prof-username-lock-note"),
    inputBio: byId("prof-input-bio"),
    bioLockNote: byId("prof-bio-lock-note"),
    bioCounter: byId("prof-bio-counter"),
    editFeedback: byId("prof-edit-feedback"),
    editSave: byId("prof-edit-save"),
    editCancel: byId("prof-edit-cancel"),
    deleteZone: byId("prof-delete-zone"),
    deleteAccountBtn: byId("prof-delete-account-btn"),
    deleteModal: byId("prof-delete-modal"),
    deleteConfirmBtn: byId("prof-delete-confirm-btn"),
    deleteError: byId("prof-delete-error"),
    geoToggle: byId("prof-geo-toggle"),
    geoStatusText: byId("prof-geo-status-text"),
    notifToggle: byId("prof-notif-toggle"),
    notifStatusText: byId("prof-notif-status-text"),
    settingsFeedback: byId("prof-settings-feedback"),
    postsHead: byId("prof-posts-head"),
    postsHeading: byId("prof-posts-heading"),
    newPostBtn: byId("prof-new-post-btn"),
    postsRewardBanner: byId("prof-posts-reward-banner"),
    postsList: byId("prof-posts-list"),
    postBackdrop: byId("prof-post-backdrop"),
    postComposer: byId("prof-post-composer"),
    postSheetBody: byId("prof-post-sheet-body"),
    postComposerTitle: byId("prof-post-composer-title"),
    postCancel: byId("prof-post-cancel"),
    postChallengeBanner: byId("prof-post-challenge-banner"),
    postChallengeTitle: byId("prof-post-challenge-title"),
    postForm: byId("prof-post-form"),
    postPlaceSection: byId("prof-post-place-section"),
    postExpectedReward: byId("prof-post-expected-reward"),
    postPlaceSearch: byId("prof-post-place-search"),
    postPlaceResults: byId("prof-post-place-results"),
    postSelectedPlaces: byId("prof-post-selected-places"),
    postContent: byId("prof-post-content"),
    postPhotosField: byId("prof-post-photos-field"),
    postPhotos: byId("prof-post-photos"),
    mediaDropTrigger: byId("prof-media-drop-trigger"),
    postPhotoPreviews: byId("prof-post-photo-previews"),
    postFeedback: byId("prof-post-feedback"),
    postSubmit: byId("prof-post-submit"),
    postSaveMemoryBtn: byId("prof-post-save-memory-btn"),
    lightbox: byId("prof-lightbox"),
    lightboxImg: byId("prof-lightbox-img"),
    lightboxClose: byId("prof-lightbox-close"),
    followSheetBackdrop: byId("prof-follow-sheet-backdrop"),
    followSheet: byId("prof-follow-sheet"),
    followSheetTitle: byId("prof-follow-sheet-title"),
    followSheetClose: byId("prof-follow-sheet-close"),
    followSheetBody: byId("prof-follow-sheet-body"),
    notifBellWrap: byId("prof-notif-bell-wrap"),
    notifBellBtn: byId("prof-notif-bell-btn"),
    notifBadge: byId("prof-notif-badge"),
    notifPanel: byId("prof-notif-panel"),
    notifUnreadPill: byId("prof-notif-unread-pill"),
    notifMarkAllBtn: byId("prof-notif-mark-all-btn"),
    notifList: byId("prof-notif-list"),
  };

  let cachedPosts = [];
  let currentPostsUserId = null;
  let viewedProfileUserId = null;
  let isViewingOther = false;
  let isFollowingTarget = false;
  let followersCountVal = 0;
  let followingCountVal = 0;
  const expandedPostIds = new Set();
  let editingPostId = null;
  let editingOriginalTitle = "";
  let selectedPlace = null;
  let selectedFiles = [];
  let activeChallenge = null; // { challengeId, batchId, placeName }
  let currentPlaceResults = [];
  let isPublishingPost = false;
  let activePublishRequestId = null;
  let searchIndexPromise = null;
  let deleteConfirmModal = null;
  let handledInitialAction = false;
  let notificationsList = [];
  let notifUnreadCount = 0;
  let notifPanelOpen = false;
  let notifRealtimeChannel = null;
  let notifSubscribedUserId = null;

  function isVideoUrl(url) {
    return /\.(mp4|webm|mov|m4v)(\?|$)/i.test(String(url || ""));
  }

  function isVideoFile(file) {
    return Boolean(file && String(file.type || "").startsWith("video/"));
  }

  /* ---------- Sidebar Drawer Controls ---------- */
  function openSidebar() {
    if (!els.sidebar) return;
    els.sidebarBackdrop.hidden = false;
    els.sidebar.hidden = false;
    requestAnimationFrame(() => {
      els.sidebar.classList.add("is-open");
    });
    els.sidebarToggle?.setAttribute("aria-expanded", "true");
  }

  function closeSidebar() {
    if (!els.sidebar) return;
    els.sidebar.classList.remove("is-open");
    els.sidebarBackdrop.hidden = true;
    els.sidebarToggle?.setAttribute("aria-expanded", "false");
    setTimeout(() => {
      if (!els.sidebar.classList.contains("is-open")) {
        els.sidebar.hidden = true;
      }
    }, 240);
  }

  const GEO_ENABLED_KEY = "spotly_geo_enabled_v1";
  const OUTING_PREFS_KEY = "wtp_user_selection_v1";
  const profileViews = ["posts", "edit", "memories", "passport", "premium", "settings"];

  function viewFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (profileViews.includes(tab)) return tab;
    if (window.location.hash === "#premium") return "premium";
    if (params.get("action") === "add-memory" || params.get("recap") === "monthly") return "memories";
    return "posts";
  }

  function switchView(viewName, updateUrl = true) {
    const valid = profileViews.includes(viewName) ? viewName : "posts";
    document.querySelectorAll("[data-profile-view]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-profile-view") === valid);
    });
    byId("panel-prof-posts").hidden = valid !== "posts";
    byId("panel-prof-edit").hidden = valid !== "edit";
    byId("panel-prof-memories").hidden = valid !== "memories";
    byId("panel-prof-passport").hidden = valid !== "passport";
    const premiumEl = byId("panel-prof-premium");
    if (premiumEl) premiumEl.hidden = valid !== "premium";
    const settingsEl = byId("panel-prof-settings");
    if (settingsEl) settingsEl.hidden = valid !== "settings";
    if (valid === "settings") {
      refreshAccountSettingsState();
    }
    if (updateUrl) {
      const url = new URL(window.location.href);
      if (valid === "posts") url.searchParams.delete("tab");
      else url.searchParams.set("tab", valid);
      if (url.hash === "#premium") url.hash = "";
      if (["add-memory", "new-post"].includes(url.searchParams.get("action"))) url.searchParams.delete("action");
      url.searchParams.delete("recap");
      url.searchParams.delete("editPost");
      if (url.href !== window.location.href) window.history.pushState(null, "", url);
    }
    closeSidebar();
  }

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

  function setPostFeedback(msg = "", type = "error") {
    if (!els.postFeedback) return;
    if (!msg) {
      els.postFeedback.hidden = true;
      els.postFeedback.textContent = "";
      return;
    }
    els.postFeedback.hidden = false;
    els.postFeedback.className = `auth-feedback auth-feedback--${type}`;
    els.postFeedback.textContent = msg;
  }

  function formatDateAr(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    try {
      return new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
    } catch {
      return new Date(ms).toLocaleDateString("ar-EG");
    }
  }

  function renderAvatarElement(targetEl, avatarUrl, name, clsName) {
    if (!targetEl) return null;
    const id = targetEl.id;
    const initial = escapeHtml((name || "S").trim().charAt(0).toUpperCase());
    if (avatarUrl) {
      targetEl.outerHTML = `<img id="${id}" class="${clsName}" src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(name)}" />`;
    } else {
      targetEl.outerHTML = `<div id="${id}" class="${clsName}">${initial}</div>`;
    }
    return byId(id);
  }

  function updateBioCounter() {
    if (!els.bioCounter || !els.inputBio) return;
    els.bioCounter.textContent = `${els.inputBio.value.length} / 160`;
  }

  function applyStaffEditLocks(username) {
    const isStaff = Boolean(supa?.isOfficialAdminUsername?.(username));
    if (els.inputUsername) els.inputUsername.disabled = isStaff;
    if (els.usernameLockNote) els.usernameLockNote.hidden = !isStaff;
    if (els.inputBio) {
      els.inputBio.disabled = isStaff;
      if (isStaff) {
        els.inputBio.value = supa?.OFFICIAL_ADMIN_BIO || "الصفحة الرسمية للمنصة";
        updateBioCounter();
      }
    }
    if (els.bioLockNote) els.bioLockNote.hidden = !isStaff;
    if (els.avatarUploadLabel) els.avatarUploadLabel.hidden = isStaff;
    if (els.avatarHelp) {
      els.avatarHelp.textContent = isStaff
        ? "الصورة الرسمية لحسابات الإدارة والدعم الفني ثابتة ولا يمكن تغييرها."
        : "اضغط أيقونة الكاميرا لرفع صورة جديدة (JPG / PNG / WebP).";
    }
    if (els.deleteZone) els.deleteZone.hidden = isStaff;
  }

  function renderProfileHeader(st, targetProfile = null) {
    const profileObj = targetProfile || st.profile || {};
    const name = (targetProfile ? targetProfile.display_name : st.displayName) || "مستكشف Spotly";
    const rawUsername = (targetProfile ? targetProfile.username : st.username) || "";
    const uname = rawUsername ? `@${rawUsername}` : "@spotly";
    const avatarUrl =
      (supa?.resolveProfileAvatar ? supa.resolveProfileAvatar({ username: rawUsername, avatar_url: targetProfile ? targetProfile.avatar_url : st.avatarUrl }) : "") ||
      sanitizeUrl((targetProfile ? targetProfile.avatar_url : st.avatarUrl) || "");
    const bioText = supa?.resolveProfileBio
      ? supa.resolveProfileBio({ username: rawUsername, bio: profileObj.bio })
      : String(profileObj.bio || "").trim();
    const isStaff = supa?.isOfficialAdminUsername?.(rawUsername);

    els.displayName.textContent = name;
    els.username.textContent = uname;
    if (els.staffBadge) {
      if (isStaff) {
        els.staffBadge.textContent = /^spotlyadmin1$/i.test(rawUsername) ? "إدارة Spotly" : "دعم Spotly";
        els.staffBadge.hidden = false;
      } else {
        els.staffBadge.hidden = true;
        els.staffBadge.textContent = "";
      }
    }
    if (els.bioDisplay) {
      if (bioText) {
        els.bioDisplay.textContent = bioText;
        els.bioDisplay.hidden = false;
      } else {
        els.bioDisplay.textContent = "";
        els.bioDisplay.hidden = true;
      }
    }

    els.avatarBox = renderAvatarElement(els.avatarBox, avatarUrl, name, "prof-avatar");

    if (st.isAuthenticated && st.user) {
      const ownName = st.displayName || "مستكشف Spotly";
      const ownUname = st.username ? `@${st.username}` : "@spotly";
      const ownAvatar =
        (supa?.resolveProfileAvatar ? supa.resolveProfileAvatar({ username: st.username, avatar_url: st.avatarUrl }) : "") ||
        sanitizeUrl(st.avatarUrl || "");

      els.sidebarName.textContent = ownName;
      els.sidebarUsername.textContent = ownUname;
      els.inputName.value = ownName;
      els.inputUsername.value = st.username || "";
      els.inputBio.value = (
        supa?.isOfficialAdminUsername?.(st.username)
          ? supa.OFFICIAL_ADMIN_BIO
          : String(st.profile?.bio || "")
      ).slice(0, 160);
      updateBioCounter();
      applyStaffEditLocks(st.username || "");

      els.editAvatarBox = renderAvatarElement(els.editAvatarBox, ownAvatar, ownName, "prof-avatar");
      els.sidebarAvatar = renderAvatarElement(els.sidebarAvatar, ownAvatar, ownName, "prof-sidebar__mini-avatar");
    }
  }

  async function loadProfileHeaderBadges(userId) {
    if (!els.rankBadges) return;
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client || !userId) {
      els.rankBadges.hidden = true;
      els.rankBadges.innerHTML = "";
      return;
    }

    const { data, error } = await client
      .from("user_badges")
      .select("badge_id")
      .eq("user_id", userId)
      .in("badge_id", ["spotly_partner", "spotly_ambassador"]);

    if (error || !Array.isArray(data) || !data.length) {
      els.rankBadges.hidden = true;
      els.rankBadges.innerHTML = "";
      return;
    }

    const earnedIds = new Set(data.map((r) => r.badge_id));
    const pills = [];
    if (earnedIds.has("spotly_ambassador")) {
      pills.push(
        `<span class="prof-rank-badge prof-rank-badge--ambassador" title="مبروك بقيت سفير رسمي للمنصة">${AWARD_SVG}<span>سفير Spotly</span></span>`,
      );
    }
    if (earnedIds.has("spotly_partner")) {
      pills.push(
        `<span class="prof-rank-badge prof-rank-badge--partner" title="مبروك بقى ليك بصمة معانا">${AWARD_SVG}<span>شريك Spotly</span></span>`,
      );
    }

    if (!pills.length) {
      els.rankBadges.hidden = true;
      els.rankBadges.innerHTML = "";
      return;
    }

    els.rankBadges.innerHTML = pills.join("");
    els.rankBadges.hidden = false;
  }

  function renderFollowCountsAndButton() {
    const followersLabel = byId("prof-followers-label");
    if (followersLabel) followersLabel.textContent = isViewingOther ? "مهتمين بيه" : "مهتمين بيك";
    if (els.followersCount) els.followersCount.textContent = String(followersCountVal);
    if (els.followingCount) els.followingCount.textContent = String(followingCountVal);
    if (els.followActionWrap) {
      els.followActionWrap.hidden = !isViewingOther;
    }
    if (els.followBtn) {
      els.followBtn.classList.toggle("is-following", isFollowingTarget);
      els.followBtn.classList.toggle("comm-btn--primary", !isFollowingTarget);
      els.followBtn.classList.toggle("comm-btn--ghost", isFollowingTarget);
      els.followBtn.textContent = isFollowingTarget ? "مهتم ✓" : "اهتم";
    }
  }

  async function loadFollowStats(targetUserId, currentUserId) {
    followersCountVal = 0;
    followingCountVal = 0;
    isFollowingTarget = false;
    renderFollowCountsAndButton();

    const client = supa?.getClient ? supa.getClient() : null;
    if (!client || !targetUserId) return;

    try {
      const queries = [
        client.from("user_follows").select("follower_id", { count: "exact", head: true }).eq("following_id", targetUserId),
        client.from("user_follows").select("following_id", { count: "exact", head: true }).eq("follower_id", targetUserId),
      ];
      if (currentUserId && currentUserId !== targetUserId) {
        queries.push(
          client
            .from("user_follows")
            .select("follower_id")
            .eq("follower_id", currentUserId)
            .eq("following_id", targetUserId)
            .maybeSingle(),
        );
      }

      const [followersRes, followingRes, meFollowRes] = await Promise.all(queries);
      if (!followersRes.error) followersCountVal = Number(followersRes.count || 0);
      if (!followingRes.error) followingCountVal = Number(followingRes.count || 0);
      if (meFollowRes && !meFollowRes.error) isFollowingTarget = Boolean(meFollowRes.data);
      renderFollowCountsAndButton();
    } catch {
      // Table may not be created yet before running 08_follows_and_admin_accounts.sql
    }
  }

  function closeFollowSheet() {
    if (!els.followSheet) return;
    els.followSheet.classList.remove("is-open");
    els.followSheetBackdrop.hidden = true;
    document.body.style.overflow = "";
    setTimeout(() => {
      if (!els.followSheet.classList.contains("is-open")) {
        els.followSheet.hidden = true;
      }
    }, 260);
  }

  async function openFollowSheet(kind) {
    if (!els.followSheet || !viewedProfileUserId) return;
    const isFollowers = kind === "followers";
    els.followSheetTitle.textContent = isFollowers ? (isViewingOther ? "مهتمين بيه" : "مهتمين بيك") : "مهتم بيهم";
    els.followSheetBody.innerHTML = `<div class="prof-sheet__empty">جاري التحميل…</div>`;
    els.followSheetBackdrop.hidden = false;
    els.followSheet.hidden = false;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => {
      els.followSheet.classList.add("is-open");
    });

    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) {
      els.followSheetBody.innerHTML = `<div class="prof-sheet__empty">تعذر الاتصال بقاعدة البيانات.</div>`;
      return;
    }

    try {
      const col = isFollowers ? "follower_id" : "following_id";
      const filterCol = isFollowers ? "following_id" : "follower_id";
      const { data: rows, error } = await client
        .from("user_follows")
        .select(col)
        .eq(filterCol, viewedProfileUserId)
        .order("created_at", { ascending: false })
        .limit(120);

      if (error) {
        if (error.code === "PGRST205" || /user_follows|does not exist/i.test(error.message || "")) {
          els.followSheetBody.innerHTML = `<div class="prof-sheet__empty">${isFollowers ? "لا يوجد مهتمون بهذا الحساب بعد." : "لا توجد حسابات مهتم بها بعد."}</div>`;
          return;
        }
        throw error;
      }

      const ids = [...new Set((rows || []).map((r) => r[col]).filter(Boolean))];
      if (!ids.length) {
        els.followSheetBody.innerHTML = `<div class="prof-sheet__empty">${isFollowers ? "لا يوجد مهتمون بهذا الحساب بعد." : "لا توجد حسابات مهتم بها بعد."}</div>`;
        return;
      }

      const { data: profs, error: profErr } = await client
        .from("profiles")
        .select("user_id, display_name, username, avatar_url")
        .in("user_id", ids);
      if (profErr) throw profErr;

      const byUid = new Map((profs || []).map((p) => [p.user_id, p]));
      const ordered = ids.map((id) => byUid.get(id)).filter(Boolean);

      if (!ordered.length) {
        els.followSheetBody.innerHTML = `<div class="prof-sheet__empty">${isFollowers ? "لا يوجد مهتمون بهذا الحساب بعد." : "لا توجد حسابات مهتم بها بعد."}</div>`;
        return;
      }

      els.followSheetBody.innerHTML = ordered
        .map((u) => {
          const name = u.display_name || "مستكشف Spotly";
          const isStaff = supa?.isOfficialAdminUsername?.(u.username);
          const staffLabel = /^spotlyadmin1$/i.test(u.username || "") ? "إدارة" : "دعم";
          const avatar = supa?.resolveProfileAvatar ? supa.resolveProfileAvatar(u) : sanitizeUrl(u.avatar_url || "");
          const initial = escapeHtml((name || "S").trim().charAt(0).toUpperCase());
          const avatarHtml = avatar
            ? `<img class="prof-sheet__avatar" src="${escapeHtml(avatar)}" alt="" />`
            : `<span class="prof-sheet__avatar" aria-hidden="true">${initial}</span>`;
          return `
            <a class="prof-sheet__user" href="profile.html?user=${encodeURIComponent(u.user_id)}">
              ${avatarHtml}
              <div class="prof-sheet__meta">
                <div class="prof-sheet__name">
                  <span>${escapeHtml(name)}</span>
                  ${isStaff ? `<span class="comm-staff-badge comm-staff-badge--sm">${escapeHtml(staffLabel)}</span>` : ""}
                </div>
                ${u.username ? `<div class="prof-sheet__username" dir="ltr">@${escapeHtml(u.username)}</div>` : ""}
              </div>
              <span class="prof-sheet__open">فتح الحساب</span>
            </a>
          `;
        })
        .join("");
    } catch (err) {
      els.followSheetBody.innerHTML = `<div class="prof-sheet__empty">${escapeHtml(err?.message || "تعذر تحميل القائمة حاليًا.")}</div>`;
    }
  }

  /* ---------- In-App Interaction Notifications Bell ---------- */
  const NOTIF_BELL_EMPTY_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>`;
  const NOTIF_FOLLOW_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>`;
  const NOTIF_CHECK_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;
  const NOTIF_REJECT_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`;

  function formatRelativeTimeAr(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 60) return "الآن";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return diffMin === 1 ? "منذ دقيقة" : diffMin === 2 ? "منذ دقيقتين" : `منذ ${diffMin} دقيقة`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return diffHours === 1 ? "منذ ساعة" : diffHours === 2 ? "منذ ساعتين" : `منذ ${diffHours} ساعة`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays === 1) return "أمس";
    if (diffDays < 7) return `منذ ${diffDays} أيام`;
    return formatDateAr(iso);
  }

  function sanitizeNotificationLink(rawUrl) {
    const val = String(rawUrl || "").trim();
    if (!val) return "";
    if (
      /^(post\.html\?id=|profile\.html\?((user|u)=|tab=(passport|premium))|pages\/place\.html\?id=|track\.html(\?code=[^#\s]*)?$)/i.test(
        val,
      )
    ) {
      return val;
    }
    return "";
  }

  function getNotificationFallbackLink(item) {
    if (!item) return "";
    if (item.post_id && item.comment_id) {
      return `post.html?id=${encodeURIComponent(item.post_id)}&comment=${encodeURIComponent(item.comment_id)}`;
    }
    if (item.post_id) return `post.html?id=${encodeURIComponent(item.post_id)}`;
    if (item.type === "follow" && item.actor_id) return `profile.html?user=${encodeURIComponent(item.actor_id)}`;
    if (item.type === "badge_earned") return "profile.html?tab=passport";
    if (item.type === "place_rejected") return "track.html";
    if (item.type === "place_approved" && item.place_id) return `pages/place.html?id=${encodeURIComponent(item.place_id)}`;
    return "";
  }

  function getNotificationTypeBadgeSvg(type) {
    if (type === "comment") return MSG_SVG;
    if (type === "like" || type === "comment_like") return HEART_SVG;
    if (type === "follow") return NOTIF_FOLLOW_SVG;
    if (type === "place_approved") return NOTIF_CHECK_SVG;
    if (type === "place_rejected") return NOTIF_REJECT_SVG;
    if (type === "badge_earned") return AWARD_SVG;
    return NOTIF_BELL_EMPTY_SVG;
  }

  function updateNotificationBadgeUi() {
    notifUnreadCount = notificationsList.reduce((acc, item) => acc + (item.is_read ? 0 : 1), 0);
    if (els.notifBadge) {
      els.notifBadge.hidden = notifUnreadCount <= 0;
      els.notifBadge.textContent = notifUnreadCount > 99 ? "99+" : String(notifUnreadCount);
    }
    if (els.notifBellBtn) {
      els.notifBellBtn.classList.toggle("has-unread", notifUnreadCount > 0);
      els.notifBellBtn.setAttribute(
        "aria-label",
        notifUnreadCount > 0 ? `إشعارات التفاعل (${notifUnreadCount} غير مقروء)` : "إشعارات التفاعل",
      );
    }
    if (els.notifUnreadPill) {
      els.notifUnreadPill.hidden = notifUnreadCount <= 0;
      els.notifUnreadPill.textContent = `${notifUnreadCount} جديد`;
    }
    if (els.notifMarkAllBtn) {
      els.notifMarkAllBtn.hidden = notifUnreadCount <= 0;
    }
  }

  function renderNotificationsList() {
    updateNotificationBadgeUi();
    if (!els.notifList) return;

    if (!notificationsList.length) {
      els.notifList.innerHTML = `
        <div class="prof-notif-empty">
          ${NOTIF_BELL_EMPTY_SVG}
          <span>مفيش إشعارات تفاعل دلوقتي — لما حد يعلّق على بوستك، يعجب بكلامك أو تعليقك، يهتم بصفحتك، أو يتم قبول أو رفض مكان أضفته هتوصلك هنا وعلى إشعارات جهازك فورًا.</span>
        </div>
      `;
      return;
    }

    els.notifList.innerHTML = notificationsList
      .map((item) => {
        const type = ["comment", "like", "comment_like", "follow", "place_approved", "place_rejected", "badge_earned"].includes(item.type)
          ? item.type
          : "comment";
        const actor = item.actor || {};
        const actorName = actor.display_name || "مستكشف Spotly";
        const actorAvatar = supa?.resolveProfileAvatar
          ? supa.resolveProfileAvatar(actor)
          : sanitizeUrl(actor.avatar_url || "");
        const actorInitial = escapeHtml((actorName || "S").trim().charAt(0).toUpperCase());

        const avatarHtml =
          type === "badge_earned"
            ? `<div class="prof-notif-item__avatar prof-notif-item__avatar--badge">${AWARD_SVG}</div>`
            : type === "place_rejected"
              ? `<div class="prof-notif-item__avatar prof-notif-item__avatar--rejected">${PIN_SVG}</div>`
              : type === "place_approved"
                ? `<div class="prof-notif-item__avatar prof-notif-item__avatar--place">${PIN_SVG}</div>`
                : actorAvatar
                  ? `<img class="prof-notif-item__avatar" src="${escapeHtml(actorAvatar)}" alt="${escapeHtml(actorName)}" loading="lazy" />`
                  : `<div class="prof-notif-item__avatar">${actorInitial}</div>`;

        const typeBadgeHtml = `<span class="prof-notif-item__type-badge prof-notif-item__type-badge--${type}">${getNotificationTypeBadgeSvg(type)}</span>`;
        const fullBodyClass = type === "place_rejected" || type === "badge_earned" ? " prof-notif-item__body--full" : "";

        return `
          <button
            type="button"
            class="prof-notif-item ${item.is_read ? "" : "is-unread"}"
            data-notif-id="${escapeHtml(item.id)}">
            <div class="prof-notif-item__avatar-wrap">
              ${avatarHtml}
              ${typeBadgeHtml}
            </div>
            <div class="prof-notif-item__content">
              <p class="prof-notif-item__title">${escapeHtml(item.title || "إشعار جديد")}</p>
              ${item.body ? `<p class="prof-notif-item__body${fullBodyClass}">${escapeHtml(item.body)}</p>` : ""}
              <span class="prof-notif-item__time">${escapeHtml(formatRelativeTimeAr(item.created_at))}</span>
            </div>
            ${item.is_read ? "<span></span>" : `<span class="prof-notif-item__dot" aria-label="غير مقروء"></span>`}
          </button>
        `;
      })
      .join("");
  }

  function closeNotificationsPanel() {
    notifPanelOpen = false;
    if (els.notifPanel) els.notifPanel.hidden = true;
    els.notifBellBtn?.setAttribute("aria-expanded", "false");
  }

  function openNotificationsPanel() {
    if (!els.notifPanel || !els.notifBellBtn) return;
    notifPanelOpen = true;
    els.notifPanel.hidden = false;
    els.notifBellBtn.setAttribute("aria-expanded", "true");
    const uid = auth?.getState?.()?.user?.id;
    if (uid) loadMyNotifications(uid);
  }

  async function cleanupNotificationsRealtime() {
    const client = supa?.getClient ? supa.getClient() : null;
    if (notifRealtimeChannel && client?.removeChannel) {
      try {
        await client.removeChannel(notifRealtimeChannel);
      } catch {
        // Ignore cleanup errors
      }
    }
    notifRealtimeChannel = null;
    notifSubscribedUserId = null;
  }

  function subscribeNotificationsRealtime(userId) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client || !userId || typeof client.channel !== "function") return;
    if (notifSubscribedUserId === userId && notifRealtimeChannel) return;
    cleanupNotificationsRealtime();
    notifSubscribedUserId = userId;
    notifRealtimeChannel = client
      .channel(`prof-notifications-${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "user_notifications", filter: `user_id=eq.${userId}` },
        () => {
          loadMyNotifications(userId);
        },
      )
      .subscribe();
  }

  async function loadMyNotifications(userId) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client || !userId) return;

    let { data, error } = await client
      .from("user_notifications")
      .select(
        "id, actor_id, type, post_id, comment_id, place_id, submission_id, title, body, link_url, is_read, created_at, actor:profiles!user_notifications_actor_id_fkey(display_name, username, avatar_url)",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(30);

    if (error && (error.code === "PGRST200" || /profiles/i.test(error.message || ""))) {
      const fallback = await client
        .from("user_notifications")
        .select("id, actor_id, type, post_id, comment_id, place_id, submission_id, title, body, link_url, is_read, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(30);
      data = fallback.data;
      error = fallback.error;
    }

    if (error) {
      if (error.code === "PGRST205" || /user_notifications|does not exist/i.test(error.message || "")) {
        notificationsList = [];
        renderNotificationsList();
      }
      return;
    }

    notificationsList = Array.isArray(data) ? data : [];
    renderNotificationsList();
  }

  async function markNotificationRead(notifId) {
    const client = supa?.getClient ? supa.getClient() : null;
    const uid = auth?.getState?.()?.user?.id;
    if (!client || !uid || !notifId) return;

    notificationsList = notificationsList.map((n) => (n.id === notifId ? { ...n, is_read: true } : n));
    renderNotificationsList();

    const { error } = await client.rpc("mark_my_notifications_read", { p_notification_id: notifId });
    if (error) {
      await client
        .from("user_notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq("id", notifId)
        .eq("user_id", uid);
    }
  }

  async function markAllNotificationsRead() {
    const client = supa?.getClient ? supa.getClient() : null;
    const uid = auth?.getState?.()?.user?.id;
    if (!client || !uid) return;

    notificationsList = notificationsList.map((n) => ({ ...n, is_read: true }));
    renderNotificationsList();

    const { error } = await client.rpc("mark_my_notifications_read", { p_notification_id: null });
    if (error) {
      await client
        .from("user_notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq("user_id", uid)
        .eq("is_read", false);
    }
  }

  /* ---------- Post Composer Helpers ---------- */
  function isValidCoordPair(lat, lng) {
    if (lat === null || lat === undefined || lng === null || lng === undefined) return false;
    if (typeof lat === "string" && lat.trim() === "") return false;
    if (typeof lng === "string" && lng.trim() === "") return false;
    const nLat = Number(lat);
    const nLng = Number(lng);
    return Number.isFinite(nLat) && Number.isFinite(nLng) && nLat >= -90 && nLat <= 90 && nLng >= -180 && nLng <= 180;
  }

  function buildPlaceAddress(place) {
    if (!place || typeof place !== "object") return "";
    const explicit = String(place.address || place.fullAddress || "").trim();
    if (explicit) return explicit;
    const parts = [];
    for (const part of [place.district, place.city, place.area, place.governorateName]) {
      const clean = String(part || "").trim();
      if (clean && !parts.includes(clean)) parts.push(clean);
    }
    if (parts.length) return parts.join("، ");
    if (isValidCoordPair(place.lat, place.lng)) {
      const sub = String(place.subcategory || "").trim();
      const coords = `${Number(place.lat).toFixed(4)}, ${Number(place.lng).toFixed(4)}`;
      return sub ? `${sub} — مصر (${coords})` : `مصر (${coords})`;
    }
    return "";
  }

  function normalizeVerifiedPlace(place) {
    if (!place || typeof place !== "object") return null;
    const id = String(place.id || "").trim();
    const name = String(place.name || place.name_ar || place.name_en || "").trim().slice(0, 120);
    if (!id || id.toLowerCase().startsWith("custom:") || !name) return null;
    if (!isValidCoordPair(place.lat, place.lng)) return null;
    return {
      id,
      name,
      address: buildPlaceAddress(place).slice(0, 240),
      lat: Number(Number(place.lat).toFixed(6)),
      lng: Number(Number(place.lng).toFixed(6)),
      category: String(place.category || "").trim(),
      subcategory: String(place.subcategory || "").trim(),
      area: String(place.district || place.city || place.area || "").trim(),
      governorateName: String(place.governorateName || "").trim(),
      source: String(place.source || "catalog").trim(),
      verified: true,
    };
  }

  async function loadSearchIndex() {
    if (!searchIndexPromise) {
      searchIndexPromise = Promise.all([
        fetch("data/search-index.json")
          .then((res) => (res.ok ? res.json() : []))
          .then((data) => (Array.isArray(data) ? data : Array.isArray(data?.places) ? data.places : []))
          .catch(() => []),
        fetch("data/curated-places.json")
          .then((res) => (res.ok ? res.json() : []))
          .then((data) => (Array.isArray(data) ? data : Array.isArray(data?.places) ? data.places : []))
          .catch(() => []),
        supa?.fetchActiveCommunityPlaces ? supa.fetchActiveCommunityPlaces().catch(() => []) : Promise.resolve([]),
        supa?.fetchHiddenPlaceIds ? supa.fetchHiddenPlaceIds().catch(() => new Set()) : Promise.resolve(new Set()),
      ]).then(([indexPlaces, curatedPlaces, communityPlaces, hiddenIds]) => {
        const merged = [];
        const seen = new Set();
        for (const pl of [...(communityPlaces || []), ...(curatedPlaces || []), ...(indexPlaces || [])]) {
          const id = String(pl?.id || "").trim();
          if (!id || hiddenIds?.has?.(id) || seen.has(id)) continue;
          seen.add(id);
          merged.push(pl);
        }
        return merged;
      });
    }
    return searchIndexPromise;
  }

  async function searchRealPlacesForComposer(query = "", limit = 10) {
    const cleanQ = String(query || "").trim();
    try {
      const res = await fetch(`/api/places/search?q=${encodeURIComponent(cleanQ)}&limit=${encodeURIComponent(String(limit))}`);
      if (res.ok) {
        const payload = await res.json();
        if (payload?.ok && Array.isArray(payload.places)) {
          return payload.places.map(normalizeVerifiedPlace).filter(Boolean);
        }
      }
    } catch {
      // Fallback to client-side catalog search below
    }

    const index = await loadSearchIndex();
    const rawMatches = cleanQ
      ? searchPlaces(index, cleanQ, limit)
      : index.filter((pl) => pl?.address || pl?.isCommunity || pl?.source === "curated").slice(0, limit);
    return rawMatches.map(normalizeVerifiedPlace).filter(Boolean);
  }

  async function hydrateVerifiedPlace(rawPlace) {
    const direct = normalizeVerifiedPlace(rawPlace);
    if (direct) return direct;
    const rawId = String(rawPlace?.id || "").trim();
    if (!rawId || rawId.toLowerCase().startsWith("custom:")) return null;

    const index = await loadSearchIndex();
    const matched = index.find((item) => String(item?.id || "").trim() === rawId);
    if (matched) return normalizeVerifiedPlace(matched);

    if (supa?.fetchCommunityPlaceById) {
      const comm = await supa.fetchCommunityPlaceById(rawId).catch(() => null);
      if (comm) return normalizeVerifiedPlace(comm);
    }
    return null;
  }

  function getExpectedRewardXp() {
    if (editingPostId) return 0;
    if (activeChallenge?.challengeId) return 100;
    return selectedPlace?.verified ? 50 : 0;
  }

  function updateExpectedRewardUi() {
    const xp = getExpectedRewardXp();
    if (els.postExpectedReward) {
      els.postExpectedReward.hidden = Boolean(editingPostId);
      els.postExpectedReward.classList.toggle("is-rewarded", xp > 0);
      if (activeChallenge?.challengeId) {
        els.postExpectedReward.textContent = "المكافأة المتوقعة: +100 نقطة XP (تحدي المكان الغامض)";
      } else if (xp === 50) {
        els.postExpectedReward.textContent = "المكافأة المتوقعة: +50 نقطة XP";
      } else {
        els.postExpectedReward.textContent = "المكافأة المتوقعة: 0 نقطة XP";
      }
    }

    if (els.postSubmit && !isPublishingPost) {
      if (editingPostId) {
        els.postSubmit.textContent = "حفظ التعديلات";
      } else if (activeChallenge?.challengeId) {
        els.postSubmit.textContent = "نشر وإتمام التحدي (+100 XP)";
      } else if (xp === 50) {
        els.postSubmit.textContent = "نشر الخروجة (+50 XP)";
      } else {
        els.postSubmit.textContent = "نشر الخروجة (0 XP)";
      }
    }
  }

  function renderPlaceSearchResults(results, query = "") {
    if (!els.postPlaceResults) return;
    const cleanQuery = String(query || "").trim();
    if (!cleanQuery) {
      currentPlaceResults = [];
      els.postPlaceResults.innerHTML = "";
      els.postPlaceResults.hidden = true;
      return;
    }

    currentPlaceResults = Array.isArray(results) ? results : [];
    if (!currentPlaceResults.length) {
      els.postPlaceResults.innerHTML = `<li class="prof-place-result-empty">لم يتم العثور على مكان مطابق في قاعدة الأماكن. يمكنك نشر المنشور بدون مكان (0 XP).</li>`;
      els.postPlaceResults.hidden = false;
      return;
    }

    els.postPlaceResults.innerHTML = currentPlaceResults
      .map((pl, idx) => {
        const subMeta = [pl.address || pl.governorateName, CATEGORY_LABELS[pl.category] || ""].filter(Boolean).join(" · ");
        return `
          <li>
            <button type="button" data-pick-place-idx="${idx}">
              <strong>${escapeHtml(pl.name)}</strong>
              <span style="font-size:0.78rem;color:#5b678c;">${escapeHtml(subMeta)}</span>
            </button>
          </li>
        `;
      })
      .join("");
    els.postPlaceResults.hidden = false;
  }

  async function openPlaceSearchResults(query = "") {
    if (!els.postPlaceResults) return;
    const cleanQuery = String(query || "").trim();
    if (!cleanQuery) {
      renderPlaceSearchResults([], "");
      return;
    }
    const results = await searchRealPlacesForComposer(cleanQuery, 10);
    renderPlaceSearchResults(results, cleanQuery);
  }

  function renderSelectedPlaces() {
    if (!els.postSelectedPlaces) return;
    if (!selectedPlace) {
      els.postSelectedPlaces.innerHTML = "";
      updateExpectedRewardUi();
      return;
    }

    const addressText = selectedPlace.address || [selectedPlace.area, selectedPlace.governorateName].filter(Boolean).join("، ");
    const hasCoords = isValidCoordPair(selectedPlace.lat, selectedPlace.lng);
    const coordsText = hasCoords ? `${selectedPlace.lat}, ${selectedPlace.lng}` : "";
    const isVerified = Boolean(selectedPlace.verified && hasCoords && selectedPlace.id && !String(selectedPlace.id).startsWith("custom:"));

    els.postSelectedPlaces.innerHTML = `
      <div class="prof-selected-place-card" data-selected-place-id="${escapeHtml(selectedPlace.id || "")}">
        <div class="prof-selected-place-card__top">
          <span class="prof-selected-place-card__title">${PIN_SVG}<span>${escapeHtml(selectedPlace.name)}</span></span>
          ${
            isVerified
              ? `<span class="prof-selected-place-card__badge">${activeChallenge ? "مكان التحدي (+100 XP)" : "مكان حقيقي (+50 XP)"}</span>`
              : `<span class="prof-selected-place-card__badge" style="background:#eef2fa;color:#4a567a;">غير موثق (0 XP)</span>`
          }
        </div>
        ${addressText ? `<p class="prof-selected-place-card__address">${escapeHtml(addressText)}</p>` : ""}
        <div class="prof-selected-place-card__meta">
          ${coordsText ? `<span dir="ltr">الإحداثيات: ${escapeHtml(coordsText)}</span>` : ""}
          ${selectedPlace.id ? `<span dir="ltr">المعرّف: ${escapeHtml(selectedPlace.id)}</span>` : ""}
        </div>
        ${
          editingPostId || activeChallenge
            ? ""
            : `<div class="prof-selected-place-card__actions">
                <button type="button" class="comm-btn comm-btn--ghost" id="prof-change-place-btn">تغيير المكان</button>
                <button type="button" class="comm-btn comm-btn--danger" id="prof-remove-place-btn">إزالة</button>
              </div>`
        }
      </div>
    `;
    updateExpectedRewardUi();
  }

  function setSelectedPlace(place) {
    const normalized = normalizeVerifiedPlace(place);
    if (!normalized) {
      selectedPlace = null;
      renderSelectedPlaces();
      return false;
    }
    selectedPlace = normalized;
    renderSelectedPlaces();
    return true;
  }

  function clearSelectedPlace() {
    selectedPlace = null;
    if (els.postPlaceSearch) els.postPlaceSearch.value = "";
    renderSelectedPlaces();
    renderPlaceSearchResults([], "");
  }

  function renderMediaPreviews() {
    if (!els.postPhotoPreviews) return;
    els.postPhotoPreviews.innerHTML = selectedFiles
      .map((file, idx) => {
        const url = URL.createObjectURL(file);
        const mediaEl = isVideoFile(file)
          ? `<video src="${url}" muted playsinline preload="metadata"></video>`
          : `<img src="${url}" alt="معاينة ${idx + 1}" />`;
        return `
          <div class="comm-photo-thumb">
            ${mediaEl}
            <button type="button" data-remove-photo="${idx}" aria-label="حذف الملف">×</button>
          </div>
        `;
      })
      .join("");
  }

  function derivePostTitle(content) {
    if (selectedPlace?.name) {
      const placeTitle = Array.from(String(selectedPlace.name).trim()).slice(0, 110).join("").trim();
      if (placeTitle.length >= 2) return placeTitle;
    }
    const lines = String(content || "")
      .split(/\r?\n/)
      .map((line) => line.replace(/^[-•\s]+/, "").replace(/^المكان:\s*/, "").trim());
    for (const line of lines) {
      const candidate = Array.from(line).slice(0, 80).join("").trim();
      if (candidate.length >= 2) {
        return candidate;
      }
    }
    return "خروجة جديدة في Spotly";
  }

  function resetPostComposer() {
    editingPostId = null;
    editingOriginalTitle = "";
    activeChallenge = null;
    selectedPlace = null;
    selectedFiles = [];
    currentPlaceResults = [];
    isPublishingPost = false;
    activePublishRequestId = null;
    els.postForm?.reset();
    if (els.postComposerTitle) els.postComposerTitle.textContent = "شارك خروجتك";
    if (els.postPlaceSection) els.postPlaceSection.hidden = false;
    if (els.postPlaceSearch) {
      els.postPlaceSearch.disabled = false;
      els.postPlaceSearch.value = "";
    }
    if (els.postPhotosField) els.postPhotosField.hidden = false;
    if (els.postSaveMemoryBtn) els.postSaveMemoryBtn.hidden = false;
    if (els.postChallengeBanner) els.postChallengeBanner.hidden = true;
    if (els.postPlaceResults) els.postPlaceResults.hidden = true;
    renderSelectedPlaces();
    renderMediaPreviews();
    setPostFeedback("");
  }

  function openPostSheet() {
    if (!els.postComposer) return;
    if (els.postBackdrop) els.postBackdrop.hidden = false;
    els.postComposer.hidden = false;
    if (els.postSheetBody) els.postSheetBody.scrollTop = 0;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => {
      els.postComposer.classList.add("is-open");
    });
  }

  function closePostSheet() {
    if (!els.postComposer) return;
    els.postComposer.classList.remove("is-open");
    if (els.postBackdrop) els.postBackdrop.hidden = true;
    if (!els.followSheet || els.followSheet.hidden) {
      document.body.style.overflow = "";
    }
    setTimeout(() => {
      if (!els.postComposer.classList.contains("is-open")) {
        els.postComposer.hidden = true;
      }
    }, 260);
  }

  async function openComposerForCreate(prefillPlace = null, options = {}) {
    switchView("posts");
    resetPostComposer();

    if (options.challenge?.challengeId) {
      activeChallenge = { ...options.challenge };
      if (els.postChallengeBanner) els.postChallengeBanner.hidden = false;
      if (els.postChallengeTitle) {
        els.postChallengeTitle.textContent = activeChallenge.placeName
          ? `تحدي المكان الغامض: ${activeChallenge.placeName} (+100 نقطة XP)`
          : "تحدي المكان الغامض (+100 نقطة XP)";
      }
      if (els.postComposerTitle) els.postComposerTitle.textContent = "نشر صور تحدي المكان الغامض";
    }

    if (els.postPlaceSection) els.postPlaceSection.hidden = false;
    openPostSheet();

    const candidatePlace = Array.isArray(options.placesList) ? options.placesList[0] : prefillPlace;
    if (candidatePlace && (candidatePlace.id || candidatePlace.name)) {
      const verified = await hydrateVerifiedPlace(candidatePlace);
      if (verified) {
        setSelectedPlace(verified);
      }
    }

    if (options.prefillText) {
      els.postContent.value = options.prefillText;
    }

    updateExpectedRewardUi();
  }

  function openComposerForEdit(post) {
    switchView("posts");
    resetPostComposer();
    editingPostId = post.id;
    editingOriginalTitle = post.title || "";
    els.postComposerTitle.textContent = "تعديل المنشور";
    els.postContent.value = post.content || "";
    const existing = Array.isArray(post.places) && post.places[0] ? post.places[0] : null;
    selectedPlace = existing ? { ...existing } : null;
    if (els.postPlaceSection) els.postPlaceSection.hidden = !selectedPlace;
    els.postPhotosField.hidden = true;
    if (els.postSaveMemoryBtn) els.postSaveMemoryBtn.hidden = true;
    renderSelectedPlaces();
    updateExpectedRewardUi();
    openPostSheet();
  }

  function validateSelectedFiles(files) {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const ext = ALLOWED_MEDIA[file.type];
      if (!ext || file.size > MAX_MEDIA_BYTES) {
        throw new Error("الملفات المسموح بها: صور (JPG / PNG / WebP) أو فيديو (MP4 / WebM / MOV) بحد أقصى 25 ميجابايت.");
      }
    }
  }

  async function uploadPostMediaFiles(userId, draftFolderId, files) {
    validateSelectedFiles(files);
    const client = supa.getClient();
    const publicRecords = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const ext = ALLOWED_MEDIA[file.type];
      const uniqueSuffix = `${Date.now()}-${i + 1}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const pubPath = `${userId}/${draftFolderId}/${uniqueSuffix}`;
      const { error: uploadErr } = await client.storage.from("community-images").upload(pubPath, file, {
        contentType: file.type,
        cacheControl: "3600",
        upsert: false,
      });
      if (uploadErr) {
        if (publicRecords.length) {
          await cleanupUploadedPostMedia(publicRecords.map((r) => r.storage_path));
        }
        throw new Error(`تعذر رفع الملف ${i + 1}: ${uploadErr.message}`);
      }
      const { data: pub } = client.storage.from("community-images").getPublicUrl(pubPath);
      if (pub?.publicUrl) {
        publicRecords.push({
          image_url: pub.publicUrl,
          storage_path: pubPath,
          sort_order: i,
        });
      }
    }

    return publicRecords;
  }

  async function cleanupUploadedPostMedia(storagePaths) {
    const cleanPaths = (storagePaths || []).filter(Boolean);
    if (!cleanPaths.length) return;
    try {
      const client = supa?.getClient ? supa.getClient() : null;
      if (client) {
        await client.storage.from("community-images").remove(cleanPaths);
      }
    } catch {
      // Ignore cleanup failure
    }
  }

  async function uploadPrivateMemoryMedia(userId, files) {
    validateSelectedFiles(files);
    const client = supa.getClient();
    const privatePaths = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const ext = ALLOWED_MEDIA[file.type];
      const uniqueSuffix = `${Date.now()}-${i + 1}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const memPath = `${userId}/${uniqueSuffix}`;
      const { error: memErr } = await client.storage.from("memories-images").upload(memPath, file, {
        contentType: file.type,
        cacheControl: "3600",
        upsert: false,
      });
      if (memErr) {
        throw new Error(`تعذر حفظ الملف الخاص ${i + 1}: ${memErr.message}`);
      }
      privatePaths.push(memPath);
    }

    return privatePaths;
  }

  /* ---------- Delete Post Modal ---------- */
  function ensureDeleteConfirmModal() {
    if (deleteConfirmModal) return deleteConfirmModal;
    deleteConfirmModal = document.createElement("dialog");
    deleteConfirmModal.className = "spotly-auth-dialog";
    deleteConfirmModal.innerHTML = `
      <div class="spotly-auth-dialog__head">
        <div>
          <h2 class="spotly-auth-dialog__title">حذف المنشور</h2>
          <p class="spotly-auth-dialog__msg">هل أنت متأكد من حذف هذا المنشور؟ سيتم حذف صوره وتعليقاته أيضًا ولا يمكن التراجع.</p>
        </div>
        <button type="button" class="spotly-auth-dialog__close" data-del-cancel aria-label="إغلاق">×</button>
      </div>
      <div class="spotly-confirm-actions">
        <button type="button" class="spotly-confirm-danger" id="prof-del-confirm">نعم، احذف المنشور</button>
        <button type="button" class="spotly-confirm-cancel" data-del-cancel>إلغاء</button>
      </div>
    `;
    document.body.appendChild(deleteConfirmModal);
    deleteConfirmModal.querySelectorAll("[data-del-cancel]").forEach((btn) => {
      btn.addEventListener("click", () => deleteConfirmModal.close());
    });
    deleteConfirmModal.addEventListener("click", (e) => {
      if (e.target === deleteConfirmModal) deleteConfirmModal.close();
    });
    return deleteConfirmModal;
  }

  function confirmDeletePost(postId) {
    const dialog = ensureDeleteConfirmModal();
    const confirmBtn = dialog.querySelector("#prof-del-confirm");
    const cloned = confirmBtn.cloneNode(true);
    confirmBtn.replaceWith(cloned);
    cloned.addEventListener("click", async () => {
      cloned.disabled = true;
      try {
        const client = supa.getClient();
        const { error } = await client.from("posts").delete().eq("id", postId);
        if (error) throw error;
        dialog.close();
        const uid = auth?.getState()?.user?.id;
        if (uid) await loadUserPosts(uid);
      } finally {
        cloned.disabled = false;
      }
    });
    dialog.showModal();
  }

  /* ---------- Load & Render User Posts (Compact Squares + Expandable Detail) ---------- */
  function renderUserPosts(userId = currentPostsUserId, { readOnly = isViewingOther, profileName = "" } = {}) {
    if (!els.postsList) return;
    if (!cachedPosts.length) {
      els.postsHead.hidden = !readOnly;
      if (readOnly) {
        if (els.postsHeading) els.postsHeading.textContent = `منشورات ${profileName || "المستخدم"}`;
        if (els.newPostBtn) els.newPostBtn.hidden = true;
        els.postsList.innerHTML = `
          <div class="prof-first-empty">
            <p style="margin:0;color:#5b678c;font-weight:700;">لا توجد منشورات عامة لهذا الحساب بعد.</p>
          </div>
        `;
      } else {
        els.postsList.innerHTML = `
          <div class="prof-first-empty">
            <button type="button" class="prof-first-btn" id="prof-first-post-btn">
              أضف منشورك الأول بخروجة عشان تكسب نقط
            </button>
          </div>
        `;
        byId("prof-first-post-btn")?.addEventListener("click", () => openComposerForCreate());
      }
      return;
    }

    els.postsHead.hidden = false;
    if (els.postsHeading) {
      els.postsHeading.textContent = readOnly ? `منشورات ${profileName || "المستخدم"}` : "منشوراتي";
    }
    if (els.newPostBtn) {
      els.newPostBtn.hidden = readOnly;
    }

    els.postsList.innerHTML = cachedPosts
      .map((p) => {
        const mediaItems = (p.post_images || [])
          .slice()
          .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
          .map((img) => sanitizeUrl(img.image_url))
          .filter(Boolean);

        const places = Array.isArray(p.places) ? p.places : [];
        const isExpanded = expandedPostIds.has(p.id);

        if (!isExpanded) {
          const firstMedia = mediaItems[0] || "";
          const hasMedia = Boolean(firstMedia);
          const isVideo = hasMedia && isVideoUrl(firstMedia);
          const mediaHtml = hasMedia
            ? isVideo
              ? `<video class="prof-post-tile__media" src="${escapeHtml(firstMedia)}" muted playsinline preload="metadata"></video>`
              : `<img class="prof-post-tile__media" src="${escapeHtml(firstMedia)}" alt="${escapeHtml(p.title)}" loading="lazy" />`
            : "";

          const topBadges = [
            isVideo ? `<span class="prof-post-tile__badge" aria-hidden="true">${VIDEO_SVG}</span>` : "",
            mediaItems.length > 1 ? `<span class="prof-post-tile__badge" dir="ltr">+${mediaItems.length - 1}</span>` : "",
          ]
            .filter(Boolean)
            .join("");

          const shortTitle = String(p.title || p.content || "خروجة في Spotly").trim();
          const placeHint = !hasMedia && places[0]?.name ? `<span class="prof-post-tile__place">${PIN_SVG}<span>${escapeHtml(places[0].name)}</span></span>` : "";

          return `
            <button
              type="button"
              class="prof-post-tile ${hasMedia ? "prof-post-tile--media" : "prof-post-tile--text"}"
              data-expand-post="${escapeHtml(p.id)}"
              aria-label="تكبير وعرض تفاصيل المنشور: ${escapeHtml(shortTitle)}">
              ${mediaHtml}
              ${topBadges ? `<span class="prof-post-tile__badges">${topBadges}</span>` : ""}
              ${placeHint}
              <span class="prof-post-tile__expand" aria-hidden="true">${EXPAND_DASHED_SVG}</span>
              <span class="prof-post-tile__caption">${escapeHtml(shortTitle)}</span>
            </button>
          `;
        }

        const placesHtml = places.length
          ? `<div class="comm-post-places">
              ${places
                .map((pl) => {
                  const hasValidId = Boolean(pl?.id && !String(pl.id).startsWith("custom:"));
                  const address = String(pl?.address || [pl?.area, pl?.governorateName].filter(Boolean).join("، ") || "").trim();
                  const lat = Number(pl?.lat);
                  const lng = Number(pl?.lng);
                  const hasCoords = isValidCoordPair(pl?.lat, pl?.lng);
                  const mapsHref = hasCoords
                    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`
                    : "";
                  const placeHref = hasValidId ? `pages/place.html?id=${encodeURIComponent(pl.id)}` : "";
                  return `
                    <div class="comm-post-place-card">
                      <div class="comm-post-place-card__head">
                        <span class="comm-post-place-card__name">${PIN_SVG}<span>${escapeHtml(pl?.name || "")}</span></span>
                      </div>
                      ${address ? `<p class="comm-post-place-card__address">${escapeHtml(address)}</p>` : ""}
                      ${
                        mapsHref || placeHref
                          ? `<div class="comm-post-place-card__links">
                              ${
                                mapsHref
                                  ? `<a class="comm-post-place-card__link" href="${escapeHtml(mapsHref)}" target="_blank" rel="noopener noreferrer">${PIN_SVG}<span>عرض الموقع على الخريطة</span></a>`
                                  : ""
                              }
                              ${
                                placeHref
                                  ? `<a class="comm-post-place-card__link" href="${escapeHtml(placeHref)}"><span>صفحة المكان في Spotly</span></a>`
                                  : ""
                              }
                            </div>`
                          : ""
                      }
                    </div>
                  `;
                })
                .join("")}
            </div>`
          : "";

        const galleryHtml = mediaItems.length
          ? window.SpotlyMediaCarousel?.buildGalleryHtml
            ? window.SpotlyMediaCarousel.buildGalleryHtml(mediaItems, {
                altText: p.title,
                zoomable: true,
              })
            : `<div class="comm-gallery">
                ${mediaItems
                  .map((url) =>
                    isVideoUrl(url)
                      ? `<video src="${escapeHtml(url)}" controls playsinline preload="metadata"></video>`
                      : `<img src="${escapeHtml(url)}" alt="${escapeHtml(p.title)}" loading="lazy" data-zoom-src="${escapeHtml(url)}" />`,
                  )
                  .join("")}
              </div>`
          : "";

        const publishedComments = Array.isArray(p.post_comments)
          ? p.post_comments.filter((c) => c.status === "published").length
          : 0;
        const likesList = Array.isArray(p.post_likes) ? p.post_likes : [];
        const likesCount = likesList.length;
        const viewerUid = auth?.getState()?.user?.id || null;
        const likedByMe = Boolean(viewerUid && likesList.some((l) => l.user_id === viewerUid));

        return `
          <article class="prof-flow-post is-expanded" data-post-id="${escapeHtml(p.id)}">
            <div class="prof-flow-post__top">
              <div class="prof-flow-post__meta">
                <span>${escapeHtml(formatDateAr(p.created_at))}</span>
                ${
                  p.is_hidden_spot
                    ? `<span class="comment-status-badge" style="background:#fff6d6;color:#74500a;">${KEY_SVG}<span>تحدي المكان الغامض (+100 XP)</span></span>`
                    : ""
                }
              </div>
              <button
                type="button"
                class="prof-flow-post__collapse"
                data-collapse-post="${escapeHtml(p.id)}"
                aria-label="إعادة المنشور لحجمه الطبيعي"
                title="إعادة المنشور لحجمه الطبيعي">
                ${MINUS_SVG}
              </button>
            </div>
            <h3 class="prof-flow-post__title">
              <a href="post.html?id=${encodeURIComponent(p.id)}">${escapeHtml(p.title)}</a>
            </h3>
            <p class="prof-flow-post__body">${escapeHtml(p.content)}</p>
            ${placesHtml}
            ${galleryHtml}
            <div class="comm-card__actions" style="padding-top:6px;">
              <span class="prof-like-stat ${likedByMe ? "is-liked" : ""}" title="عدد الإعجابات" aria-label="عدد الإعجابات: ${likesCount}">${HEART_SVG}<span>${likesCount}</span></span>
              <a class="comm-btn comm-btn--cyan" href="post.html?id=${encodeURIComponent(p.id)}">${MSG_SVG}<span>التعليقات (${publishedComments})</span></a>
              ${
                readOnly
                  ? ""
                  : `<button type="button" class="comm-btn comm-btn--ghost" data-edit-post="${escapeHtml(p.id)}">تعديل</button>
                     <button type="button" class="comm-btn comm-btn--danger" data-delete-post="${escapeHtml(p.id)}">حذف</button>`
              }
            </div>
          </article>
        `;
      })
      .join("");
    window.SpotlyMediaCarousel?.initAll?.(els.postsList);
  }

  async function loadUserPosts(userId, options = {}) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client || !els.postsList) return;
    currentPostsUserId = userId;
    const readOnly = Boolean(options.readOnly);

    const buildQuery = (selectCols) => {
      let q = client
        .from("posts")
        .select(selectCols)
        .eq("user_id", userId)
        .eq("is_deleted", false);
      if (readOnly) q = q.eq("is_public", true);
      return q.order("created_at", { ascending: false });
    };

    let { data, error } = await buildQuery(
      "id, title, content, places, is_hidden_spot, created_at, post_images(image_url, sort_order), post_comments(id, status), post_likes(user_id)",
    );

    if (error && (error.code === "PGRST200" || /post_likes/i.test(error.message || ""))) {
      const fallback = await buildQuery(
        "id, title, content, places, is_hidden_spot, created_at, post_images(image_url, sort_order), post_comments(id, status)",
      );
      data = fallback.data;
      error = fallback.error;
    }

    if (error) {
      els.postsHead.hidden = true;
      els.postsList.innerHTML = `<div class="state-box state-box--error"><p>${escapeHtml(error.message)}</p></div>`;
      return;
    }

    cachedPosts = Array.isArray(data) ? data : [];
    const validIds = new Set(cachedPosts.map((p) => p.id));
    expandedPostIds.forEach((id) => {
      if (!validIds.has(id)) expandedPostIds.delete(id);
    });
    renderUserPosts(userId, options);
  }

  async function fetchPublicProfileByParams(params) {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) return null;
    const targetId = params.get("user");
    const targetUsername = params.get("u");
    if (targetId) {
      const { data } = await client
        .from("profiles")
        .select("user_id, display_name, username, avatar_url, bio, created_at")
        .eq("user_id", targetId)
        .maybeSingle();
      return data || null;
    }
    if (targetUsername) {
      const { data } = await client
        .from("profiles")
        .select("user_id, display_name, username, avatar_url, bio, created_at")
        .ilike("username", targetUsername.trim())
        .maybeSingle();
      return data || null;
    }
    return null;
  }

  async function syncProfileState(st) {
    els.loading.hidden = true;
    if (els.notFound) els.notFound.hidden = true;

    const params = new URLSearchParams(window.location.search);
    const hasTargetParam = Boolean(params.get("user") || params.get("u"));

    if (hasTargetParam) {
      const targetProfile = await fetchPublicProfileByParams(params);
      if (!targetProfile) {
        els.shell.hidden = true;
        els.guestGate.hidden = true;
        if (els.notFound) els.notFound.hidden = false;
        els.sidebarToggle.hidden = !st.isAuthenticated;
        closeSidebar();
        return;
      }

      isViewingOther = !st.user || st.user.id !== targetProfile.user_id;
      viewedProfileUserId = targetProfile.user_id;

      els.guestGate.hidden = true;
      els.shell.hidden = false;
      els.sidebarToggle.hidden = !(st.isAuthenticated && st.user);

      if (isViewingOther) {
        switchView("posts", false);
        closePostSheet();
        closeNotificationsPanel();
        if (els.notifBellWrap) els.notifBellWrap.hidden = true;
        cleanupNotificationsRealtime();
      } else if (els.notifBellWrap) {
        els.notifBellWrap.hidden = false;
        subscribeNotificationsRealtime(targetProfile.user_id);
      }

      renderProfileHeader(st, targetProfile);
      await Promise.all([
        loadFollowStats(targetProfile.user_id, st.user?.id || null),
        loadProfileHeaderBadges(targetProfile.user_id),
        loadUserPosts(targetProfile.user_id, {
          readOnly: isViewingOther,
          profileName: targetProfile.display_name || "",
        }),
        !isViewingOther ? window.SpotlyPassport?.load?.(targetProfile.user_id) : Promise.resolve(),
        !isViewingOther ? loadMyNotifications(targetProfile.user_id) : Promise.resolve(),
      ]);
      if (!isViewingOther) {
        document.dispatchEvent(new CustomEvent("spotly:profile-ready", { detail: { posts: cachedPosts } }));
      }
      return;
    }

    isViewingOther = false;
    if (!st.isAuthenticated || !st.user) {
      viewedProfileUserId = null;
      els.shell.hidden = true;
      els.sidebarToggle.hidden = true;
      els.guestGate.hidden = false;
      if (els.notifBellWrap) els.notifBellWrap.hidden = true;
      notificationsList = [];
      closeNotificationsPanel();
      cleanupNotificationsRealtime();
      closeSidebar();
      return;
    }

    viewedProfileUserId = st.user.id;
    els.guestGate.hidden = true;
    els.shell.hidden = false;
    els.sidebarToggle.hidden = false;
    if (els.notifBellWrap) els.notifBellWrap.hidden = false;
    subscribeNotificationsRealtime(st.user.id);
    renderProfileHeader(st, null);

    await Promise.all([
      loadFollowStats(st.user.id, st.user.id),
      loadProfileHeaderBadges(st.user.id),
      loadUserPosts(st.user.id, { readOnly: false }),
      window.SpotlyPassport?.load?.(st.user.id),
      loadMyNotifications(st.user.id),
    ]);
    document.dispatchEvent(new CustomEvent("spotly:profile-ready", { detail: { posts: cachedPosts } }));

    if (!handledInitialAction) {
      handledInitialAction = true;
      const action = params.get("action");
      const editPostId = params.get("editPost");
      if (action === "new-post") {
        const challengeId = params.get("challengeId");
        const batchId = params.get("batchId");
        const rawLat = params.get("placeLat");
        const rawLng = params.get("placeLng");
        openComposerForCreate(
          {
            id: params.get("placeId") || null,
            name: params.get("placeName") || "",
            category: params.get("placeCategory") || "",
            area: params.get("placeArea") || params.get("placeAddress") || "",
            fullAddress: params.get("placeAddress") || "",
            hours: params.get("placeHours") || "",
            governorateName: params.get("govName") || "",
            lat: rawLat !== null && rawLat !== "" ? Number(rawLat) : null,
            lng: rawLng !== null && rawLng !== "" ? Number(rawLng) : null,
          },
          challengeId
            ? {
                challenge: {
                  challengeId,
                  batchId: batchId || null,
                  placeName: params.get("placeName") || "",
                },
              }
            : {},
        );
      } else if (editPostId) {
        const post = cachedPosts.find((p) => p.id === editPostId);
        if (post) openComposerForEdit(post);
      }
    }
  }

  /* ---------- Event Bindings ---------- */
  els.sidebarToggle?.addEventListener("click", () => {
    if (els.sidebar.classList.contains("is-open")) {
      closeSidebar();
    } else {
      openSidebar();
    }
  });
  window.addEventListener("popstate", () => switchView(viewFromUrl(), false));
  els.sidebarClose?.addEventListener("click", closeSidebar);
  els.sidebarBackdrop?.addEventListener("click", closeSidebar);

  document.querySelectorAll("[data-profile-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const view = btn.getAttribute("data-profile-view");
      if (isViewingOther && view === "posts") {
        window.location.href = "profile.html";
        return;
      }
      if (isViewingOther) {
        const url = new URL(window.location.href);
        url.searchParams.delete("user");
        url.searchParams.delete("u");
        window.history.replaceState(null, "", url);
        syncProfileState(auth.getState()).then(() => switchView(view));
        return;
      }
      switchView(view);
    });
  });

  els.followersBtn?.addEventListener("click", () => openFollowSheet("followers"));
  els.followingBtn?.addEventListener("click", () => openFollowSheet("following"));
  els.followSheetClose?.addEventListener("click", closeFollowSheet);
  els.followSheetBackdrop?.addEventListener("click", closeFollowSheet);

  els.notifBellBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (notifPanelOpen) closeNotificationsPanel();
    else openNotificationsPanel();
  });

  els.notifMarkAllBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    markAllNotificationsRead();
  });

  els.notifList?.addEventListener("click", async (e) => {
    const itemBtn = e.target.closest("[data-notif-id]");
    if (!itemBtn) return;
    const notifId = itemBtn.getAttribute("data-notif-id");
    const item = notificationsList.find((n) => String(n.id) === String(notifId));
    if (!item) return;

    if (!item.is_read) {
      await markNotificationRead(item.id);
    }

    const safeHref = sanitizeNotificationLink(item.link_url) || getNotificationFallbackLink(item);
    closeNotificationsPanel();
    if (safeHref) {
      window.location.href = safeHref;
    }
  });

  document.addEventListener("click", (e) => {
    if (!notifPanelOpen || !els.notifBellWrap) return;
    if (!els.notifBellWrap.contains(e.target)) {
      closeNotificationsPanel();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (notifPanelOpen) closeNotificationsPanel();
    if (els.followSheet && !els.followSheet.hidden) closeFollowSheet();
    if (els.postComposer && !els.postComposer.hidden && !isPublishingPost) {
      resetPostComposer();
      closePostSheet();
    }
  });

  els.followBtn?.addEventListener("click", async () => {
    await auth.requireAuth(
      async (_session, user) => {
        if (!user?.id || !viewedProfileUserId || user.id === viewedProfileUserId || els.followBtn.disabled) return;
        const client = supa?.getClient ? supa.getClient() : null;
        if (!client) return;
        els.followBtn.disabled = true;
        try {
          if (isFollowingTarget) {
            const { error } = await client
              .from("user_follows")
              .delete()
              .eq("follower_id", user.id)
              .eq("following_id", viewedProfileUserId);
            if (error) throw error;
            isFollowingTarget = false;
            followersCountVal = Math.max(0, followersCountVal - 1);
          } else {
            const { error } = await client
              .from("user_follows")
              .insert({ follower_id: user.id, following_id: viewedProfileUserId });
            if (error && error.code !== "23505") throw error;
            if (!isFollowingTarget) followersCountVal += 1;
            isFollowingTarget = true;
            supa?.dispatchInteractionPush?.();
          }
          renderFollowCountsAndButton();
        } catch (err) {
          console.error("[Profile] Follow toggle failed:", err);
        } finally {
          els.followBtn.disabled = false;
        }
      },
      {
        title: "الاهتمام بالحساب",
        message: "سجّل دخولك أو أنشئ حسابًا لإبداء اهتمامك بحسابات مستكشفي Spotly.",
      },
    );
  });

  els.inputBio?.addEventListener("input", updateBioCounter);

  els.openLoginBtn?.addEventListener("click", () => {
    auth.openAuthModal({
      title: "تسجيل الدخول إلى Spotly",
      message: "سجّل دخولك أو أنشئ حسابًا للوصول إلى ملفك الشخصي وذكرياتك وأوسمتك.",
    });
  });

  els.logoutBtn?.addEventListener("click", () => {
    closeSidebar();
    auth.requestSignOut();
  });

  els.editCancel?.addEventListener("click", () => {
    setEditFeedback("");
    switchView("posts");
  });

  function setDeleteError(msg = "") {
    if (!els.deleteError) return;
    if (!msg) {
      els.deleteError.hidden = true;
      els.deleteError.textContent = "";
      return;
    }
    els.deleteError.hidden = false;
    els.deleteError.textContent = msg;
  }

  els.deleteAccountBtn?.addEventListener("click", () => {
    setDeleteError("");
    if (els.deleteConfirmBtn) {
      els.deleteConfirmBtn.disabled = false;
      els.deleteConfirmBtn.textContent = "نعم، احذف حسابي نهائيًا";
    }
    if (els.deleteModal && typeof els.deleteModal.showModal === "function" && !els.deleteModal.open) {
      els.deleteModal.showModal();
    }
  });

  els.deleteModal?.querySelectorAll("[data-delete-cancel]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (els.deleteConfirmBtn?.disabled) return;
      els.deleteModal.close();
    });
  });

  els.deleteModal?.addEventListener("click", (e) => {
    if (e.target === els.deleteModal && !els.deleteConfirmBtn?.disabled) {
      els.deleteModal.close();
    }
  });

  els.deleteConfirmBtn?.addEventListener("click", async () => {
    setDeleteError("");
    els.deleteConfirmBtn.disabled = true;
    els.deleteConfirmBtn.textContent = "جاري حذف الحساب نهائيًا…";
    try {
      await auth.deleteAccount();
      els.deleteModal?.close();
    } catch (err) {
      setDeleteError(err?.message || "تعذر حذف الحساب حاليًا. حاول مرة أخرى.");
      els.deleteConfirmBtn.disabled = false;
      els.deleteConfirmBtn.textContent = "نعم، احذف حسابي نهائيًا";
    }
  });

  els.editForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    setEditFeedback("");
    els.editSave.disabled = true;
    try {
      const payload = {
        displayName: els.inputName.value,
      };
      if (!els.inputBio.disabled) {
        payload.bio = els.inputBio.value;
      }
      if (!els.inputUsername.disabled) {
        payload.username = els.inputUsername.value;
      }
      await auth.updateProfile(payload);
      setEditFeedback("تم حفظ تعديلات ملفك الشخصي بنجاح.", "success");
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
      return;
    }
    const { data: pub } = client.storage.from("avatars").getPublicUrl(path);
    if (pub?.publicUrl) {
      await auth.updateProfile({ avatarUrl: pub.publicUrl });
      setEditFeedback("تم تحديث صورتك الشخصية بنجاح.", "success");
    }
  });

  /* Post Composer Events */
  els.newPostBtn?.addEventListener("click", () => openComposerForCreate());
  const dismissPostComposer = () => {
    if (isPublishingPost) return;
    resetPostComposer();
    closePostSheet();
  };
  els.postCancel?.addEventListener("click", dismissPostComposer);
  els.postBackdrop?.addEventListener("click", dismissPostComposer);

  els.mediaDropTrigger?.addEventListener("click", () => {
    els.postPhotos?.click();
  });

  let placeTimer = null;
  els.postPlaceSearch?.addEventListener("focus", () => {
    const query = els.postPlaceSearch.value.trim();
    if (!selectedPlace && query && els.postPlaceResults?.hidden) {
      openPlaceSearchResults(query);
    }
  });

  els.postPlaceSearch?.addEventListener("input", () => {
    clearTimeout(placeTimer);
    const query = els.postPlaceSearch.value.trim();
    if (!query) {
      renderPlaceSearchResults([], "");
      return;
    }
    placeTimer = setTimeout(async () => {
      await openPlaceSearchResults(query);
    }, 180);
  });

  els.postPlaceResults?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-pick-place-idx]");
    if (!btn) return;
    const idx = Number(btn.getAttribute("data-pick-place-idx"));
    const picked = currentPlaceResults[idx];
    if (!picked) return;
    if (setSelectedPlace(picked)) {
      if (els.postPlaceSearch) els.postPlaceSearch.value = "";
      if (els.postPlaceResults) els.postPlaceResults.hidden = true;
    }
  });

  els.postSelectedPlaces?.addEventListener("click", (e) => {
    if (e.target.closest("#prof-remove-place-btn")) {
      clearSelectedPlace();
      return;
    }
    if (e.target.closest("#prof-change-place-btn")) {
      clearSelectedPlace();
    }
  });

  els.postPhotos?.addEventListener("change", () => {
    const incoming = Array.from(els.postPhotos.files || []);
    selectedFiles = [...selectedFiles, ...incoming].slice(0, 6);
    renderMediaPreviews();
  });

  els.postPhotoPreviews?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-photo]");
    if (!btn) return;
    selectedFiles.splice(Number(btn.getAttribute("data-remove-photo")), 1);
    renderMediaPreviews();
  });

  /* Direct Save as Private Memory inside Fast Composer */
  els.postSaveMemoryBtn?.addEventListener("click", async () => {
    setPostFeedback("");
    const st = auth?.getState();
    const user = st?.user;
    const client = supa?.getClient ? supa.getClient() : null;
    if (!user || !client) return;

    const typedFallback = !selectedPlace ? els.postPlaceSearch?.value.trim() || "" : "";
    const content = els.postContent.value.trim();
    if (content.length < 2 && !selectedFiles.length && !selectedPlace && !typedFallback) {
      setPostFeedback("اكتب كلمتين أو أضف صورة لحفظها كذكرى خاصة.");
      return;
    }

    const title = derivePostTitle(content);
    const primaryPlace = selectedPlace || {
      id: typedFallback ? `custom:${typedFallback}` : `custom:${title}`,
      name: typedFallback || title,
      category: "",
      address: "",
      lat: null,
      lng: null,
    };

    els.postSaveMemoryBtn.disabled = true;
    els.postSaveMemoryBtn.textContent = "جاري الحفظ كذكرى خاصة…";
    try {
      const privatePaths = selectedFiles.length ? await uploadPrivateMemoryMedia(user.id, selectedFiles) : [];
      const { error } = await client.from("memories").insert({
        user_id: user.id,
        place_id: primaryPlace.id ? String(primaryPlace.id) : `custom:${primaryPlace.name}`,
        place_name: primaryPlace.name,
        place_category: primaryPlace.category || null,
        place_address: primaryPlace.address || primaryPlace.area || null,
        lat: isValidCoordPair(primaryPlace.lat, primaryPlace.lng) ? primaryPlace.lat : null,
        lng: isValidCoordPair(primaryPlace.lat, primaryPlace.lng) ? primaryPlace.lng : null,
        title,
        description: content || null,
        images: privatePaths,
        visited_on: new Date().toISOString().slice(0, 10),
      });
      if (error) throw error;

      resetPostComposer();
      closePostSheet();
      await window.SpotlyMemories?.load?.();
      if (els.postsRewardBanner) {
        els.postsRewardBanner.textContent = "تم حفظ الخروجة في «ذكرياتي الخاصة» بنجاح (تظهر لك وحدك).";
        els.postsRewardBanner.hidden = false;
      }
    } catch (err) {
      setPostFeedback(err?.message || "تعذر حفظ الذكرى الخاصة.");
    } finally {
      els.postSaveMemoryBtn.disabled = false;
      els.postSaveMemoryBtn.innerHTML = `${LOCK_SVG}<span>حفظ كذكرى خاصة</span>`;
    }
  });

  function createClientRequestId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `req-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  }

  /* Publish Outing Post (0 XP without verified place, +50 XP with real search place, +100 XP challenge with media) */
  els.postForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isPublishingPost) return;
    setPostFeedback("");
    if (els.postsRewardBanner) els.postsRewardBanner.hidden = true;

    const st = auth?.getState();
    const user = st?.user;
    const client = supa?.getClient ? supa.getClient() : null;
    if (!user || !client) return;

    const content = els.postContent.value.trim();
    if (content.length < 2) {
      setPostFeedback("احكي تجربتك في نص المنشور قبل النشر.");
      return;
    }

    if (!editingPostId && activeChallenge && !selectedFiles.length) {
      setPostFeedback("لاحتساب +100 نقطة للتحدي السري، يجب رفع صورة أو فيديو واحد على الأقل للمكان داخل البوست.");
      return;
    }

    const title = editingPostId ? editingOriginalTitle || derivePostTitle(content) : derivePostTitle(content);

    isPublishingPost = true;
    els.postSubmit.disabled = true;
    els.postSubmit.textContent = editingPostId ? "جاري حفظ التعديل…" : "جاري النشر…";

    let uploadedMediaRecords = [];
    try {
      if (editingPostId) {
        const placesToSave = selectedPlace ? [selectedPlace] : [];
        const { error } = await client
          .from("posts")
          .update({
            title,
            content,
            places: placesToSave,
            updated_at: new Date().toISOString(),
          })
          .eq("id", editingPostId)
          .eq("user_id", user.id);
        if (error) throw error;
      } else {
        if (!activePublishRequestId) {
          activePublishRequestId = createClientRequestId();
        }

        // Upload media first so any upload error aborts before post creation and XP
        if (selectedFiles.length) {
          const draftFolderId = `draft-${activePublishRequestId}`;
          uploadedMediaRecords = await uploadPostMediaFiles(user.id, draftFolderId, selectedFiles);
        }

        let session = await supa.getSession();
        if (session?.expires_at && session.expires_at * 1000 - Date.now() < 30000) {
          const { data: refreshed } = await client.auth.refreshSession().catch(() => ({ data: null }));
          if (refreshed?.session) session = refreshed.session;
        }
        let accessToken = session?.access_token || "";
        let publishPayload = null;
        let usedClientFallback = false;

        const callPublishEndpoint = async (token) => {
          return fetch("/api/posts/publish", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              clientRequestId: activePublishRequestId,
              content,
              selectedPlace: selectedPlace?.verified ? selectedPlace : null,
              mediaRecords: uploadedMediaRecords,
              challenge: activeChallenge,
            }),
          });
        };

        if (accessToken) {
          try {
            let apiRes = await callPublishEndpoint(accessToken);
            if (apiRes.status === 401) {
              const { data: refreshed } = await client.auth.refreshSession().catch(() => ({ data: null }));
              if (refreshed?.session?.access_token) {
                accessToken = refreshed.session.access_token;
                apiRes = await callPublishEndpoint(accessToken);
              }
            }

            if (apiRes.status === 404 || apiRes.status === 405 || apiRes.status === 501 || apiRes.status >= 500) {
              usedClientFallback = true;
            } else {
              const data = await apiRes.json().catch(() => null);
              if (!data) {
                usedClientFallback = true;
              } else if (apiRes.status === 401) {
                usedClientFallback = true;
              } else if (!apiRes.ok || !data.ok) {
                throw new Error(data?.message || "تعذر نشر المنشور.");
              } else {
                publishPayload = data;
              }
            }
          } catch (apiErr) {
            if (apiErr?.name === "TypeError") {
              usedClientFallback = true;
            } else {
              throw apiErr;
            }
          }
        } else {
          usedClientFallback = true;
        }

        if (usedClientFallback) {
          let verifiedPlace = normalizeVerifiedPlace(selectedPlace);
          if (!verifiedPlace && activeChallenge?.challengeId) {
            try {
              const rawChosen = localStorage.getItem("spotly_mystery_chosen_place_v1");
              const parsedChosen = rawChosen ? JSON.parse(rawChosen) : null;
              if (
                parsedChosen &&
                parsedChosen.userId === user.id &&
                String(parsedChosen.challengeId || "") === String(activeChallenge.challengeId || "") &&
                (!activeChallenge.batchId || String(parsedChosen.batchId || "") === String(activeChallenge.batchId))
              ) {
                verifiedPlace = normalizeVerifiedPlace(parsedChosen.place);
              }
            } catch {
              // Ignore storage parse issues
            }
          }
          const placesToSave = verifiedPlace ? [verifiedPlace] : [];
          let { data: created, error } = await client
            .from("posts")
            .insert({
              user_id: user.id,
              title,
              content,
              places: placesToSave,
              is_public: true,
            })
            .select("id")
            .single();

          if (error && (error.code === "23503" || /profiles/i.test(error.message || ""))) {
            const fallbackName = st?.displayName || "مستكشف Spotly";
            let baseHandle = String(user.email ? user.email.split("@")[0] : "spotly")
              .toLowerCase()
              .replace(/[^a-z0-9_]/g, "_")
              .replace(/_+/g, "_")
              .replace(/^_|_$/g, "")
              .slice(0, 14) || "user";
            if (supa?.isReservedAdminUsername?.(baseHandle)) baseHandle = "spotly";
            const suffix = String(user.id || "").replace(/-/g, "").slice(0, 6);
            await client.from("profiles").upsert(
              { user_id: user.id, display_name: fallbackName, username: `${baseHandle}_${suffix}` },
              { onConflict: "user_id", ignoreDuplicates: true },
            );
            const retry = await client
              .from("posts")
              .insert({
                user_id: user.id,
                title,
                content,
                places: placesToSave,
                is_public: true,
              })
              .select("id")
              .single();
            created = retry.data;
            error = retry.error;
          }
          if (error) throw error;

          if (uploadedMediaRecords.length && created?.id) {
            const rows = uploadedMediaRecords.map((rec, idx) => ({
              post_id: created.id,
              user_id: user.id,
              image_url: rec.image_url,
              storage_path: rec.storage_path,
              sort_order: idx,
            }));
            const { error: mediaErr } = await client.from("post_images").insert(rows);
            if (mediaErr) {
              await client.from("posts").delete().eq("id", created.id).eq("user_id", user.id);
              throw mediaErr;
            }
          }

          let totalXp = 0;
          const allBadges = [];
          if (created?.id && (verifiedPlace || activeChallenge)) {
            const payload11 = {
              p_post_id: created.id,
              p_place_id: verifiedPlace?.id || null,
              p_place_name: verifiedPlace?.name || activeChallenge?.placeName || null,
              p_place_category: verifiedPlace?.category || null,
              p_area_name: verifiedPlace?.area || verifiedPlace?.address || null,
              p_governorate_name: verifiedPlace?.governorateName || null,
              p_is_hidden_spot: Boolean(activeChallenge),
              p_challenge_id: activeChallenge?.challengeId || null,
              p_batch_id: activeChallenge?.batchId || null,
              p_lat: verifiedPlace?.lat ?? null,
              p_lng: verifiedPlace?.lng ?? null,
            };
            const { data: rewardRes, error: rewardErr } = await client.rpc("claim_post_visit_reward", payload11);
            if (!rewardErr && rewardRes?.ok) {
              totalXp = Math.max(0, Math.min(activeChallenge ? 100 : 50, Number(rewardRes.xp_awarded || 0)));
              if (Array.isArray(rewardRes.new_badges)) allBadges.push(...rewardRes.new_badges);
              if (activeChallenge?.challengeId) {
                try {
                  const batchKey = `spotly_mystery_batch_v1:${user.id}`;
                  const rawBatch = localStorage.getItem(batchKey);
                  if (rawBatch) {
                    const localBatch = JSON.parse(rawBatch);
                    if (localBatch && (!activeChallenge.batchId || localBatch.id === activeChallenge.batchId)) {
                      localBatch.status = "completed";
                      localBatch.completion_post_id = created.id;
                      localBatch.completed_at = new Date().toISOString();
                      localStorage.setItem(batchKey, JSON.stringify(localBatch));
                    }
                  }
                } catch {
                  // Ignore local storage errors
                }
              }
            }
          } else {
            try {
              const { data: syncedBadges } = await client.rpc("sync_my_badges");
              if (Array.isArray(syncedBadges)) allBadges.push(...syncedBadges);
            } catch {
              // Optional RPC
            }
          }
          const badgesNote = allBadges.length ? ` · إنجاز جديد: ${[...new Set(allBadges)].join("، ")}` : "";
          publishPayload = {
            ok: true,
            xpAwarded: totalXp,
            message: totalXp > 0 ? `تم نشر خروجتك (+${totalXp} XP)!${badgesNote}` : `تم نشر خروجتك بنجاح (0 XP)!${badgesNote}`,
          };
        }

        if (els.postsRewardBanner && publishPayload) {
          els.postsRewardBanner.textContent = publishPayload.message || "تم نشر خروجتك بنجاح!";
          els.postsRewardBanner.hidden = false;
        }
      }

      activePublishRequestId = null;
      resetPostComposer();
      closePostSheet();
      await Promise.all([
        loadUserPosts(user.id),
        window.SpotlyPassport?.load?.(user.id),
      ]);
    } catch (err) {
      activePublishRequestId = null;
      if (uploadedMediaRecords.length) {
        await cleanupUploadedPostMedia(uploadedMediaRecords.map((r) => r.storage_path));
      }
      setPostFeedback(err?.message || "تعذر حفظ المنشور. حاول مرة أخرى.");
    } finally {
      isPublishingPost = false;
      els.postSubmit.disabled = false;
      updateExpectedRewardUi();
    }
  });

  /* Monthly Recap -> Auto-convert to Ready Post */
  document.addEventListener("spotly:open-post-prefill", (e) => {
    const detail = e.detail || {};
    openComposerForCreate(null, {
      prefillText: detail.text || "",
      placesList: Array.isArray(detail.places) ? detail.places : [],
    });
  });

  els.postsList?.addEventListener("click", (e) => {
    const expandTile = e.target.closest("[data-expand-post]");
    if (expandTile) {
      const id = expandTile.getAttribute("data-expand-post");
      if (id) {
        expandedPostIds.add(id);
        renderUserPosts();
        const expandedEl = els.postsList.querySelector(`[data-post-id="${CSS.escape(id)}"]`);
        expandedEl?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      return;
    }

    const collapseBtn = e.target.closest("[data-collapse-post]");
    if (collapseBtn) {
      const id = collapseBtn.getAttribute("data-collapse-post");
      if (id) {
        expandedPostIds.delete(id);
        renderUserPosts();
      }
      return;
    }

    const zoomImg = e.target.closest("[data-zoom-src]");
    if (zoomImg && els.lightbox) {
      els.lightboxImg.src = zoomImg.getAttribute("data-zoom-src");
      els.lightbox.showModal();
      return;
    }

    const editBtn = e.target.closest("[data-edit-post]");
    if (editBtn) {
      const id = editBtn.getAttribute("data-edit-post");
      const post = cachedPosts.find((p) => p.id === id);
      if (post) openComposerForEdit(post);
      return;
    }

    const delBtn = e.target.closest("[data-delete-post]");
    if (delBtn) {
      confirmDeletePost(delBtn.getAttribute("data-delete-post"));
    }
  });

  els.lightboxClose?.addEventListener("click", () => els.lightbox?.close());
  els.lightbox?.addEventListener("click", (e) => {
    if (e.target === els.lightbox) els.lightbox.close();
  });

  /* Spotly Premium Accordion Toggle */
  byId("premium-accordion")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".premium-acc-btn");
    if (!btn) return;
    const item = btn.closest(".premium-acc-item");
    const panel = item?.querySelector(".premium-acc-panel");
    if (!item || !panel) return;

    const willOpen = btn.getAttribute("aria-expanded") !== "true";
    // Collapse others so details fit cleanly without crowding small viewports
    byId("premium-accordion")
      ?.querySelectorAll(".premium-acc-item")
      .forEach((other) => {
        if (other !== item) {
          other.classList.remove("is-open");
          other.querySelector(".premium-acc-btn")?.setAttribute("aria-expanded", "false");
          const otherPanel = other.querySelector(".premium-acc-panel");
          if (otherPanel) otherPanel.hidden = true;
        }
      });

    item.classList.toggle("is-open", willOpen);
    btn.setAttribute("aria-expanded", willOpen ? "true" : "false");
    panel.hidden = !willOpen;
  });

  /* Account Settings: Geolocation & Notifications Permission Switches */
  function setSettingsFeedback(msg = "", type = "success") {
    if (!els.settingsFeedback) return;
    if (!msg) {
      els.settingsFeedback.hidden = true;
      els.settingsFeedback.textContent = "";
      return;
    }
    els.settingsFeedback.hidden = false;
    els.settingsFeedback.className = `auth-feedback auth-feedback--${type}`;
    els.settingsFeedback.textContent = msg;
  }

  function setStatusBadge(el, text, variant = "") {
    if (!el) return;
    el.textContent = text;
    el.className = "prof-setting-row__status" + (variant ? ` is-${variant}` : "");
  }

  function readGeoPrefDisabled() {
    try {
      return localStorage.getItem(GEO_ENABLED_KEY) === "false";
    } catch {
      return false;
    }
  }

  function writeGeoPref(enabled) {
    try {
      localStorage.setItem(GEO_ENABLED_KEY, enabled ? "true" : "false");
    } catch {
      // Ignore storage errors
    }
  }

  function saveOrClearOutingGpsLocation(coords = null) {
    try {
      const raw = localStorage.getItem(OUTING_PREFS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      const next = parsed && typeof parsed === "object" ? parsed : {};
      if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
        next.gpsLocation = { lat: coords.lat, lng: coords.lng, label: "موقعك الحالي" };
        if (!next.userLocation || !next.userLocation.isManual) {
          next.userLocation = { lat: coords.lat, lng: coords.lng, label: "موقعك الحالي", isManual: false };
        }
        window.dispatchEvent(new CustomEvent("spotly:location-ready", { detail: { lat: coords.lat, lng: coords.lng } }));
      } else {
        delete next.gpsLocation;
        if (next.userLocation && !next.userLocation.isManual) {
          delete next.userLocation;
        }
      }
      localStorage.setItem(OUTING_PREFS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }

  async function refreshAccountSettingsState() {
    if (els.geoToggle && els.geoStatusText) {
      if (!("geolocation" in navigator)) {
        els.geoToggle.checked = false;
        els.geoToggle.disabled = true;
        setStatusBadge(els.geoStatusText, "المتصفح الحالي لا يدعم تحديد الموقع الجغرافي.", "warn");
      } else {
        let permState = "prompt";
        if (navigator.permissions?.query) {
          try {
            const perm = await navigator.permissions.query({ name: "geolocation" });
            permState = perm.state;
          } catch {
            permState = "prompt";
          }
        }
        const disabledInApp = readGeoPrefDisabled();
        if (permState === "denied") {
          els.geoToggle.checked = false;
          els.geoToggle.disabled = false;
          setStatusBadge(
            els.geoStatusText,
            "محظور من المتصفح — فعّل إذن الموقع من أيقونة القفل بجانب الرابط ثم شغّل المفتاح.",
            "warn",
          );
        } else if (disabledInApp) {
          els.geoToggle.checked = false;
          els.geoToggle.disabled = false;
          setStatusBadge(els.geoStatusText, "مغلق في Spotly — يمكنك تشغيله في أي وقت.");
        } else if (permState === "granted") {
          els.geoToggle.checked = true;
          els.geoToggle.disabled = false;
          setStatusBadge(els.geoStatusText, "مفعّل — يتم استخدام موقعك لعرض أقرب الأماكن.", "on");
        } else {
          let hasSavedGps = false;
          try {
            const raw = localStorage.getItem(OUTING_PREFS_KEY);
            const parsed = raw ? JSON.parse(raw) : null;
            hasSavedGps = Boolean(parsed?.gpsLocation && localStorage.getItem(GEO_ENABLED_KEY) === "true");
          } catch {
            hasSavedGps = false;
          }
          els.geoToggle.checked = hasSavedGps;
          els.geoToggle.disabled = false;
          setStatusBadge(
            els.geoStatusText,
            hasSavedGps
              ? "مفعّل — تم حفظ آخر موقع جغرافي لك."
              : "غير مفعّل بعد — شغّل المفتاح للسماح بتحديد موقعك.",
            hasSavedGps ? "on" : "",
          );
        }
      }
    }

    if (els.notifToggle && els.notifStatusText) {
      const pushApi = window.SpotlyPush;
      const device = pushApi?.detectDeviceInfo ? pushApi.detectDeviceInfo() : { isIOS: false, isStandalone: false };
      if (!pushApi?.isPushSupported?.()) {
        els.notifToggle.checked = false;
        els.notifToggle.disabled = true;
        setStatusBadge(
          els.notifStatusText,
          device.isIOS && !device.isStandalone
            ? "على iPhone أضف التطبيق للشاشة الرئيسية أولًا لتفعيل الإشعارات."
            : "المتصفح الحالي لا يدعم إشعارات الموقع.",
          "warn",
        );
      } else if (Notification.permission === "denied") {
        els.notifToggle.checked = false;
        els.notifToggle.disabled = false;
        setStatusBadge(
          els.notifStatusText,
          "محظورة من المتصفح — اسمح بالإشعارات من أيقونة القفل بجانب الرابط ثم أعد المحاولة.",
          "warn",
        );
      } else {
        const sub = await pushApi.getCurrentSubscription();
        const isActive = Notification.permission === "granted" && Boolean(sub);
        els.notifToggle.checked = isActive;
        els.notifToggle.disabled = false;
        setStatusBadge(
          els.notifStatusText,
          isActive
            ? "مفعّلة — ستصلك تنبيهات الخروجات والأماكن الجديدة."
            : "متوقفة — شغّل المفتاح لتصلك تنبيهات الخروجات.",
          isActive ? "on" : "",
        );
      }
    }
  }

  els.geoToggle?.addEventListener("change", () => {
    setSettingsFeedback("");
    if (!els.geoToggle) return;
    if (els.geoToggle.checked) {
      if (!("geolocation" in navigator)) {
        els.geoToggle.checked = false;
        setSettingsFeedback("المتصفح الحالي لا يدعم تحديد الموقع الجغرافي.", "error");
        return;
      }
      els.geoToggle.disabled = true;
      setStatusBadge(els.geoStatusText, "جاري طلب إذن الموقع الجغرافي…");
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          writeGeoPref(true);
          saveOrClearOutingGpsLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
          setSettingsFeedback("تم تفعيل أذونات الموقع الجغرافي بنجاح.", "success");
          refreshAccountSettingsState();
        },
        (err) => {
          writeGeoPref(false);
          saveOrClearOutingGpsLocation(null);
          els.geoToggle.checked = false;
          const msg =
            err?.code === 1
              ? "تم رفض إذن الموقع من المتصفح. يمكنك السماح له من أيقونة القفل بجانب الرابط."
              : "تعذر تحديد موقعك حاليًا. حاول مجددًا بعد قليل.";
          setSettingsFeedback(msg, "error");
          refreshAccountSettingsState();
        },
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
      );
    } else {
      writeGeoPref(false);
      saveOrClearOutingGpsLocation(null);
      setSettingsFeedback(
        "تم إغلاق أذونات الموقع الجغرافي داخل Spotly. لن يتم تحديد موقعك تلقائيًا ويمكنك اختيار المحافظة يدويًا.",
        "success",
      );
      refreshAccountSettingsState();
    }
  });

  els.notifToggle?.addEventListener("change", async () => {
    setSettingsFeedback("");
    if (!els.notifToggle) return;
    const pushApi = window.SpotlyPush;
    if (!pushApi) {
      els.notifToggle.checked = false;
      setSettingsFeedback("خدمة الإشعارات غير جاهزة حاليًا.", "error");
      return;
    }

    const wantEnable = els.notifToggle.checked;
    els.notifToggle.disabled = true;
    try {
      if (wantEnable) {
        setStatusBadge(els.notifStatusText, "جاري تفعيل الإشعارات…");
        await pushApi.subscribeCurrentDevice({ prefs: pushApi.DEFAULT_PREFS, markAdminDevice: false });
        setSettingsFeedback("تم تفعيل الإشعارات على هذا الجهاز بنجاح.", "success");
      } else {
        setStatusBadge(els.notifStatusText, "جاري إيقاف الإشعارات…");
        await pushApi.unsubscribeCurrentDevice();
        setSettingsFeedback("تم إيقاف الإشعارات على هذا الجهاز.", "success");
      }
    } catch (err) {
      els.notifToggle.checked = !wantEnable;
      setSettingsFeedback(err?.message || "تعذر تحديث حالة الإشعارات.", "error");
    } finally {
      await refreshAccountSettingsState();
    }
  });

  async function init() {
    switchView(viewFromUrl(), false);

    const st = await auth.init();
    await syncProfileState(st);
    auth.onAuthStateChange((nextState) => {
      syncProfileState(nextState);
    });
  }

  init();
})();
