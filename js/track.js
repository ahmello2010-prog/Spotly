/* ===== SPOTLY — Public Submission Tracking Page ===== */
(() => {
  const byId = (id) => document.getElementById(id);
  const form = byId("track-form");
  const input = byId("tracking-code-input");
  const submitBtn = byId("track-submit-btn");
  const feedback = byId("track-feedback");
  const resultBox = byId("track-result");

  const STATUS_META = {
    pending: { label: "قيد المراجعة", cls: "track-badge--pending" },
    approved: { label: "مقبول ومنشور في الدليل", cls: "track-badge--approved" },
    rejected: { label: "مرفوض", cls: "track-badge--rejected" },
  };

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDateAr(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    try {
      return new Intl.DateTimeFormat("ar-EG", {
        dateStyle: "long",
        timeStyle: "short",
      }).format(new Date(ms));
    } catch {
      return new Date(ms).toLocaleString("ar-EG");
    }
  }

  function showError(msg) {
    feedback.textContent = msg;
    feedback.hidden = false;
    resultBox.hidden = true;
  }

  function renderResult(data) {
    feedback.hidden = true;
    const statusInfo = STATUS_META[data.status] || { label: data.status, cls: "track-badge--pending" };
    const placeUrl =
      data.status === "approved" && data.published_place_id
        ? `pages/place.html?id=${encodeURIComponent(data.published_place_id)}`
        : "";

    resultBox.innerHTML = `
      <div class="track-result__head">
        <h2 class="track-result__name">${escapeHtml(data.name_ar)}</h2>
        <span class="track-badge ${escapeHtml(statusInfo.cls)}">${escapeHtml(statusInfo.label)}</span>
      </div>
      <dl class="track-meta">
        <div class="track-meta__row">
          <dt>تاريخ الإرسال</dt>
          <dd>${escapeHtml(formatDateAr(data.created_at) || "—")}</dd>
        </div>
        ${
          data.reviewed_at
            ? `<div class="track-meta__row">
                <dt>تاريخ المراجعة</dt>
                <dd>${escapeHtml(formatDateAr(data.reviewed_at))}</dd>
              </div>`
            : `<div class="track-meta__row">
                <dt>تاريخ المراجعة</dt>
                <dd>لم تتم المراجعة بعد</dd>
              </div>`
        }
      </dl>
      ${
        data.status === "rejected" && data.rejection_reason
          ? `<div class="track-note track-note--rejection">
              <strong>سبب الرفض:</strong> ${escapeHtml(data.rejection_reason)}
            </div>`
          : ""
      }
      ${
        data.admin_note
          ? `<div class="track-note track-note--admin">
              <strong>ملاحظة الإدارة:</strong> ${escapeHtml(data.admin_note)}
            </div>`
          : ""
      }
      ${
        placeUrl
          ? `<a class="track-place-link" href="${escapeHtml(placeUrl)}">عرض صفحة المكان على Spotly</a>`
          : ""
      }
    `;
    resultBox.hidden = false;
  }

  async function runLookup(clean) {
    const supa = window.SpotlySupabase;
    if (!supa?.isConfigured?.()) {
      showError("الاتصال بـ Supabase غير مفعّل بعد. أضف بيانات المشروع في js/supabase-config.js.");
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "جاري البحث…";
    try {
      const res = await supa.trackPlaceRequest(clean);
      if (!res.ok) {
        showError(res.message || "لم يتم العثور على طلب بهذا الرقم.");
        return;
      }
      renderResult(res);
    } catch {
      showError("تعذر الاتصال بقاعدة البيانات الآن. حاول مرة أخرى.");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "بحث";
    }
  }

  async function lookup(code) {
    const clean = String(code || "").trim().toUpperCase();
    if (!clean) {
      showError("أدخل رقم التتبع أولًا.");
      return;
    }

    const auth = window.SpotlyAuth;
    if (auth?.requireAuth) {
      await auth.requireAuth(() => runLookup(clean), {
        mode: "login",
        title: "سجّل دخولك أو أنشئ حسابًا لمتابعة الطلب",
        message: "لمتابعة حالة طلب إضافة المكان ومعرفة نتيجة المراجعة، سجّل دخولك أو أنشئ حسابًا الآن وستظهر النتيجة تلقائيًا.",
        continueAfterAuth: true,
      });
      return;
    }

    await runLookup(clean);
  }

  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    lookup(input.value);
  });

  const params = new URLSearchParams(window.location.search);
  const initialCode = params.get("code");
  if (initialCode) {
    input.value = initialCode.trim().toUpperCase();
    window.addEventListener("load", () => lookup(initialCode), { once: true });
  }
})();
