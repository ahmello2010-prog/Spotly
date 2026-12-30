/* ===== SPOTLY — Community Feed (Read, Zoom, Delete & Route Edit to Profile) ===== */
(() => {
  const supa = window.SpotlySupabase;
  const auth = window.SpotlyAuth;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const sanitizeUrl = supa?.sanitizeUrl || ((u) => String(u || ""));

  const byId = (id) => document.getElementById(id);

  const PIN_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z"/><circle cx="12" cy="10" r="3"/></svg>`;
  const KEY_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></svg>`;
  const MSG_SVG = `<svg class="sp-svg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z"/></svg>`;

  const els = {
    loading: byId("comm-loading"),
    empty: byId("comm-empty"),
    feed: byId("comm-feed"),
    lightbox: byId("comm-lightbox"),
    lightboxImg: byId("comm-lightbox-img"),
    lightboxClose: byId("comm-lightbox-close"),
  };

  let cachedPosts = [];
  let cachedLevelsMap = new Map();

  function formatDateAr(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    try {
      return new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
    } catch {
      return new Date(ms).toLocaleDateString("ar-EG");
    }
  }

  function renderFeed(posts) {
    window.SpotlyCommunityActions.close();
    const currentUid = auth?.getState()?.user?.id || null;
    if (!posts.length) {
      els.empty.hidden = false;
      els.feed.innerHTML = "";
      return;
    }
    els.empty.hidden = true;

    els.feed.innerHTML = posts
      .map((post) => {
        const author = post.profiles || {};
        const authorName = author.display_name || "مستكشف Spotly";
        const authorHandle = author.username ? `@${author.username}` : "";
        const isStaff = supa?.isOfficialAdminUsername?.(author.username);
        const levelEntry = post.user_id ? cachedLevelsMap.get(post.user_id) : null;
        const isAdminAuthor = Boolean(isStaff || levelEntry?.isAdmin);
        const authorLevelHtml =
          !isAdminAuthor && supa?.renderAuthorLevelBadgeHtml
            ? supa.renderAuthorLevelBadgeHtml(levelEntry || { totalXp: 0, isAdmin: false })
            : "";
        const staffRoleLabel = /^spotlyadmin1$/i.test(author.username || "") ? "إدارة Spotly" : "دعم Spotly";
        const avatarUrl = supa?.resolveProfileAvatar ? supa.resolveProfileAvatar(author) : sanitizeUrl(author.avatar_url || "");
        const initial = escapeHtml((authorName || "S").trim().charAt(0).toUpperCase());
        const avatarHtml = avatarUrl
          ? `<img class="comm-author__avatar" src="${escapeHtml(avatarUrl)}" alt="" />`
          : `<span class="comm-author__avatar" aria-hidden="true">${initial}</span>`;
        const profileHref = post.user_id ? `profile.html?user=${encodeURIComponent(post.user_id)}` : "";

        const images = (post.post_images || [])
          .slice()
          .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
          .map((img) => sanitizeUrl(img.image_url))
          .filter(Boolean);

        const places = Array.isArray(post.places) ? post.places : [];
        const placesHtml = places.length
          ? `<div class="comm-post-places">
              ${places
                .map((pl) => {
                  const hasValidId = Boolean(pl?.id && !String(pl.id).startsWith("custom:"));
                  const address = String(pl?.address || [pl?.area, pl?.governorateName].filter(Boolean).join("، ") || "").trim();
                  const lat = Number(pl?.lat);
                  const lng = Number(pl?.lng);
                  const hasCoords = pl?.lat !== null && pl?.lat !== undefined && pl?.lng !== null && pl?.lng !== undefined && Number.isFinite(lat) && Number.isFinite(lng);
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

        const galleryHtml = images.length
          ? window.SpotlyMediaCarousel?.buildGalleryHtml
            ? window.SpotlyMediaCarousel.buildGalleryHtml(images, {
                altText: post.title,
                zoomable: true,
              })
            : `<div class="comm-gallery">
                ${images
                  .map((url) =>
                    /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url)
                      ? `<video src="${escapeHtml(url)}" controls playsinline preload="metadata"></video>`
                      : `<img src="${escapeHtml(url)}" alt="${escapeHtml(post.title)}" loading="lazy" data-zoom-src="${escapeHtml(url)}" />`,
                  )
                  .join("")}
              </div>`
          : "";

        const authorInner = `
          ${avatarHtml}
          <div>
            <div class="comm-author__name">
              <span>${escapeHtml(authorName)}</span>
              ${isStaff ? `<span class="comm-staff-badge">${escapeHtml(staffRoleLabel)}</span>` : authorLevelHtml}
            </div>
            <div class="comm-author__meta">
              ${authorHandle ? `<span dir="ltr">${escapeHtml(authorHandle)}</span> · ` : ""}${escapeHtml(formatDateAr(post.created_at))}
            </div>
          </div>
        `;

        return `
          <article class="comm-card" data-post-id="${escapeHtml(post.id)}">
            <div class="comm-card__top">
              ${
                profileHref
                  ? `<a class="comm-author comm-author--link" href="${escapeHtml(profileHref)}" aria-label="عرض بروفايل ${escapeHtml(authorName)}">${authorInner}</a>`
                  : `<div class="comm-author">${authorInner}</div>`
              }
              ${
                post.is_hidden_spot
                  ? `<span class="comment-status-badge" style="background:#fff6d6;color:#74500a;">${KEY_SVG}<span>اكتشاف مكان خفي</span></span>`
                  : ""
              }
            </div>

            <h2 class="comm-card__title">
              ${escapeHtml(post.title)}
            </h2>

            <p class="comm-card__body">${escapeHtml(post.content)}</p>

            ${placesHtml}
            ${galleryHtml}

            ${window.SpotlyCommunityActions.render(post)}
          </article>
        `;
      })
      .join("");
    window.SpotlyMediaCarousel?.initAll?.(els.feed);
  }

  async function loadFeed() {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) {
      els.loading.hidden = true;
      els.empty.hidden = false;
      return;
    }
    els.loading.hidden = false;
    try {
      let { data, error } = await client
        .from("posts")
        .select(
          "id, user_id, title, content, places, is_hidden_spot, created_at, updated_at, profiles!posts_user_id_fkey(display_name, username, avatar_url), post_images(id, image_url, sort_order), post_comments(id, status), post_likes(user_id)",
        )
        .eq("is_public", true)
        .eq("is_deleted", false)
        .order("created_at", { ascending: false })
        .limit(40);

      if (error && (error.code === "PGRST200" || /post_likes/i.test(error.message || ""))) {
        const fallback = await client
          .from("posts")
          .select(
            "id, user_id, title, content, places, is_hidden_spot, created_at, updated_at, profiles!posts_user_id_fkey(display_name, username, avatar_url), post_images(id, image_url, sort_order), post_comments(id, status)",
          )
          .eq("is_public", true)
          .eq("is_deleted", false)
          .order("created_at", { ascending: false })
          .limit(40);
        data = fallback.data;
        error = fallback.error;
      }

      if (error) throw error;
      cachedPosts = Array.isArray(data) ? data : [];
      if (supa?.fetchUserLevelsMap && cachedPosts.length) {
        cachedLevelsMap = await supa
          .fetchUserLevelsMap(
            cachedPosts.map((p) => ({ user_id: p.user_id, username: p.profiles?.username || "" })),
          )
          .catch(() => new Map());
      } else {
        cachedLevelsMap = new Map();
      }
      renderFeed(cachedPosts);
    } catch (err) {
      console.error("[Community] Feed load error:", err);
      els.empty.hidden = false;
      els.empty.querySelector("h2").textContent = "تعذر تحميل المنشورات حاليًا";
      els.empty.querySelector("p").textContent = err?.message || "تحقق من اتصالك بالإنترنت ثم أعد المحاولة.";
    } finally {
      els.loading.hidden = true;
    }
  }

  els.feed?.addEventListener("click", (e) => {
    const zoomImg = e.target.closest("[data-zoom-src]");
    if (zoomImg && els.lightbox) {
      els.lightboxImg.src = zoomImg.getAttribute("data-zoom-src");
      els.lightbox.showModal();
      return;
    }

  });

  els.lightboxClose?.addEventListener("click", () => els.lightbox?.close());
  els.lightbox?.addEventListener("click", (e) => {
    if (e.target === els.lightbox) els.lightbox.close();
  });

  byId("comm-add-post-btn")?.addEventListener("click", (e) => {
    if (!auth?.requireAuth) return;
    e.preventDefault();
    auth.requireAuth(
      () => {
        window.location.href = "profile.html?action=new-post";
      },
      {
        title: "إضافة منشور جديد",
        message: "سجّل الدخول أو أنشئ حسابًا في Spotly لتشارك خروجتك مع المجتمع.",
      },
    );
  });

  async function init() {
    await auth?.init?.();
    await loadFeed();
    auth?.onAuthStateChange?.(() => {
      renderFeed(cachedPosts);
    });
  }

  init();
})();
