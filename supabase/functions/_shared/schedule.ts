// Shared scheduling, Africa/Cairo timezone (DST-aware), quiet hours, and URL allowlist helpers.

export interface LocalCairoTime {
  dateKey: string; // YYYY-MM-DD in Africa/Cairo
  weekday: string; // Sun, Mon, Tue, Wed, Thu, Fri, Sat
  hour: number; // 0..23
  minute: number; // 0..59
}

export function getLocalTimeInZone(date = new Date(), timeZone = "Africa/Cairo"): LocalCairoTime {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value || "";
  const year = pick("year");
  const month = pick("month");
  const day = pick("day");
  const hour = Number(pick("hour")) % 24;
  const minute = Number(pick("minute"));
  return {
    dateKey: `${year}-${month}-${day}`,
    weekday: pick("weekday"),
    hour,
    minute,
  };
}

export function isQuietHour(hour: number, quietStart: number, quietEnd: number): boolean {
  if (quietStart === quietEnd) return false;
  if (quietStart < quietEnd) {
    return hour >= quietStart && hour < quietEnd;
  }
  // Wraps past midnight (e.g. 23 -> 9)
  return hour >= quietStart || hour < quietEnd;
}

export function isSlotDue(
  local: LocalCairoTime,
  targetHour: number,
  targetMinute: number,
  windowMinutes = 29,
): boolean {
  const nowTotal = local.hour * 60 + local.minute;
  const targetTotal = targetHour * 60 + targetMinute;
  const diff = nowTotal - targetTotal;
  return diff >= 0 && diff <= windowMinutes;
}

export function sanitizeSpotlyUrl(input: string | null | undefined): string {
  const raw = String(input || "").trim();
  if (!raw) return "outing.html";
  const stripped = raw.replace(/^\/+/, "");
  if (/^(https?:|javascript:|data:|vbscript:|\/\/)/i.test(stripped) || stripped.includes("..")) {
    return "outing.html";
  }
  if (
    /^(index\.html|main\.html|outing\.html|profile\.html|community\.html|post\.html|challenges\.html|add\.html|track\.html|pages\/place\.html)([?#][A-Za-z0-9_=&%+.\-/]*)?$/.test(
      stripped,
    )
  ) {
    return stripped;
  }
  return "outing.html";
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
