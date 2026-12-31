/* ===== SPOTLY — Admin Dashboard Push Notifications Management ===== */
(() => {
  const byId = (id) => document.getElementById(id);
  const supa = window.SpotlySupabase;

  const esc = (v) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const CATEGORY_LABELS = {
    weekly: "أسبوعي",
    cafes: "كافيهات",
    restaurants: "مطاعم",
    planning: "تخطيط",
    add_place: "إضافة مكان",
    solo: "خروجة لوحدك",
    comeback: "عودة للموقع",
    monthly: "ملخص شهري",
    custom: "مخصص",
    test: "تجريبي",
  };

  const TARGET_OPTIONS = [
    { value: "outing.html", label: "صفحة اكتشاف الخروجات (outing.html)" },
    { value: "outing.html?category=cafe", label: "الكافيهات (outing.html?category=cafe)" },
    { value: "outing.html?category=restaurant", label: "المطاعم (outing.html?category=restaurant)" },
    { value: "outing.html?category=cinema", label: "السينمات (outing.html?category=cinema)" },
    { value: "outing.html?category=park", label: "الحدائق (outing.html?category=park)" },
    { value: "outing.html?category=entertainment", label: "الأماكن الترفيهية" },
    { value: "outing.html?category=mall", label: "المولات والتسوق" },
    { value: "profile.html?tab=memories&recap=monthly", label: "ملخص خروجات الشهر (profile.html?tab=memories&recap=monthly)" },
    { value: "profile.html?tab=premium", label: "باقة بريميوم قريبًا" },
    { value: "add.html", label: "صفحة إضافة مكان (add.html)" },
    { value: "track.html", label: "صفحة متابعة طلب (track.html)" },
    { value: "index.html", label: "الصفحة الرئيسية (index.html)" },
  ];

  const CAMPAIGN_STATUS = {
    pending: { label: "مجدول", cls: "dash-pill--yellow" },
    processing: { label: "جاري الإرسال", cls: "dash-pill--cyan" },
    sent: { label: "تم قبول الإرسال", cls: "dash-pill--cyan" },
    cancelled: { label: "ملغى", cls: "dash-pill--navy" },
    expired: { label: "منتهي الصلاحية", cls: "dash-pill--navy" },
    failed: { label: "فشل", cls: "dash-pill--pink" },
  };

  const state = {
    loaded: false,
    schemaMissing: false,
    overview: {},
    settings: null,
    templates: [],
    campaigns: [],
  };

  function toast(msg) {
    const el = byId("dash-toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    setTimeout(() => { el.hidden = true; }, 3800);
  }

  function formatDateAr(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "—";
    try {
      return new Intl.DateTimeFormat("ar-EG", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Africa/Cairo",
      }).format(new Date(ms));
    } catch {
      return new Date(ms).toLocaleString("ar-EG");
    }
  }

  function pad2(n) {
    return String(Number(n) || 0).padStart(2, "0");
  }

  function updatePreview() {
    const title = byId("pn-title")?.value?.trim() || "Spotly";
    const body = byId("pn-body")?.value?.trim() || "اكتب نص الإشعار عشان تشوف معاينته هنا…";
    const target = byId("pn-target")?.value || "outing.html";
    if (byId("pn-preview-title")) byId("pn-preview-title").textContent = title;
    if (byId("pn-preview-body")) byId("pn-preview-body").textContent = body;
    if (byId("pn-preview-url")) byId("pn-preview-url").textContent = `/${target}`;
  }

  async function getFreshAccessToken(forceRefresh = false) {
    const client = supa.getClient();
    if (!client) return null;
    if (forceRefresh) {
      const { data, error } = await client.auth.refreshSession();
      if (!error && data?.session?.access_token) {
        return data.session.access_token;
      }
    }
    const session = await supa.getSession();
    if (!session?.access_token) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (session.expires_at && session.expires_at - nowSec < 60) {
      const { data, error } = await client.auth.refreshSession();
      if (!error && data?.session?.access_token) {
        return data.session.access_token;
      }
    }
    return session.access_token;
  }

  async function callSendPushEdge(payload) {
    const cfg = supa.getConfig();
    let token = await getFreshAccessToken(false);
    if (!token) throw new Error("يجب تسجيل دخول الأدمن أولًا.");

    const sendReq = async (accessToken) =>
      fetch(`${cfg.url}/functions/v1/send-push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
          apikey: cfg.anonKey,
        },
        body: JSON.stringify(payload),
      });

    let res = await sendReq(token);
    if (res.status === 401) {
      const refreshedToken = await getFreshAccessToken(true);
      if (refreshedToken && refreshedToken !== token) {
        res = await sendReq(refreshedToken);
      }
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || `تعذر الاتصال بدالة الإرسال (HTTP ${res.status}). تأكد من نشر send-push Edge Function.`);
    }
    return data;
  }

  function renderMissingSchemaNotice() {
    const notice = byId("push-schema-missing");
    const content = byId("push-content");
    if (notice) notice.hidden = !state.schemaMissing;
    if (content) content.hidden = state.schemaMissing;
  }

  function renderOverview() {
    const o = state.overview || {};
    if (byId("pkpi-active")) byId("pkpi-active").textContent = String(o.active_subscriptions ?? 0);
    if (byId("pkpi-accepted")) byId("pkpi-accepted").textContent = String(o.accepted_count ?? 0);
    if (byId("pkpi-clicks")) byId("pkpi-clicks").textContent = String(o.click_count ?? 0);
    if (byId("pkpi-scheduled")) byId("pkpi-scheduled").textContent = String(o.scheduled_count ?? 0);
    if (byId("badge-push")) byId("badge-push").textContent = String(o.scheduled_count ?? 0);
    if (byId("pn-broadcast-status")) {
      const n = Number(o.active_subscriptions ?? 0);
      byId("pn-broadcast-status").textContent =
        n > 0
          ? `سيصل الإشعار مباشرة إلى كل الأجهزة التي اشتركت من الموقع (${n} جهاز نشط حاليًا)`
          : "لا توجد أجهزة مشتركة بعد. عند موافقة أي زائر من جرس الإشعارات في الموقع سيظهر هنا.";
    }
  }

  function formatHourAr(h) {
    const hour = ((Number(h) || 0) % 24 + 24) % 24;
    if (hour === 0) return "12:00 منتصف الليل";
    if (hour === 12) return "12:00 ظهرًا";
    return hour < 12 ? `${hour}:00 ص` : `${hour - 12}:00 م`;
  }

  function updateQuietHoursHint() {
    const hint = byId("ps-quiet-hint");
    if (!hint) return;
    const start = Number(byId("ps-quiet-start")?.value);
    const end = Number(byId("ps-quiet-end")?.value);
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      hint.textContent = "";
      return;
    }
    if (start === end) {
      hint.style.color = "#4f5c82";
      hint.textContent = "ساعات الهدوء معطلة (نفس الساعة).";
      return;
    }
    const coversDaytime =
      (start < end && start <= 14 && end >= 17) ||
      (start > end && (start <= 14 || end >= 17));
    hint.style.color = coversDaytime ? "#c2186a" : "#4f5c82";
    hint.textContent = coversDaytime
      ? `تنبيه: سيتم إيقاف الإرسال من ${formatHourAr(start)} حتى ${formatHourAr(end)} (يشمل أوقات الخروجات بالنهار/المساء!)`
      : `لن يُرسل أي إشعار من ${formatHourAr(start)} حتى ${formatHourAr(end)}.`;
  }

  function cleanVapidPublicKey(raw) {
    return String(raw || "")
      .replace(/^VAPID_PUBLIC_KEY=/i, "")
      .replace(/\s+/g, "");
  }

  function isValidVapidPublicKey(key) {
    if (!key) return true;
    if (!/^[A-Za-z0-9_-]{86,90}$/.test(key)) return false;
    try {
      const padded = key.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(key.length / 4) * 4, "=");
      const bin = window.atob(padded);
      return bin.length === 65 && bin.charCodeAt(0) === 4;
    } catch {
      return false;
    }
  }

  function renderSettings() {
    const s = state.settings;
    if (!s) return;
    byId("ps-weekly-enabled").checked = Boolean(s.weekly_enabled);
    byId("ps-max-per-week").value = String(s.max_per_week ?? 2);
    byId("ps-quiet-start").value = String(s.quiet_start_hour ?? 2);
    byId("ps-quiet-end").value = String(s.quiet_end_hour ?? 12);
    updateQuietHoursHint();
    byId("ps-inactivity-enabled").checked = Boolean(s.inactivity_enabled);
    byId("ps-inactivity-days").value = String(s.inactivity_days ?? 10);
    byId("ps-vapid-public").value = s.vapid_public_key || "";

    byId("ps-thu-enabled").checked = Boolean(s.thursday_enabled);
    byId("ps-thu-h").value = pad2(s.thursday_hour ?? 15);
    byId("ps-thu-m").value = pad2(s.thursday_minute ?? 0);

    byId("ps-fri-enabled").checked = Boolean(s.friday_enabled);
    byId("ps-fri-h").value = pad2(s.friday_hour ?? 14);
    byId("ps-fri-m").value = pad2(s.friday_minute ?? 0);

    byId("ps-sat-enabled").checked = Boolean(s.saturday_enabled);
    byId("ps-sat-h").value = pad2(s.saturday_hour ?? 14);
    byId("ps-sat-m").value = pad2(s.saturday_minute ?? 0);

    byId("ps-sun-enabled").checked = Boolean(s.weekstart_enabled);
    byId("ps-sun-h").value = pad2(s.weekstart_hour ?? 12);
    byId("ps-sun-m").value = pad2(s.weekstart_minute ?? 0);
  }

  function renderTemplatePicker() {
    const sel = byId("pn-template-picker");
    if (!sel) return;
    sel.innerHTML =
      `<option value="">— اختر قالبًا جاهزًا (اختياري) —</option>` +
      state.templates
        .filter((t) => t.is_enabled)
        .map((t) => `<option value="${esc(t.id)}">${esc(t.label)} — ${esc(t.body.slice(0, 40))}…</option>`)
        .join("");
  }

  function renderTemplates() {
    const list = byId("push-templates-list");
    if (!list) return;
    if (!state.templates.length) {
      list.innerHTML = `<div class="dash-empty">لا توجد قوالب إشعارات بعد.</div>`;
      return;
    }
    list.innerHTML = state.templates
      .map(
        (t) => `
      <article class="push-item ${t.is_enabled ? "" : "is-disabled"}">
        <div class="push-item__main">
          <p class="push-item__title">
            <span>${esc(t.label)}</span>
            <span class="dash-pill ${t.is_enabled ? "dash-pill--cyan" : "dash-pill--navy"}">${t.is_enabled ? "مفعّل" : "معطّل"}</span>
            <span class="dash-pill dash-pill--yellow">${esc(CATEGORY_LABELS[t.category] || t.category)}</span>
          </p>
          <p class="push-item__body"><strong>${esc(t.title)}:</strong> ${esc(t.body)}</p>
          <p class="push-item__meta">
            <span dir="ltr">/${esc(t.target_url)}</span>
            ${t.requires_new_places ? "<span>• يُرسل تلقائيًا فقط عند وجود أماكن جديدة حقيقية</span>" : ""}
          </p>
        </div>
        <div class="push-item__actions">
          <button type="button" class="dash-btn dash-btn--cyan" data-tpl-use="${esc(t.id)}">استخدام</button>
          <button type="button" class="dash-btn dash-btn--ghost-dark" data-tpl-edit="${esc(t.id)}">تعديل</button>
          <button type="button" class="dash-btn ${t.is_enabled ? "dash-btn--ghost-dark" : "dash-btn--primary"}" data-tpl-toggle="${esc(t.id)}" data-enabled="${t.is_enabled ? "1" : "0"}">
            ${t.is_enabled ? "تعطيل" : "تفعيل"}
          </button>
          ${t.is_system ? "" : `<button type="button" class="dash-btn dash-btn--danger" data-tpl-delete="${esc(t.id)}">حذف</button>`}
        </div>
      </article>`,
      )
      .join("");
  }

  function renderCampaigns() {
    const scheduledWrap = byId("push-scheduled-list");
    const historyWrap = byId("push-history-list");
    if (!scheduledWrap || !historyWrap) return;

    const scheduled = state.campaigns.filter((c) => c.status === "pending");
    const history = state.campaigns.filter((c) => c.status !== "pending");

    scheduledWrap.innerHTML = scheduled.length
      ? scheduled
          .map(
            (c) => `
        <article class="push-item">
          <div class="push-item__main">
            <p class="push-item__title">
              <span>${esc(c.title)}</span>
              <span class="dash-pill dash-pill--yellow">مجدول</span>
            </p>
            <p class="push-item__body">${esc(c.body)}</p>
            <p class="push-item__meta">
              <span>الموعد: ${esc(formatDateAr(c.scheduled_for))}</span>
              <span dir="ltr">/${esc(c.target_url)}</span>
            </p>
          </div>
          <div class="push-item__actions">
            <button type="button" class="dash-btn dash-btn--cyan" data-camp-send="${esc(c.id)}">إرسال الآن</button>
            <button type="button" class="dash-btn dash-btn--danger" data-camp-cancel="${esc(c.id)}">إلغاء</button>
          </div>
        </article>`,
          )
          .join("")
      : `<div class="dash-empty">لا توجد إشعارات مجدولة قيد الانتظار حاليًا.</div>`;

    historyWrap.innerHTML = history.length
      ? history
          .map((c) => {
            const st = CAMPAIGN_STATUS[c.status] || { label: c.status, cls: "dash-pill--navy" };
            return `
        <article class="push-item">
          <div class="push-item__main">
            <p class="push-item__title">
              <span>${esc(c.title)}</span>
              <span class="dash-pill ${st.cls}">${esc(st.label)}</span>
              <span class="dash-pill dash-pill--navy">${esc(CATEGORY_LABELS[c.category] || c.category)}</span>
            </p>
            <p class="push-item__body">${esc(c.body)}</p>
            <p class="push-item__meta">
              <span>${esc(formatDateAr(c.sent_at || c.created_at))}</span>
              <span>قبول Push: <strong>${c.accepted_count ?? 0}</strong></span>
              <span>فشل: <strong>${c.failed_count ?? 0}</strong></span>
              <span>منتهية مُنظّفة: <strong>${c.expired_cleaned_count ?? 0}</strong></span>
              <span>ضغطات مسجّلة: <strong>${c.click_count ?? 0}</strong></span>
            </p>
          </div>
        </article>`;
          })
          .join("")
      : `<div class="dash-empty">لا يوجد سجل إرسال بعد.</div>`;
  }

  async function loadAllPushData() {
    if (!supa?.isConfigured?.()) return;
    const client = supa.getClient();
    if (!client) return;

    try {
      const [ovRes, setRes, tplRes, campRes] = await Promise.all([
        client.rpc("admin_get_push_overview"),
        client.from("push_settings").select("*").eq("id", 1).maybeSingle(),
        client.from("push_templates").select("*").order("is_system", { ascending: false }).order("created_at", { ascending: true }),
        client.from("push_campaigns").select("*").order("created_at", { ascending: false }).limit(60),
      ]);

      if (ovRes.error && /does not exist|Could not find the function/i.test(ovRes.error.message || "")) {
        state.schemaMissing = true;
        renderMissingSchemaNotice();
        return;
      }
      if (ovRes.error) throw ovRes.error;

      state.schemaMissing = false;
      state.overview = ovRes.data || {};
      state.settings = setRes.data || null;
      state.templates = Array.isArray(tplRes.data) ? tplRes.data : [];
      state.campaigns = Array.isArray(campRes.data) ? campRes.data : [];
      state.loaded = true;

      renderMissingSchemaNotice();
      renderOverview();
      renderSettings();
      renderTemplatePicker();
      renderTemplates();
      renderCampaigns();
    } catch (err) {
      toast(err?.message || "تعذر تحميل بيانات الإشعارات.");
    }
  }

  function openTemplateEditor(tpl = null) {
    const targetSelectHtml = TARGET_OPTIONS.map(
      (o) => `<option value="${esc(o.value)}" ${tpl?.target_url === o.value ? "selected" : ""}>${esc(o.label)}</option>`,
    ).join("");
    const catSelectHtml = Object.entries(CATEGORY_LABELS)
      .filter(([k]) => k !== "test")
      .map(([k, label]) => `<option value="${esc(k)}" ${(tpl?.category || "custom") === k ? "selected" : ""}>${esc(label)}</option>`)
      .join("");

    const modalHtml = `
      <div class="dash-form" style="margin-top:8px;">
        <label class="push-field">
          <span>اسم القالب</span>
          <input id="tpl-edit-label" maxlength="60" value="${esc(tpl?.label || "")}" placeholder="مثال: خروجة الويك إند" />
        </label>
        <label class="push-field">
          <span>التصنيف</span>
          <select id="tpl-edit-category">${catSelectHtml}</select>
        </label>
        <label class="push-field">
          <span>عنوان الإشعار</span>
          <input id="tpl-edit-title" maxlength="80" value="${esc(tpl?.title || "Spotly")}" />
        </label>
        <label class="push-field">
          <span>نص الإشعار</span>
          <textarea id="tpl-edit-body" maxlength="260" placeholder="اكتب نص الإشعار بروح مصرية خفيفة…">${esc(tpl?.body || "")}</textarea>
        </label>
        <label class="push-field">
          <span>الصفحة التي يفتحها الإشعار</span>
          <select id="tpl-edit-url">${targetSelectHtml}</select>
        </label>
        <label class="push-switch-row">
          <input type="checkbox" id="tpl-edit-req-new" ${tpl?.requires_new_places ? "checked" : ""} />
          <span>يُرسل تلقائيًا فقط عند وجود أماكن جديدة حقيقية</span>
        </label>
      </div>
    `;

    // Reuse dashboard modal if exposed, otherwise prompt gracefully via inline panel
    const backdrop = byId("dash-modal");
    if (!backdrop) return;
    byId("dash-modal-title").textContent = tpl ? "تعديل قالب الإشعار" : "إضافة قالب إشعار جديد";
    byId("dash-modal-desc").textContent = "النصوص المحفوظة هنا متاحة للإرسال اليدوي والجدولة الأسبوعية.";
    byId("dash-modal-extra").innerHTML = modalHtml;
    const errEl = byId("dash-modal-error");
    errEl.hidden = true;
    const confirmBtn = byId("dash-modal-confirm");
    const cancelBtn = byId("dash-modal-cancel");
    const closeBtn = byId("dash-modal-close");
    confirmBtn.textContent = tpl ? "حفظ التعديل" : "إضافة القالب";
    confirmBtn.className = "dash-btn dash-btn--primary";
    confirmBtn.disabled = false;

    let activeTemplateModalCleanup = null;
    if (typeof window.__spotlyPushModalCleanup === "function") {
      window.__spotlyPushModalCleanup();
    }
    const cleanup = () => {
      confirmBtn.removeEventListener("click", onConfirm);
      cancelBtn.removeEventListener("click", onClose);
      closeBtn.removeEventListener("click", onClose);
      backdrop.removeEventListener("click", onBackdrop);
      document.removeEventListener("keydown", onKey);
      if (window.__spotlyPushModalCleanup === cleanup) {
        window.__spotlyPushModalCleanup = null;
      }
      activeTemplateModalCleanup = null;
    };
    activeTemplateModalCleanup = cleanup;
    window.__spotlyPushModalCleanup = cleanup;
    const onClose = () => {
      backdrop.hidden = true;
      if (activeTemplateModalCleanup) activeTemplateModalCleanup();
    };
    const onBackdrop = (e) => {
      if (e.target === backdrop) onClose();
    };
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    const onConfirm = async () => {
      const label = byId("tpl-edit-label").value.trim();
      const category = byId("tpl-edit-category").value;
      const title = byId("tpl-edit-title").value.trim();
      const body = byId("tpl-edit-body").value.trim();
      const targetUrl = byId("tpl-edit-url").value;
      const reqNew = byId("tpl-edit-req-new").checked;

      if (!label || !title || !body) {
        errEl.textContent = "اسم القالب والعنوان والنص حقول مطلوبة.";
        errEl.hidden = false;
        return;
      }

      confirmBtn.disabled = true;
      try {
        const client = supa.getClient();
        if (tpl) {
          const { error } = await client
            .from("push_templates")
            .update({
              label,
              category,
              title,
              body,
              target_url: targetUrl,
              requires_new_places: reqNew,
              updated_at: new Date().toISOString(),
            })
            .eq("id", tpl.id);
          if (error) throw error;
          toast("تم تحديث القالب بنجاح.");
        } else {
          const slug = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const { error } = await client.from("push_templates").insert({
            template_key: slug,
            label,
            category,
            title,
            body,
            target_url: targetUrl,
            requires_new_places: reqNew,
            is_enabled: true,
            is_system: false,
          });
          if (error) throw error;
          toast("تمت إضافة القالب الجديد.");
        }
        onClose();
        await loadAllPushData();
      } catch (err) {
        errEl.textContent = err?.message || "تعذر حفظ القالب.";
        errEl.hidden = false;
        confirmBtn.disabled = false;
      }
    };

    confirmBtn.addEventListener("click", onConfirm);
    cancelBtn.addEventListener("click", onClose);
    closeBtn.addEventListener("click", onClose);
    backdrop.addEventListener("click", onBackdrop);
    document.addEventListener("keydown", onKey);
    backdrop.hidden = false;
  }

  function wireEvents() {
    // Live preview inputs
    ["pn-title", "pn-body", "pn-target"].forEach((id) => {
      byId(id)?.addEventListener("input", updatePreview);
      byId(id)?.addEventListener("change", updatePreview);
    });

    ["ps-quiet-start", "ps-quiet-end"].forEach((id) => {
      byId(id)?.addEventListener("input", updateQuietHoursHint);
      byId(id)?.addEventListener("change", updateQuietHoursHint);
    });

    // Template quick picker
    byId("pn-template-picker")?.addEventListener("change", (e) => {
      const tpl = state.templates.find((t) => t.id === e.target.value);
      if (!tpl) return;
      byId("pn-title").value = tpl.title;
      byId("pn-body").value = tpl.body;
      byId("pn-target").value = tpl.target_url;
      byId("pn-category").value = tpl.category === "custom" ? "custom" : tpl.category;
      updatePreview();
    });

    // Send immediately to all active matching subscribers
    byId("pn-send-now-btn")?.addEventListener("click", async () => {
      const title = byId("pn-title").value.trim();
      const msg = byId("pn-body").value.trim();
      if (!title || !msg) {
        toast("اكتب العنوان ونص الإشعار أولًا.");
        return;
      }
      const btn = byId("pn-send-now-btn");
      btn.disabled = true;
      try {
        const res = await callSendPushEdge({
          action: "send_now",
          title,
          body: msg,
          category: byId("pn-category").value,
          target_url: byId("pn-target").value,
          template_id: byId("pn-template-picker").value || null,
        });
        toast(`اكتمل الإرسال: قبول Push لـ ${res.accepted_count ?? 0} | فشل ${res.failed_count ?? 0} | منتهية ${res.expired_cleaned_count ?? 0}`);
        await loadAllPushData();
      } catch (err) {
        toast(err?.message || "تعذر الإرسال الفوري.");
      } finally {
        btn.disabled = false;
      }
    });

    // Schedule campaign for later (Africa/Cairo timestamp)
    byId("pn-schedule-btn")?.addEventListener("click", async () => {
      const title = byId("pn-title").value.trim();
      const msg = byId("pn-body").value.trim();
      const whenVal = byId("pn-schedule-at").value;
      if (!title || !msg) {
        toast("اكتب العنوان ونص الإشعار أولًا.");
        return;
      }
      if (!whenVal) {
        toast("اختر تاريخ ووقت الجدولة أولًا.");
        return;
      }
      const btn = byId("pn-schedule-btn");
      btn.disabled = true;
      try {
        const scheduledIso = new Date(whenVal).toISOString();
        const client = supa.getClient();
        const { error } = await client.rpc("admin_schedule_push_campaign", {
          p_title: title,
          p_body: msg,
          p_target_url: byId("pn-target").value,
          p_category: byId("pn-category").value,
          p_scheduled_for: scheduledIso,
          p_template_id: byId("pn-template-picker").value || null,
        });
        if (error) throw error;
        toast("تمت جدولة الإشعار بنجاح");
        byId("pn-schedule-at").value = "";
        await loadAllPushData();
      } catch (err) {
        toast(err?.message || "تعذر جدولة الإشعار.");
      } finally {
        btn.disabled = false;
      }
    });

    // Save weekly schedule & public VAPID key
    byId("push-settings-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = byId("ps-save-btn");
      btn.disabled = true;
      try {
        const numOr = (id, fallback) => {
          const raw = byId(id)?.value;
          const n = Number(raw);
          return raw !== "" && raw != null && Number.isFinite(n) ? n : fallback;
        };
        const cleanVapid = cleanVapidPublicKey(byId("ps-vapid-public").value);
        if (cleanVapid && !isValidVapidPublicKey(cleanVapid)) {
          toast("مفتاح VAPID Public Key غير صالح — تأكد من نسخه كسطر واحد متصل بدون مسافات (87 حرفًا يبدأ بـ B).");
          btn.disabled = false;
          return;
        }
        byId("ps-vapid-public").value = cleanVapid;

        const payload = {
          weekly_enabled: byId("ps-weekly-enabled").checked,
          max_per_week: numOr("ps-max-per-week", 2),
          quiet_start_hour: numOr("ps-quiet-start", 2),
          quiet_end_hour: numOr("ps-quiet-end", 12),
          inactivity_enabled: byId("ps-inactivity-enabled").checked,
          inactivity_days: numOr("ps-inactivity-days", 10),
          vapid_public_key: cleanVapid || null,
          thursday_enabled: byId("ps-thu-enabled").checked,
          thursday_hour: numOr("ps-thu-h", 0),
          thursday_minute: numOr("ps-thu-m", 0),
          friday_enabled: byId("ps-fri-enabled").checked,
          friday_hour: numOr("ps-fri-h", 0),
          friday_minute: numOr("ps-fri-m", 0),
          saturday_enabled: byId("ps-sat-enabled").checked,
          saturday_hour: numOr("ps-sat-h", 0),
          saturday_minute: numOr("ps-sat-m", 0),
          weekstart_enabled: byId("ps-sun-enabled").checked,
          weekstart_hour: numOr("ps-sun-h", 0),
          weekstart_minute: numOr("ps-sun-m", 0),
        };
        const client = supa.getClient();
        const { error } = await client.rpc("admin_save_push_settings", { p_settings: payload });
        if (error) throw error;
        toast("تم حفظ إعدادات الجدولة التلقائية");
        await loadAllPushData();
      } catch (err) {
        toast(err?.message || "تعذر حفظ الإعدادات.");
      } finally {
        btn.disabled = false;
      }
    });

    // Add new template button
    byId("pn-add-template-btn")?.addEventListener("click", () => openTemplateEditor(null));

    // Template card actions
    byId("push-templates-list")?.addEventListener("click", async (e) => {
      const useBtn = e.target.closest("[data-tpl-use]");
      const editBtn = e.target.closest("[data-tpl-edit]");
      const toggleBtn = e.target.closest("[data-tpl-toggle]");
      const delBtn = e.target.closest("[data-tpl-delete]");

      if (useBtn) {
        const tpl = state.templates.find((t) => t.id === useBtn.getAttribute("data-tpl-use"));
        if (!tpl) return;
        byId("pn-title").value = tpl.title;
        byId("pn-body").value = tpl.body;
        byId("pn-target").value = tpl.target_url;
        byId("pn-category").value = tpl.category === "custom" ? "custom" : tpl.category;
        byId("pn-template-picker").value = tpl.id;
        updatePreview();
        byId("pn-title").scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }

      if (editBtn) {
        const tpl = state.templates.find((t) => t.id === editBtn.getAttribute("data-tpl-edit"));
        if (tpl) openTemplateEditor(tpl);
        return;
      }

      if (toggleBtn) {
        const id = toggleBtn.getAttribute("data-tpl-toggle");
        const nextEnabled = toggleBtn.getAttribute("data-enabled") !== "1";
        toggleBtn.disabled = true;
        try {
          const { error } = await supa
            .getClient()
            .from("push_templates")
            .update({ is_enabled: nextEnabled, updated_at: new Date().toISOString() })
            .eq("id", id);
          if (error) throw error;
          toast(nextEnabled ? "تم تفعيل القالب." : "تم تعطيل القالب.");
          await loadAllPushData();
        } catch (err) {
          toast(err?.message || "تعذر تحديث حالة القالب.");
        }
        return;
      }

      if (delBtn) {
        const id = delBtn.getAttribute("data-tpl-delete");
        delBtn.disabled = true;
        try {
          const { error } = await supa.getClient().from("push_templates").delete().eq("id", id);
          if (error) throw error;
          toast("تم حذف القالب المخصص.");
          await loadAllPushData();
        } catch (err) {
          toast(err?.message || "تعذر حذف القالب.");
        }
      }
    });

    // Scheduled campaigns actions
    byId("push-scheduled-list")?.addEventListener("click", async (e) => {
      const sendBtn = e.target.closest("[data-camp-send]");
      const cancelBtn = e.target.closest("[data-camp-cancel]");

      if (sendBtn) {
        const id = sendBtn.getAttribute("data-camp-send");
        sendBtn.disabled = true;
        try {
          const res = await callSendPushEdge({ action: "dispatch_campaign", campaign_id: id });
          toast(`تم قبول الإرسال لـ ${res.accepted_count ?? 0} جهاز.`);
          await loadAllPushData();
        } catch (err) {
          toast(err?.message || "تعذر إرسال الحملة المجدولة.");
          sendBtn.disabled = false;
        }
        return;
      }

      if (cancelBtn) {
        const id = cancelBtn.getAttribute("data-camp-cancel");
        cancelBtn.disabled = true;
        try {
          const { error } = await supa.getClient().rpc("admin_cancel_push_campaign", { p_campaign_id: id });
          if (error) throw error;
          toast("تم إلغاء الإشعار المجدول.");
          await loadAllPushData();
        } catch (err) {
          toast(err?.message || "تعذر إلغاء الإشعار.");
          cancelBtn.disabled = false;
        }
      }
    });

    byId("refresh-all-btn")?.addEventListener("click", () => {
      if (byId("dashboard-view") && !byId("dashboard-view").hidden) {
        loadAllPushData();
      }
    });

    document.addEventListener("spotly:tab-change", (e) => {
      if (e.detail?.tab === "push") {
        loadAllPushData();
      }
    });

    document.addEventListener("spotly:admin-ready", () => {
      loadAllPushData();
    });
  }

  function init() {
    wireEvents();
    updatePreview();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
