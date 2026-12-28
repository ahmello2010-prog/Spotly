/* ===== SPOTLY — Live Support Chat Widget (Bottom-Left Floating Launcher & Chat Window) ===== */
(() => {
  if (document.body?.hasAttribute("data-disable-support-widget")) return;
  if (window.__spotlySupportWidgetLoaded) return;
  window.__spotlySupportWidgetLoaded = true;

  const supa = window.SpotlySupabase;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const sanitizeUrl = supa?.sanitizeUrl || ((u) => String(u || ""));
  const OFFICIAL_AVATAR =
    supa?.OFFICIAL_ADMIN_AVATAR || "/assets/aistudio/WhatsApp_Image_2026-12-28_at_2.50.11_PM_7ccceb57.jpeg";

  const ISSUE_OPTIONS = [
    { id: "account", label: "مشكلة في الحساب أو تسجيل الدخول" },
    { id: "places", label: "مشكلة في إضافة مكان أو تتبع طلب" },
    { id: "community", label: "بلاغ عن مكان أو تعليق أو محتوى" },
    { id: "technical", label: "مشكلة تقنية أو بطء في الموقع" },
    { id: "suggestion", label: "اقتراح ميزة جديدة أو تطوير" },
    { id: "other", label: "شيء آخر", isOther: true },
  ];

  const state = {
    open: false,
    tab: "issues", // 'issues' | 'chat'
    tickets: [],
    activeTicketId: null, // currently viewed ticket ID (open or closed)
    draftIssue: "", // chosen issue ready to start a new ticket
    loading: false,
    sending: false,
    statusNotice: "", // transient live notice (e.g., conversation closed)
    statusNoticeType: "info", // 'info' | 'ended'
    unreadDot: false,
    lastTicketStatuses: new Map(),
    pollTimer: null,
    realtimeChannel: null,
    userId: null,
  };

  let launcherEl = null;
  let panelEl = null;
  let fabDotEl = null;

  function formatTimeAr(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    try {
      return new Intl.DateTimeFormat("ar-EG", { dateStyle: "short", timeStyle: "short" }).format(new Date(ms));
    } catch {
      return new Date(ms).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" });
    }
  }

  function getUserDisplayName() {
    const auth = window.SpotlyAuth;
    if (auth?.isAuthenticated?.()) {
      return auth.getDisplayName() || "مستخدم Spotly";
    }
    return "زائر Spotly";
  }

  function getAgentAvatar() {
    return sanitizeUrl(OFFICIAL_AVATAR) || OFFICIAL_AVATAR;
  }

  function createSupportAgentSvg() {
    return `
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <path d="M16 30c0-9.5 7.2-17 16-17s16 7.5 16 17" stroke="#19C8E6" stroke-width="4" stroke-linecap="round"/>
        <rect x="11" y="27" width="7" height="13" rx="3.5" fill="#19C8E6"/>
        <rect x="46" y="27" width="7" height="13" rx="3.5" fill="#19C8E6"/>
        <circle cx="32" cy="28" r="10.5" fill="#FFFFFF"/>
        <path d="M25.5 23.5c2.2-3 10.8-3 13 0" stroke="#14224A" stroke-width="2.2" stroke-linecap="round"/>
        <circle cx="28.3" cy="27.5" r="1.4" fill="#14224A"/>
        <circle cx="35.7" cy="27.5" r="1.4" fill="#14224A"/>
        <path d="M28.8 32c1.8 1.5 4.6 1.5 6.4 0" stroke="#14224A" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M49 39c0 4.5-4.5 6.5-10.5 6.5" stroke="#FFC21A" stroke-width="2.8" stroke-linecap="round"/>
        <circle cx="37" cy="45.5" r="2.3" fill="#FFC21A"/>
        <path d="M17.5 52c1.8-6.8 7.5-10.2 14.5-10.2S44.7 45.2 46.5 52" fill="#FFFFFF"/>
      </svg>
    `;
  }

  function ensureDom() {
    if (launcherEl && panelEl) return;

    launcherEl = document.createElement("div");
    launcherEl.className = "sp-sup-launcher";
    launcherEl.innerHTML = `
      <div class="sp-sup-cloud" aria-hidden="true">الدعم الفني</div>
      <button
        type="button"
        class="sp-sup-fab"
        id="sp-sup-launcher-btn"
        aria-label="فتح محادثة الدعم الفني"
        aria-expanded="false"
        aria-controls="sp-sup-panel">
        ${createSupportAgentSvg()}
        <span class="sp-sup-fab__dot" id="sp-sup-fab-dot" hidden></span>
      </button>
    `;

    panelEl = document.createElement("section");
    panelEl.id = "sp-sup-panel";
    panelEl.className = "sp-sup-panel";
    panelEl.setAttribute("role", "dialog");
    panelEl.setAttribute("aria-label", "نافذة الدعم الفني");
    panelEl.hidden = true;
    panelEl.innerHTML = `
      <header class="sp-sup-head">
        <div class="sp-sup-head__info">
          <img class="sp-sup-head__avatar" src="${escapeHtml(getAgentAvatar())}" alt="فريق الدعم الفني Spotly" width="36" height="36" />
          <div>
            <h2 class="sp-sup-head__title">الدعم الفني — Spotly</h2>
            <p class="sp-sup-head__sub" id="sp-sup-head-sub">متاح للرد على استفساراتك ومشكلاتك</p>
          </div>
        </div>
        <button type="button" class="sp-sup-close" id="sp-sup-close-btn" aria-label="إغلاق نافذة الدعم الفني">×</button>
      </header>
      <div class="sp-sup-body" id="sp-sup-body"></div>
      <nav class="sp-sup-tabs" aria-label="أقسام الدعم الفني">
        <button type="button" class="sp-sup-tab-btn is-active" data-sup-tab="issues" id="sp-sup-tab-issues">
          اختيار المشكلة
        </button>
        <button type="button" class="sp-sup-tab-btn" data-sup-tab="chat" id="sp-sup-tab-chat">
          <span>الدردشة</span>
          <span class="sp-sup-tab-count" id="sp-sup-chat-count" hidden>0</span>
        </button>
      </nav>
    `;

    document.body.appendChild(launcherEl);
    document.body.appendChild(panelEl);

    fabDotEl = document.getElementById("sp-sup-fab-dot");

    document.getElementById("sp-sup-launcher-btn")?.addEventListener("click", () => {
      if (state.open) {
        closePanel();
      } else {
        openPanel();
      }
    });

    document.getElementById("sp-sup-close-btn")?.addEventListener("click", closePanel);

    document.getElementById("sp-sup-tab-issues")?.addEventListener("click", () => {
      state.tab = "issues";
      state.statusNotice = "";
      render();
    });

    document.getElementById("sp-sup-tab-chat")?.addEventListener("click", () => {
      state.tab = "chat";
      // Clicking the "الدردشة" button directly:
      // If user is in a freshly picked draft or actively viewing an open ticket, keep it;
      // otherwise show the conversations view (with active chats and every "المحادثة انتهت" rectangle).
      if (!state.draftIssue) {
        const current = getTicketById(state.activeTicketId);
        if (!current || current.status === "closed") {
          state.activeTicketId = null;
        }
      }
      render();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && state.open) {
        closePanel();
      }
    });
  }

  function getTicketById(id) {
    if (!id) return null;
    return state.tickets.find((t) => t.id === id) || null;
  }

  function updateUnreadAndBadges() {
    const countEl = document.getElementById("sp-sup-chat-count");
    if (countEl) {
      const total = state.tickets.length;
      countEl.hidden = total === 0;
      countEl.textContent = String(total);
    }

    const hasAnswered = state.tickets.some((t) => t.status === "answered");
    state.unreadDot = !state.open && hasAnswered;
    if (fabDotEl) {
      fabDotEl.hidden = !state.unreadDot;
    }

    const subEl = document.getElementById("sp-sup-head-sub");
    if (subEl) {
      const openCount = state.tickets.filter((t) => t.status !== "closed").length;
      if (openCount > 0) {
        subEl.textContent = "لديك محادثة دعم فني نشطة الآن";
      } else {
        subEl.textContent = "متاح للرد على استفساراتك ومشكلاتك";
      }
    }
  }

  function scrollMessagesToBottom() {
    const scrollEl = document.getElementById("sp-sup-scroll");
    if (scrollEl) {
      scrollEl.scrollTop = scrollEl.scrollHeight;
    }
  }

  function focusComposer() {
    setTimeout(() => {
      const input = document.getElementById("sp-sup-msg-input");
      if (input && !input.disabled) {
        try {
          input.focus({ preventScroll: true });
        } catch {
          input.focus();
        }
      }
    }, 30);
  }

  function renderMessagesHtml(messages) {
    if (!Array.isArray(messages) || !messages.length) return "";
    const agentAvatar = getAgentAvatar();
    return `
      <div class="sp-sup-msgs">
        ${messages
          .map((m) => {
            const isSupport = m.sender_role === "support";
            const senderLabel = isSupport
              ? `${m.sender_name || "الدعم الفني"}${m.sender_username ? ` (@${m.sender_username})` : ""}`
              : m.sender_name || getUserDisplayName();
            return `
              <div class="sp-sup-msg ${isSupport ? "sp-sup-msg--support" : "sp-sup-msg--user"}">
                <div class="sp-sup-msg__meta">
                  ${
                    isSupport
                      ? `<img class="sp-sup-msg__avatar" src="${escapeHtml(agentAvatar)}" alt="" width="18" height="18" />`
                      : ""
                  }
                  <span>${escapeHtml(senderLabel)}</span>
                </div>
                <div>${escapeHtml(m.body)}</div>
                <span class="sp-sup-msg__time">${escapeHtml(formatTimeAr(m.created_at))}</span>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function renderIssuesTab(bodyEl) {
    bodyEl.innerHTML = `
      <div class="sp-sup-scroll" id="sp-sup-scroll">
        <p class="sp-sup-intro">
          أهلًا بك في الدعم الفني لـ Spotly! اختر المشكلة أو الاستفسار وسيتم فتح الدردشة فورًا مع فريق الدعم:
        </p>
        <div class="sp-sup-issues">
          ${ISSUE_OPTIONS.map(
            (opt) => `
              <button
                type="button"
                class="sp-sup-issue-btn ${opt.isOther ? "sp-sup-issue-btn--other" : ""}"
                data-pick-issue="${escapeHtml(opt.label)}">
                <span>${escapeHtml(opt.label)}</span>
                <span class="sp-sup-issue-btn__arrow" aria-hidden="true">←</span>
              </button>
            `,
          ).join("")}
        </div>
      </div>
    `;

    bodyEl.querySelectorAll("[data-pick-issue]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const chosen = btn.getAttribute("data-pick-issue") || "شيء آخر";
        state.draftIssue = chosen;
        state.activeTicketId = null;
        state.statusNotice = "";
        state.tab = "chat";
        render();
        focusComposer();
      });
    });
  }

  function renderComposerHtml(placeholderText = "اكتب رسالتك للدعم الفني هنا…") {
    return `
      <form class="sp-sup-composer" id="sp-sup-composer-form">
        <textarea
          id="sp-sup-msg-input"
          class="sp-sup-input"
          rows="1"
          maxlength="2000"
          placeholder="${escapeHtml(placeholderText)}"
          required></textarea>
        <button type="submit" class="sp-sup-send" id="sp-sup-send-btn">إرسال</button>
      </form>
    `;
  }

  function attachComposerHandler(bodyEl, { issueCategory, ticketId }) {
    const form = bodyEl.querySelector("#sp-sup-composer-form");
    const input = bodyEl.querySelector("#sp-sup-msg-input");
    const sendBtn = bodyEl.querySelector("#sp-sup-send-btn");
    if (!form || !input || !sendBtn) return;

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        form.requestSubmit();
      }
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text || state.sending) return;
      state.sending = true;
      sendBtn.disabled = true;
      sendBtn.textContent = "…";

      try {
        const res = await supa.supportCreateTicketMessage({
          issueCategory,
          body: text,
          ticketId: ticketId || null,
          senderName: getUserDisplayName(),
        });

        if (!res || res.ok === false) {
          state.statusNotice = res?.message || "تعذر إرسال الرسالة.";
          state.statusNoticeType = res?.code === "ticket_closed" ? "ended" : "info";
          await loadTickets({ silent: true });
          if (res?.code === "ticket_closed") {
            state.activeTicketId = null;
          }
          render();
          return;
        }

        input.value = "";
        state.draftIssue = "";
        state.activeTicketId = res.ticket_id;
        state.statusNotice = "";
        await loadTickets({ silent: true });
        render();
        scrollMessagesToBottom();
        focusComposer();
      } catch (err) {
        state.statusNotice = err?.message || "حدث خطأ أثناء إرسال الرسالة. تأكد من اتصالك وحاول مجددًا.";
        state.statusNoticeType = "info";
        render();
      } finally {
        state.sending = false;
      }
    });
  }

  function renderChatTab(bodyEl) {
    const activeTicket = getTicketById(state.activeTicketId);

    // Case 1: Freshly picked issue or "شيء آخر" -> open live chat ready to write immediately
    if (state.draftIssue) {
      bodyEl.innerHTML = `
        <div class="sp-sup-chat-bar">
          <p class="sp-sup-chat-bar__topic">المشكلة: ${escapeHtml(state.draftIssue)}</p>
          ${
            state.tickets.length
              ? `<button type="button" class="sp-sup-chat-bar__back" id="sp-sup-back-list">المحادثات (${state.tickets.length})</button>`
              : `<button type="button" class="sp-sup-chat-bar__back" id="sp-sup-change-issue">تغيير</button>`
          }
        </div>
        <div class="sp-sup-scroll" id="sp-sup-scroll">
          ${state.statusNotice ? `<p class="sp-sup-live-notice">${escapeHtml(state.statusNotice)}</p>` : ""}
          <div class="sp-sup-msgs">
            <div class="sp-sup-msg sp-sup-msg--support">
              <div class="sp-sup-msg__meta">
                <img class="sp-sup-msg__avatar" src="${escapeHtml(getAgentAvatar())}" alt="" width="18" height="18" />
                <span>فريق الدعم الفني Spotly</span>
              </div>
              <div>أهلًا بك! تم اختيار «${escapeHtml(state.draftIssue)}». اكتب رسالتك الآن وسيتابع معك أحد ممثلي الدعم الفني فورًا.</div>
            </div>
          </div>
        </div>
        ${renderComposerHtml("اكتب تفاصيل المشكلة الآن…")}
      `;

      bodyEl.querySelector("#sp-sup-back-list")?.addEventListener("click", () => {
        state.draftIssue = "";
        state.activeTicketId = null;
        render();
      });
      bodyEl.querySelector("#sp-sup-change-issue")?.addEventListener("click", () => {
        state.tab = "issues";
        render();
      });

      attachComposerHandler(bodyEl, { issueCategory: state.draftIssue, ticketId: null });
      return;
    }

    // Case 2: Viewing a specific ticket thread (either open/answered or clicked closed transcript)
    if (activeTicket) {
      const isClosed = activeTicket.status === "closed";
      bodyEl.innerHTML = `
        <div class="sp-sup-chat-bar">
          <p class="sp-sup-chat-bar__topic">${escapeHtml(activeTicket.issue_category)}</p>
          <button type="button" class="sp-sup-chat-bar__back" id="sp-sup-back-list">كل المحادثات</button>
        </div>
        <div class="sp-sup-scroll" id="sp-sup-scroll">
          ${
            isClosed
              ? `<p class="sp-sup-live-notice sp-sup-live-notice--ended">المحادثة انتهت</p>`
              : state.statusNotice
                ? `<p class="sp-sup-live-notice">${escapeHtml(state.statusNotice)}</p>`
                : ""
          }
          ${renderMessagesHtml(activeTicket.messages || [])}
        </div>
        ${
          isClosed
            ? `<div class="sp-sup-composer" style="justify-content:center;">
                <button type="button" class="sp-sup-new-btn" id="sp-sup-start-new">بدء محادثة جديدة</button>
              </div>`
            : renderComposerHtml("اكتب ردك للدعم الفني…")
        }
      `;

      bodyEl.querySelector("#sp-sup-back-list")?.addEventListener("click", () => {
        state.activeTicketId = null;
        state.statusNotice = "";
        render();
      });

      bodyEl.querySelector("#sp-sup-start-new")?.addEventListener("click", () => {
        state.activeTicketId = null;
        state.statusNotice = "";
        state.tab = "issues";
        render();
      });

      if (!isClosed) {
        attachComposerHandler(bodyEl, {
          issueCategory: activeTicket.issue_category,
          ticketId: activeTicket.id,
        });
      }
      scrollMessagesToBottom();
      return;
    }

    // Case 3: Conversations Overview inside "الدردشة" tab (open chats + stacked "المحادثة انتهت" rectangles)
    const openTickets = state.tickets.filter((t) => t.status !== "closed");
    const closedTickets = state.tickets.filter((t) => t.status === "closed");

    if (!openTickets.length && !closedTickets.length) {
      bodyEl.innerHTML = `
        <div class="sp-sup-scroll" id="sp-sup-scroll">
          <div class="sp-sup-empty">
            <p>لا توجد محادثات دعم فني حتى الآن. اضغط على «اختيار المشكلة» لبدء محادثة فورية.</p>
            <button type="button" class="sp-sup-new-btn" id="sp-sup-go-issues">اختيار المشكلة الآن</button>
          </div>
        </div>
      `;
      bodyEl.querySelector("#sp-sup-go-issues")?.addEventListener("click", () => {
        state.tab = "issues";
        render();
      });
      return;
    }

    bodyEl.innerHTML = `
      <div class="sp-sup-scroll" id="sp-sup-scroll">
        ${
          state.statusNotice
            ? `<p class="sp-sup-live-notice ${state.statusNoticeType === "ended" ? "sp-sup-live-notice--ended" : ""}">${escapeHtml(state.statusNotice)}</p>`
            : ""
        }

        ${openTickets
          .map((t) => {
            const msgs = t.messages || [];
            const lastMsg = msgs[msgs.length - 1];
            const statusText = t.status === "answered" ? "رد جديد من الدعم الفني" : "محادثة جارية";
            return `
              <button type="button" class="sp-sup-ticket-rect sp-sup-ticket-rect--active" data-open-ticket="${escapeHtml(t.id)}">
                <div class="sp-sup-ticket-rect__top">
                  <h3 class="sp-sup-ticket-rect__title">${escapeHtml(statusText)}</h3>
                  <span class="sp-sup-ticket-rect__date">${escapeHtml(formatTimeAr(t.last_message_at || t.created_at))}</span>
                </div>
                <p class="sp-sup-ticket-rect__cat">${escapeHtml(t.issue_category)}</p>
                ${lastMsg ? `<p class="sp-sup-ticket-rect__preview">${escapeHtml(lastMsg.body)}</p>` : ""}
              </button>
            `;
          })
          .join("")}

        ${closedTickets
          .map((t) => {
            const msgs = t.messages || [];
            const lastMsg = msgs[msgs.length - 1];
            return `
              <button type="button" class="sp-sup-ticket-rect sp-sup-ticket-rect--ended" data-open-ticket="${escapeHtml(t.id)}">
                <div class="sp-sup-ticket-rect__top">
                  <h3 class="sp-sup-ticket-rect__title">المحادثة انتهت</h3>
                  <span class="sp-sup-ticket-rect__date">${escapeHtml(formatTimeAr(t.closed_at || t.last_message_at))}</span>
                </div>
                <p class="sp-sup-ticket-rect__cat">${escapeHtml(t.issue_category)}</p>
                ${lastMsg ? `<p class="sp-sup-ticket-rect__preview">${escapeHtml(lastMsg.body)}</p>` : ""}
              </button>
            `;
          })
          .join("")}
      </div>
    `;

    bodyEl.querySelectorAll("[data-open-ticket]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeTicketId = btn.getAttribute("data-open-ticket");
        state.statusNotice = "";
        render();
        const t = getTicketById(state.activeTicketId);
        if (t && t.status !== "closed") focusComposer();
      });
    });
  }

  function render() {
    ensureDom();
    updateUnreadAndBadges();

    const issuesTabBtn = document.getElementById("sp-sup-tab-issues");
    const chatTabBtn = document.getElementById("sp-sup-tab-chat");
    if (issuesTabBtn) issuesTabBtn.classList.toggle("is-active", state.tab === "issues");
    if (chatTabBtn) chatTabBtn.classList.toggle("is-active", state.tab === "chat");

    const bodyEl = document.getElementById("sp-sup-body");
    if (!bodyEl) return;

    if (state.tab === "issues") {
      renderIssuesTab(bodyEl);
    } else {
      renderChatTab(bodyEl);
    }
  }

  async function loadTickets({ silent = false } = {}) {
    if (!supa?.isConfigured?.() || !supa.supportListMyTickets) return;
    if (!silent) state.loading = true;
    try {
      const nextTickets = await supa.supportListMyTickets();
      const prevStatuses = state.lastTicketStatuses;
      const nextStatuses = new Map();
      let closedActiveId = null;

      for (const t of nextTickets) {
        nextStatuses.set(t.id, t.status);
        const prev = prevStatuses.get(t.id);
        if (prev && prev !== "closed" && t.status === "closed") {
          if (state.activeTicketId === t.id) {
            closedActiveId = t.id;
          }
        }
      }

      state.tickets = nextTickets;
      state.lastTicketStatuses = nextStatuses;

      if (closedActiveId) {
        // Immediately reflect ended conversation inside the "الدردشة" tab as a new "المحادثة انتهت" rectangle
        state.activeTicketId = null;
        state.draftIssue = "";
        state.tab = "chat";
        state.statusNotice = "تم إنهاء المحادثة من قِبل الدعم الفني.";
        state.statusNoticeType = "ended";
      }

      if (state.open) {
        render();
      } else {
        updateUnreadAndBadges();
      }
    } catch {
      // Migration 09_support_chat.sql may not be applied yet; fail silently in widget
    } finally {
      state.loading = false;
    }
  }

  function syncPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
    const hasActive = state.tickets.some((t) => t.status !== "closed");
    if (state.open || hasActive) {
      state.pollTimer = setInterval(() => {
        if (!document.hidden) {
          loadTickets({ silent: true });
        }
      }, 3500);
    }
  }

  function setupRealtime() {
    const client = supa?.getClient ? supa.getClient() : null;
    if (!client) return;
    const authUser = window.SpotlyAuth?.getState?.()?.user?.id || null;
    if (state.realtimeChannel && state.userId === authUser) return;

    if (state.realtimeChannel) {
      try {
        client.removeChannel(state.realtimeChannel);
      } catch {}
      state.realtimeChannel = null;
    }
    state.userId = authUser;
    if (!authUser) return;

    state.realtimeChannel = client
      .channel(`sp-support-user-${authUser}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "support_tickets", filter: `user_id=eq.${authUser}` },
        () => {
          loadTickets({ silent: true });
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "support_messages" },
        () => {
          loadTickets({ silent: true });
        },
      )
      .subscribe();
  }

  async function openPanel() {
    ensureDom();
    state.open = true;
    panelEl.hidden = false;
    document.getElementById("sp-sup-launcher-btn")?.setAttribute("aria-expanded", "true");

    await loadTickets({ silent: true });
    // If there is an active non-closed ticket and user didn't explicitly pick an issue, show that chat
    if (!state.draftIssue) {
      const ongoing = state.tickets.find((t) => t.status !== "closed");
      if (ongoing) {
        state.tab = "chat";
        state.activeTicketId = ongoing.id;
      } else {
        state.tab = "issues";
        state.activeTicketId = null;
      }
    }
    render();
    syncPolling();
  }

  function closePanel() {
    if (!panelEl) return;
    state.open = false;
    panelEl.hidden = true;
    document.getElementById("sp-sup-launcher-btn")?.setAttribute("aria-expanded", "false");
    syncPolling();
  }

  async function init() {
    ensureDom();
    await loadTickets({ silent: true });
    setupRealtime();
    syncPolling();

    window.SpotlyAuth?.onAuthStateChange?.(() => {
      setupRealtime();
      loadTickets({ silent: true });
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && (state.open || state.tickets.some((t) => t.status !== "closed"))) {
        loadTickets({ silent: true });
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
