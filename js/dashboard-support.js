/* ===== SPOTLY — Admin Dashboard: Live Support Chat Inbox ===== */
(() => {
  const supa = window.SpotlySupabase;
  const escapeHtml = supa?.escapeHtml || ((v) => String(v ?? ""));
  const sanitizeUrl = supa?.sanitizeUrl || ((u) => String(u || ""));
  const OFFICIAL_AVATAR =
    supa?.OFFICIAL_ADMIN_AVATAR || "/assets/aistudio/WhatsApp_Image_2026-12-28_at_2.50.11_PM_7ccceb57.jpeg";
  const byId = (id) => document.getElementById(id);

  let tickets = [];
  let ticketsDigest = "";
  let schemaMissing = false;
  let toastTimer = null;
  let realtimeChannel = null;
  let pollTimer = null;
  const draftReplies = new Map();

  function showToast(msg) {
    const el = byId("dash-toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 3500);
  }

  function formatDateAr(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "—";
    try {
      return new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
    } catch {
      return new Date(ms).toLocaleString("ar-EG");
    }
  }

  function getTicketsDigest(list) {
    if (!Array.isArray(list) || !list.length) return "";
    return list
      .map((t) => {
        const msgs = Array.isArray(t.messages) ? t.messages : [];
        const lastMsg = msgs[msgs.length - 1];
        return `${t.id}:${t.status}:${msgs.length}:${lastMsg?.id || ""}:${t.closed_at || ""}`;
      })
      .join("|");
  }

  function renderThreadMessagesHtml(t, avatarUrl) {
    const msgs = Array.isArray(t.messages) ? t.messages : [];
    return msgs
      .map((m) => {
        const isSupport = m.sender_role === "support";
        const senderText = isSupport
          ? `${m.sender_name || "فريق الدعم"}${m.sender_username ? ` (@${m.sender_username})` : ""}`
          : m.sender_name || t.sender_name || "المستخدم";
        return `
          <div class="dash-sup-msg ${isSupport ? "dash-sup-msg--support" : "dash-sup-msg--user"}">
            <div class="dash-sup-msg__meta">
              ${
                isSupport
                  ? `<img class="dash-sup-msg__avatar" src="${escapeHtml(avatarUrl)}" alt="" width="18" height="18" />`
                  : ""
              }
              <span>${escapeHtml(senderText)}</span>
            </div>
            <p class="dash-sup-msg__text">${escapeHtml(m.body)}</p>
            <span class="dash-sup-msg__time">${escapeHtml(formatDateAr(m.created_at))}</span>
          </div>
        `;
      })
      .join("");
  }

  function getSupportTicketTimeMs(ticket) {
    const candidates = [ticket?.last_message_at, ticket?.updated_at, ticket?.created_at];
    for (const raw of candidates) {
      const ms = Date.parse(raw || "");
      if (Number.isFinite(ms)) return ms;
    }
    const msgs = Array.isArray(ticket?.messages) ? ticket.messages : [];
    const lastMsg = msgs[msgs.length - 1];
    const msgMs = Date.parse(lastMsg?.created_at || "");
    return Number.isFinite(msgMs) ? msgMs : 0;
  }

  function sortSupportTickets(list, sortOrder = "desc") {
    const dir = sortOrder === "asc" ? 1 : -1;
    return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
      const diff = getSupportTicketTimeMs(a) - getSupportTicketTimeMs(b);
      if (diff !== 0) return diff * dir;
      return String(a?.id ?? "").localeCompare(String(b?.id ?? "")) * dir;
    });
  }

  window.SpotlySupportHelpers = {
    getSupportTicketTimeMs,
    sortSupportTickets,
  };

  function getFilteredTickets() {
    const statusFilter = byId("support-status-filter")?.value || "active";
    const sortOrder = byId("support-sort-order")?.value === "asc" ? "asc" : "desc";
    const query = byId("support-search")?.value?.trim().toLowerCase() || "";

    const filtered = tickets.filter((t) => {
      if (statusFilter === "active" && t.status === "closed") return false;
      if (statusFilter === "open" && t.status !== "open") return false;
      if (statusFilter === "closed" && t.status !== "closed") return false;

      if (!query) return true;
      const msgs = Array.isArray(t.messages) ? t.messages : [];
      const hay = [
        t.sender_name,
        t.sender_username,
        t.sender_email,
        t.issue_category,
        ...msgs.map((m) => m.body),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(query);
    });

    return sortSupportTickets(filtered, sortOrder);
  }

  function saveActiveDrafts() {
    const listEl = byId("support-tickets-list");
    if (!listEl) return;
    listEl.querySelectorAll("[data-support-reply-form]").forEach((form) => {
      const id = form.getAttribute("data-support-reply-form");
      const ta = form.querySelector('textarea[name="reply"]');
      if (id && ta) {
        draftReplies.set(id, ta.value);
      }
    });
  }

  function updateThreadsInPlaceIfSafe(filtered, avatarUrl) {
    const listEl = byId("support-tickets-list");
    if (!listEl) return false;
    const activeEl = document.activeElement;
    const activeForm = activeEl?.closest?.("[data-support-reply-form]");
    if (!activeForm) return false;

    const focusedTicketId = activeForm.getAttribute("data-support-reply-form");
    const focusedTicket = filtered.find((t) => t.id === focusedTicketId);
    // Only skip full rebuild if the ticket being replied to is still open in the filtered view
    if (!focusedTicket || focusedTicket.status === "closed") return false;

    // Update each existing card's message thread in place without touching any focused textarea
    for (const t of filtered) {
      const card = listEl.querySelector(`[data-ticket-card="${CSS.escape(t.id)}"]`);
      if (!card) continue;
      const thread = card.querySelector(".dash-sup-thread");
      if (thread) {
        const atBottom = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 30;
        thread.innerHTML = renderThreadMessagesHtml(t, avatarUrl);
        if (atBottom) thread.scrollTop = thread.scrollHeight;
      }
      card.classList.toggle("dash-card--alert", t.status === "open");
    }
    return true;
  }

  function renderTickets({ preserveFocus = false } = {}) {
    const missingEl = byId("support-schema-missing");
    const contentEl = byId("support-content");
    const listEl = byId("support-tickets-list");
    const badgeEl = byId("badge-support");

    if (missingEl) missingEl.hidden = !schemaMissing;
    if (contentEl) contentEl.hidden = schemaMissing;
    if (schemaMissing || !listEl) return;

    const openOrActiveCount = tickets.filter((t) => t.status === "open").length;
    if (badgeEl) badgeEl.textContent = String(openOrActiveCount);

    const filtered = getFilteredTickets();
    const avatarUrl = sanitizeUrl(OFFICIAL_AVATAR) || OFFICIAL_AVATAR;

    if (preserveFocus && updateThreadsInPlaceIfSafe(filtered, avatarUrl)) {
      return;
    }

    saveActiveDrafts();

    if (!filtered.length) {
      listEl.innerHTML = `<div class="dash-empty">لا توجد محادثات دعم فني مطابقة للتصفية الحالية.</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((t) => {
        const isOpen = t.status === "open";
        const isClosed = t.status === "closed";
        const statusMeta =
          t.status === "open"
            ? { label: "بانتظار الرد", cls: "dash-pill--pink" }
            : t.status === "answered"
              ? { label: "تم الرد — جارية", cls: "dash-pill--cyan" }
              : { label: "المحادثة انتهت", cls: "dash-pill--navy" };

        const profileLink = t.user_id ? `profile.html?user=${encodeURIComponent(t.user_id)}` : "";
        const savedDraft = draftReplies.get(t.id) || "";

        return `
          <article class="dash-card ${isOpen ? "dash-card--alert" : ""}" data-ticket-card="${escapeHtml(t.id)}">
            <div class="dash-card__head">
              <div>
                <h2 class="dash-card__title">${escapeHtml(t.sender_name || "مستخدم Spotly")}</h2>
                <p class="dash-card__sub">
                  ${t.sender_username ? `<span dir="ltr">@${escapeHtml(t.sender_username)}</span> · ` : ""}
                  ${t.sender_email ? `<span dir="ltr">${escapeHtml(t.sender_email)}</span> · ` : ""}
                  بدأت: ${escapeHtml(formatDateAr(t.created_at))}
                  ${t.closed_at ? ` · أُغلقت: ${escapeHtml(formatDateAr(t.closed_at))}` : ""}
                </p>
              </div>
              <div class="dash-pill-row">
                <span class="dash-pill dash-pill--yellow">${escapeHtml(t.issue_category)}</span>
                <span class="dash-pill ${statusMeta.cls}">${escapeHtml(statusMeta.label)}</span>
              </div>
            </div>

            <div class="dash-sup-thread">
              ${renderThreadMessagesHtml(t, avatarUrl)}
            </div>

            ${
              !isClosed
                ? `
                  <form class="dash-sup-reply-form" data-support-reply-form="${escapeHtml(t.id)}">
                    <textarea
                      name="reply"
                      maxlength="2000"
                      autocomplete="off"
                      placeholder="اكتب ردك للمستخدم هنا…"
                      required>${escapeHtml(savedDraft)}</textarea>
                    <button type="submit" class="dash-btn dash-btn--cyan">إرسال الرد</button>
                  </form>
                `
                : ""
            }

            <div class="dash-card__actions">
              ${
                profileLink
                  ? `<a class="dash-btn dash-btn--outline" href="${escapeHtml(profileLink)}" target="_blank" rel="noopener noreferrer">عرض بروفايل المستخدم</a>`
                  : ""
              }
              ${
                !isClosed
                  ? `<button type="button" class="dash-btn dash-btn--danger" data-close-ticket="${escapeHtml(t.id)}">إنهاء المحادثة</button>`
                  : ""
              }
              <button
                type="button"
                class="dash-btn dash-btn--ghost-dark"
                data-admin-delete-ticket="${escapeHtml(t.id)}"
                aria-label="حذف المحادثة"
                title="حذف المحادثة">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16" aria-hidden="true">
                  <path d="M3 6h18"/>
                  <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/>
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                </svg>
                <span>حذف</span>
              </button>
            </div>
          </article>
        `;
      })
      .join("");
  }

  async function loadSupportTickets({ silent = false, forceRender = false } = {}) {
    if (!supa?.adminListSupportTickets) return;
    schemaMissing = false;
    try {
      const nextTickets = await supa.adminListSupportTickets("all");
      const nextDigest = getTicketsDigest(nextTickets);
      const changed = nextDigest !== ticketsDigest;
      tickets = nextTickets;
      ticketsDigest = nextDigest;

      if (changed || forceRender) {
        renderTickets({ preserveFocus: silent && !forceRender });
      }
    } catch (err) {
      const msg = String(err?.message || "");
      if (/admin_list_support_tickets|support_tickets|PGRST202|does not exist/i.test(msg)) {
        schemaMissing = true;
        tickets = [];
        ticketsDigest = "";
        renderTickets();
      } else if (!silent) {
        showToast(msg || "تعذر تحميل رسائل الدعم الفني.");
      }
    }
  }

  function setupRealtimeAndPolling() {
    const client = supa?.getClient ? supa.getClient() : null;
    if (client && !realtimeChannel) {
      realtimeChannel = client
        .channel("dash-support-live")
        .on("postgres_changes", { event: "*", schema: "public", table: "support_tickets" }, () => {
          loadSupportTickets({ silent: true });
        })
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "support_messages" }, () => {
          loadSupportTickets({ silent: true });
        })
        .subscribe();
    }

    if (!pollTimer) {
      pollTimer = setInterval(() => {
        if (!document.hidden) {
          loadSupportTickets({ silent: true });
        }
      }, 5000);
    }
  }

  /* ---------- Events ---------- */
  byId("support-status-filter")?.addEventListener("change", () => renderTickets({ preserveFocus: false }));
  byId("support-sort-order")?.addEventListener("change", () => renderTickets({ preserveFocus: false }));
  byId("support-search")?.addEventListener("input", () => renderTickets({ preserveFocus: false }));

  byId("support-tickets-list")?.addEventListener("input", (e) => {
    const ta = e.target.closest('textarea[name="reply"]');
    if (!ta) return;
    const form = ta.closest("[data-support-reply-form]");
    const id = form?.getAttribute("data-support-reply-form");
    if (id) draftReplies.set(id, ta.value);
  });

  byId("support-tickets-list")?.addEventListener("submit", async (e) => {
    const form = e.target.closest("[data-support-reply-form]");
    if (!form) return;
    e.preventDefault();

    const ticketId = form.getAttribute("data-support-reply-form");
    const textarea = form.querySelector('textarea[name="reply"]');
    const btn = form.querySelector('button[type="submit"]');
    const text = textarea?.value?.trim() || "";
    if (!text) return;

    if (btn) {
      btn.disabled = true;
      btn.textContent = "جاري الإرسال…";
    }
    try {
      const res = await supa.adminReplySupportTicket(ticketId, text);
      if (res && res.ok === false) {
        throw new Error(res.message || "تعذر إرسال الرد.");
      }
      draftReplies.delete(ticketId);
      if (textarea) textarea.value = "";
      showToast("تم إرسال الرد للمستخدم.");
      await loadSupportTickets({ forceRender: true });
    } catch (err) {
      showToast(err?.message || "تعذر إرسال الرد.");
      if (btn) {
        btn.disabled = false;
        btn.textContent = "إرسال الرد";
      }
    }
  });

  byId("support-tickets-list")?.addEventListener("click", async (e) => {
    const closeBtn = e.target.closest("[data-close-ticket]");
    if (closeBtn) {
      const ticketId = closeBtn.getAttribute("data-close-ticket");
      closeBtn.disabled = true;
      closeBtn.textContent = "جاري الإنهاء…";

      try {
        const res = await supa.adminCloseSupportTicket(ticketId);
        if (res && res.ok === false) {
          throw new Error(res.message || "تعذر إنهاء المحادثة.");
        }
        draftReplies.delete(ticketId);
        showToast(res?.message || "تم إنهاء المحادثة وتحديث الدعم الفني.");
        await loadSupportTickets({ forceRender: true });
      } catch (err) {
        showToast(err?.message || "تعذر إنهاء المحادثة.");
        closeBtn.disabled = false;
        closeBtn.textContent = "إنهاء المحادثة";
      }
      return;
    }

    const delBtn = e.target.closest("[data-admin-delete-ticket]");
    if (!delBtn) return;
    const ticketId = delBtn.getAttribute("data-admin-delete-ticket");
    if (!ticketId) return;

    if (delBtn.getAttribute("data-confirm") !== "1") {
      delBtn.setAttribute("data-confirm", "1");
      delBtn.classList.remove("dash-btn--ghost-dark");
      delBtn.classList.add("dash-btn--danger");
      const label = delBtn.querySelector("span");
      if (label) label.textContent = "تأكيد الحذف؟";
      setTimeout(() => {
        if (delBtn.isConnected && delBtn.getAttribute("data-confirm") === "1") {
          delBtn.removeAttribute("data-confirm");
          delBtn.classList.remove("dash-btn--danger");
          delBtn.classList.add("dash-btn--ghost-dark");
          if (label) label.textContent = "حذف";
        }
      }, 3500);
      return;
    }

    delBtn.disabled = true;
    const label = delBtn.querySelector("span");
    if (label) label.textContent = "جاري الحذف…";
    try {
      const res = await supa.adminDeleteSupportTicket(ticketId);
      if (res && res.ok === false) {
        throw new Error(res.message || "تعذر حذف المحادثة.");
      }
      draftReplies.delete(ticketId);
      showToast(res?.message || "تم حذف المحادثة.");
      await loadSupportTickets({ forceRender: true });
    } catch (err) {
      showToast(err?.message || "تعذر حذف المحادثة.");
      delBtn.disabled = false;
      if (label) label.textContent = "حذف";
    }
  });

  document.addEventListener("spotly:admin-ready", () => {
    loadSupportTickets({ forceRender: true });
    setupRealtimeAndPolling();
  });
  document.addEventListener("spotly:admin-refresh", () => loadSupportTickets({ forceRender: true }));
  document.addEventListener("spotly:tab-change", (e) => {
    if (e.detail?.tab === "support") {
      loadSupportTickets({ silent: true, forceRender: true });
    }
  });
})();
