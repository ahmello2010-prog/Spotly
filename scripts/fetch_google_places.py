# -*- coding: utf-8 -*-
"""سحب أماكن من Google Places API (New) عبر Text Search وحفظها في الكاش المحلي."""

import json
import os
import sys
import time
import urllib.error
import urllib.request
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

try:
    from dotenv import load_dotenv
except ImportError:
    sys.exit("مكتبة python-dotenv غير مثبتة. ثبّتها بالأمر: pip install python-dotenv")

# ========================= الإعدادات =========================
# مركز مدينة حدائق أكتوبر (جهاز المدينة، شارع زويل، 6 أكتوبر، الجيزة)
# راجع الإحداثيات قبل الاعتماد أو غيّرها لأي منطقة جديدة.
CENTER_LAT = 29.935812
CENTER_LNG = 31.046938
RADIUS_METERS = 6000

CATEGORIES = {
    "cafe": ["كافيه", "coffee shop", "cafe"],
    "restaurant": ["مطعم", "restaurant"],
    "fast_food": ["فاست فود", "fast food", "برجر بيتزا"],
    "park": ["حديقة", "منتزه", "park"],
    "cinema": ["سينما", "cinema"],
    "mall": ["مول", "shopping mall"],
    "entertainment": [
        "بولينج",
        "bowling alley",
        "ملاهي",
        "amusement park",
        "escape room",
        "العاب ترفيهية",
    ],
}

MONTHLY_REQUEST_LIMIT = 800
CACHE_TTL_DAYS = 30
FETCH_PHOTOS = False  # الصور مدفوعة بعد حد بسيط، لذلك معطّلة تمامًا

MAX_PAGES_PER_QUERY = 3
PAGE_SIZE = 20
MAX_RETRIES = 4
RETRY_STATUS_CODES = {429, 500, 502, 503, 504}
PAGE_TOKEN_DELAY_SECONDS = 2.0

PLACES_TEXT_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText"

# الحقول المطلوبة (Field Mask) + فئة التسعير الرسمية لكل حقل في Text Search (New)
# ملاحظة: جوجل تحاسب الطلب كاملًا حسب أعلى فئة تسعير موجودة في الطلب (هنا: Enterprise)
FIELD_MASK_FIELDS = (
    "places.id",                   # Essentials (ID Only)
    "places.displayName",          # Pro
    "places.location",             # Pro
    "places.formattedAddress",     # Pro
    "places.types",                # Pro
    "places.primaryType",          # Pro
    "places.businessStatus",       # Pro
    "places.googleMapsUri",        # Pro
    "places.rating",               # Enterprise
    "places.userRatingCount",      # Enterprise
    "places.priceLevel",           # Enterprise
    "places.regularOpeningHours",  # Enterprise
    "places.nationalPhoneNumber",  # Enterprise
    "places.websiteUri",           # Enterprise
    "nextPageToken",               # Pagination token (root-level)
)
FIELD_MASK = ",".join(FIELD_MASK_FIELDS)

ROOT_DIR = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT_DIR / "data" / "cache"
CACHE_PATH = CACHE_DIR / "places_cache.json"
USAGE_PATH = CACHE_DIR / "usage.json"


def utc_now():
    return datetime.now(timezone.utc)


def current_month_key():
    return utc_now().strftime("%Y-%m")


def load_json(path, default):
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return default


def save_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def parse_iso(value):
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def is_cache_fresh(entry):
    fetched_at = parse_iso(entry.get("fetched_at"))
    if not fetched_at:
        return False
    return utc_now() - fetched_at < timedelta(days=CACHE_TTL_DAYS)


def load_api_key():
    load_dotenv(ROOT_DIR / ".env")
    key = (os.getenv("GOOGLE_MAPS_API_KEY") or "").strip()
    if not key or key == "your_key_here":
        sys.exit(
            "مفتاح GOOGLE_MAPS_API_KEY غير موجود أو ما زال بالقيمة الافتراضية.\n"
            "انسخ .env.example إلى .env وحط مفتاح Google Places API (New) ثم أعد التشغيل."
        )
    return key


def load_usage():
    usage = load_json(USAGE_PATH, {})
    month = current_month_key()
    return usage, month, int(usage.get(month, 0))


def increment_usage(usage, month):
    usage[month] = int(usage.get(month, 0)) + 1
    save_json(USAGE_PATH, usage)
    return usage[month]


