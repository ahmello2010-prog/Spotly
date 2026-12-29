/* ===== SPOTLY — Push Notifications Service Worker =====
 * Lightweight, safe SW:
 *  - Does NOT intercept or aggressively cache page fetch requests,
 *    so site updates always load cleanly.
 *  - Handles Web Push display, strict same-origin URL allowlist on click,
 *    focusing existing Spotly windows, and safe click attribution.
 */

const ALLOWED_PATH_RE =
  /^(index\.html|main\.html|about\.html|outing\.html|community\.html|post\.html|profile\.html|challenges\.html|add\.html|track\.html|privacy\.html|pages\/place\.html)([?#][A-Za-z0-9_=&%+.\-/]*)?$/;

function sanitizeTargetPath(raw) {
  const value = String(raw || "").trim().replace(/^\/+/, "");
  if (!value) return "outing.html";
  if (/^(https?:|javascript:|data:|vbscript:|\/\/)/i.test(value) || value.includes("..")) {
    return "outing.html";
  }
  return ALLOWED_PATH_RE.test(value) ? value : "outing.html";
}

function buildTargetUrl(rawPath, campaignId) {
  const safePath = sanitizeTargetPath(rawPath);
  const url = new URL(`/${safePath}`, self.location.origin);
  if (url.origin !== self.location.origin) {
    return new URL("/outing.html", self.location.origin).href;
  }
  if (campaignId && /^[0-9a-f-]{20,64}$/i.test(String(campaignId))) {
    url.searchParams.set("push_cid", String(campaignId));
  }
  return url.href;
}

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }

  const title = String(data.title || "Spotly").trim().slice(0, 80) || "Spotly";
  const body = String(data.body || "اكتشف خروجة جديدة على Spotly!").trim().slice(0, 260);
  const safeUrl = sanitizeTargetPath(data.url || "outing.html");
  const campaignId = data.campaignId ? String(data.campaignId) : null;
  const tag = String(data.tag || "spotly-reminder").slice(0, 80);

  const options = {
    body,
    icon: "/img/pwa-192.png",
    badge: "/img/badge-96.png",
    dir: "rtl",
    lang: "ar",
    tag,
    renotify: false,
    data: {
      url: safeUrl,
      campaignId,
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const payload = event.notification.data || {};
  const targetHref = buildTargetUrl(payload.url, payload.campaignId);

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      // Focus existing Spotly tab/window when open and navigate to the target page
      for (const client of windowClients) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin === self.location.origin && "focus" in client) {
            await client.focus();
            if ("navigate" in client && client.url !== targetHref) {
              await client.navigate(targetHref);
            }
            return;
          }
        } catch {
          // Ignore unreadable client URLs
        }
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(targetHref);
      }
    })(),
  );
});