def search_text_once(api_key, text_query, page_token=None):
    payload = {
        "textQuery": text_query,
        "languageCode": "ar",
        "regionCode": "EG",
        "pageSize": PAGE_SIZE,
        "locationBias": {
            "circle": {
                "center": {
                    "latitude": CENTER_LAT,
                    "longitude": CENTER_LNG,
                },
                "radius": float(RADIUS_METERS),
            }
        },
    }
    if page_token:
        payload["pageToken"] = page_token

    headers = {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": api_key,
        "X-Goog-FieldMask": FIELD_MASK,
    }
    request = urllib.request.Request(
        PLACES_TEXT_SEARCH_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers=headers,
        method="POST",
    )

    last_error = None
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                raw = response.read().decode("utf-8")
                return json.loads(raw)
        except urllib.error.HTTPError as err:
            body = err.read().decode("utf-8", errors="replace")[:400]
            if err.code in RETRY_STATUS_CODES and attempt < MAX_RETRIES:
                wait = 2 ** attempt
                print(f"  استجابة {err.code} — إعادة المحاولة بعد {wait} ثواني…")
                time.sleep(wait)
                last_error = f"HTTP {err.code}: {body}"
                continue
            raise RuntimeError(f"فشل طلب Google Places (HTTP {err.code}): {body}") from err
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as err:
            if attempt < MAX_RETRIES:
                wait = 2 ** attempt
                print(f"  خطأ مؤقت ({err}) — إعادة المحاولة بعد {wait} ثواني…")
                time.sleep(wait)
                last_error = str(err)
                continue
            raise RuntimeError(f"فشل طلب Google Places: {err}") from err

    raise RuntimeError(f"فشل طلب Google Places بعد {MAX_RETRIES} محاولات: {last_error}")


def load_cache_map():
    raw_cache = load_json(CACHE_PATH, {"places": []})
    entries = raw_cache.get("places") if isinstance(raw_cache, dict) else []
    cache_map = {}
    for entry in entries or []:
        place_id = entry.get("id")
        if place_id:
            cache_map[place_id] = entry
    return cache_map


def save_cache_map(cache_map):
    payload = {
        "updated_at": utc_now().isoformat(),
        "center": {"lat": CENTER_LAT, "lng": CENTER_LNG, "radius_meters": RADIUS_METERS},
        "cache_ttl_days": CACHE_TTL_DAYS,
        "fetch_photos": FETCH_PHOTOS,
        "places": sorted(cache_map.values(), key=lambda x: x.get("id", "")),
    }
    save_json(CACHE_PATH, payload)


def main():
    api_key = load_api_key()
    usage, month, used_count = load_usage()
    cache_map = load_cache_map()

    if used_count >= MONTHLY_REQUEST_LIMIT:
        print(
            f"تم الوصول للحد الشهري ({used_count}/{MONTHLY_REQUEST_LIMIT}) لشهر {month}. "
            "تم إيقاف السكريبت لحماية التكلفة."
        )
        return

    now_iso = utc_now().isoformat()
    stopped_by_limit = False
    new_or_updated = 0
    skipped_cached = 0
    skipped_non_operational = 0

    for category, queries in CATEGORIES.items():
        if stopped_by_limit:
            break
        print(f"\n[{category}]")
        for query in queries:
            if stopped_by_limit:
                break
            page_token = None
            for page in range(1, MAX_PAGES_PER_QUERY + 1):
                if used_count >= MONTHLY_REQUEST_LIMIT:
                    print(
                        f"وصلنا للحد الشهري ({used_count}/{MONTHLY_REQUEST_LIMIT}) — إيقاف فوري."
                    )
                    stopped_by_limit = True
                    break

                print(f"  استعلام: '{query}' (صفحة {page}/{MAX_PAGES_PER_QUERY})")
                used_count = increment_usage(usage, month)
                response = search_text_once(api_key, query, page_token=page_token)

                places = response.get("places") or []
                for place in places:
                    place_id = place.get("id")
                    if not place_id:
                        continue

                    status = place.get("businessStatus")
                    if status and status != "OPERATIONAL":
                        skipped_non_operational += 1
                        continue

                    existing = cache_map.get(place_id)
                    if existing and is_cache_fresh(existing):
                        # عدم إعادة جلب/تحديث مكان لسه ضمن مدة صلاحية الكاش
                        categories_list = existing.setdefault("categories", [])
                        if category not in categories_list:
                            categories_list.append(category)
                        skipped_cached += 1
                        continue

                    categories_list = list(existing.get("categories", [])) if existing else []
                    if category not in categories_list:
                        categories_list.append(category)

                    cache_map[place_id] = {
                        "id": place_id,
                        "categories": categories_list,
                        "primary_category": existing.get("primary_category", category) if existing else category,
                        "fetched_at": now_iso,
                        "raw": place,
                    }
                    new_or_updated += 1

                page_token = response.get("nextPageToken")
                if not page_token or page >= MAX_PAGES_PER_QUERY:
                    break
                time.sleep(PAGE_TOKEN_DELAY_SECONDS)

    save_cache_map(cache_map)

    counts = Counter()
    for entry in cache_map.values():
        counts[entry.get("primary_category") or "other"] += 1

    print("\n=== ملخص السحب من Google Places API (New) ===")
    print(f"الطلبات المستهلكة في {month}: {used_count} / {MONTHLY_REQUEST_LIMIT}")
    print(f"أماكن جديدة/محدّثة: {new_or_updated}")
    print(f"أماكن محفوظة من الكاش (ضمن {CACHE_TTL_DAYS} يوم): {skipped_cached}")
    print(f"أماكن متجاهلة (غير OPERATIONAL): {skipped_non_operational}")
    print("\nعدد الأماكن لكل تصنيف:")
    for category, count in counts.most_common():
        print(f"- {category}: {count}")
    print(f"الإجمالي في الكاش: {len(cache_map)} مكان ({CACHE_PATH})")


if __name__ == "__main__":
    main()
