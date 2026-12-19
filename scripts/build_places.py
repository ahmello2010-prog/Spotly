# -*- coding: utf-8 -*-
"""تحويل data/cache/places_cache.json إلى data/places.json النهائي للموقع."""

import json
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
CACHE_PATH = ROOT_DIR / "data" / "cache" / "places_cache.json"
OUTPUT_PATH = ROOT_DIR / "data" / "places.json"

# نطاقات الأسعار التقديرية للفرد بالجنيه المصري
PRICE_RANGES = {
    "cafe": {"min": 80, "max": 200},
    "restaurant_popular": {"min": 60, "max": 150},
    "restaurant_mid": {"min": 150, "max": 350},
    "fast_food": {"min": 70, "max": 180},
    "cinema": {"min": 150, "max": 300},
    "entertainment": {"min": 100, "max": 400},
    "park": {"min": 0, "max": 50},
    "mall": {"min": 0, "max": 200},
}

POPULAR_KEYWORDS = (
    "كشري",
    "فول",
    "طعمية",
    "شاورما",
    "كباب",
    "حاتي",
    "فطير",
    "koshari",
    "falafel",
    "shawarma",
    "kebab",
    "egyptian",
)

TYPE_TO_CATEGORY = {
    "cafe": "cafe",
    "coffee_shop": "cafe",
    "bakery": "cafe",
    "fast_food_restaurant": "fast_food",
    "hamburger_restaurant": "fast_food",
    "sandwich_shop": "fast_food",
    "pizza_restaurant": "fast_food",
    "restaurant": "restaurant",
    "movie_theater": "cinema",
    "bowling_alley": "entertainment",
    "amusement_park": "entertainment",
    "amusement_center": "entertainment",
    "tourist_attraction": "entertainment",
    "park": "park",
    "national_park": "park",
    "shopping_mall": "mall",
}


def resolve_category(entry, raw):
    primary_type = raw.get("primaryType")
    if primary_type in TYPE_TO_CATEGORY:
        return TYPE_TO_CATEGORY[primary_type]

    for t in raw.get("types") or []:
        if t in TYPE_TO_CATEGORY:
            return TYPE_TO_CATEGORY[t]

    fallback = entry.get("primary_category")
    if fallback in ("cafe", "restaurant", "fast_food", "cinema", "entertainment", "park", "mall"):
        return fallback
    return "restaurant"


def base_price_range(category, name, raw):
    if category == "restaurant":
        haystack = " ".join(
            [
                str(name or ""),
                str(raw.get("primaryType") or ""),
                " ".join(raw.get("types") or []),
            ]
        ).lower()
        if any(kw in haystack for kw in POPULAR_KEYWORDS):
            return dict(PRICE_RANGES["restaurant_popular"])
        return dict(PRICE_RANGES["restaurant_mid"])

    return dict(PRICE_RANGES.get(category, PRICE_RANGES["restaurant_mid"]))


def estimate_price(category, name, raw):
    base = base_price_range(category, name, raw)
    price_level = raw.get("priceLevel")
    low, high = base["min"], base["max"]
    span = max(high - low, 0)

    if not price_level or price_level == "PRICE_LEVEL_UNSPECIFIED":
        return {"min": low, "max": high}, "estimated", None

    if price_level == "PRICE_LEVEL_FREE":
        return {"min": 0, "max": 0}, "estimated_google_level", price_level

    if price_level == "PRICE_LEVEL_INEXPENSIVE":
        new_max = round(low + span * 0.45)
        return {"min": low, "max": max(low, new_max)}, "estimated_google_level", price_level

    if price_level == "PRICE_LEVEL_MODERATE":
        new_min = round(low + span * 0.25)
        new_max = round(low + span * 0.75)
        return {"min": new_min, "max": max(new_min, new_max)}, "estimated_google_level", price_level

    if price_level == "PRICE_LEVEL_EXPENSIVE":
        new_min = round(low + span * 0.6)
        return {"min": new_min, "max": max(new_min, high)}, "estimated_google_level", price_level

    if price_level == "PRICE_LEVEL_VERY_EXPENSIVE":
        new_min = round(low + span * 0.8)
        new_max = round(high * 1.25)
        return {"min": new_min, "max": max(new_min, new_max)}, "estimated_google_level", price_level

    return {"min": low, "max": high}, "estimated", price_level


def format_opening_hours(raw):
    hours = raw.get("regularOpeningHours") or {}
    descriptions = hours.get("weekdayDescriptions")
    if isinstance(descriptions, list) and descriptions:
        return " | ".join(str(line).strip() for line in descriptions if str(line).strip())
    return None


def build_place(entry):
    raw = entry.get("raw") or {}
    place_id = entry.get("id") or raw.get("id")
    if not place_id:
        return None

    display_name = raw.get("displayName") or {}
    name = display_name.get("text") if isinstance(display_name, dict) else None
    if not name or not str(name).strip():
        return None
    name = str(name).strip()

    location = raw.get("location") or {}
    lat = location.get("latitude")
    lng = location.get("longitude")
    if lat is None or lng is None:
        return None

    category = resolve_category(entry, raw)
    price_range, price_source, normalized_level = estimate_price(category, name, raw)

    return {
        "id": place_id,
        "name": name,
        "category": category,
        "lat": round(float(lat), 7),
        "lng": round(float(lng), 7),
        "address": raw.get("formattedAddress") or None,
        "phone": raw.get("nationalPhoneNumber") or None,
        "opening_hours": format_opening_hours(raw),
        "website": raw.get("websiteUri") or None,
        "google_maps_url": raw.get("googleMapsUri") or None,
        "rating": raw.get("rating"),
        "rating_count": raw.get("userRatingCount"),
        "price_level": normalized_level,
        "estimated_price_per_person": price_range,
        "price_source": price_source,
        "fetched_at": entry.get("fetched_at") or None,
    }


def main():
    if not CACHE_PATH.exists():
        sys.exit(
            f"ملف الكاش غير موجود: {CACHE_PATH}\n"
            "شغّل scripts/fetch_google_places.py الأول وبعدها scripts/build_places.py."
        )

    cache_payload = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
    entries = cache_payload.get("places") or []

    places = []
    seen_ids = set()
    for entry in entries:
        place = build_place(entry)
        if not place or place["id"] in seen_ids:
            continue
        seen_ids.add(place["id"])
        places.append(place)

    places.sort(
        key=lambda item: (
            item["category"],
            -(float(item["rating"]) if isinstance(item["rating"], (int, float)) else 0),
            item["name"],
        )
    )

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(
        json.dumps(places, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    print(f"تم إنشاء {OUTPUT_PATH} وفيه {len(places)} مكان.")
    print("\n=== عينة (3 أماكن) ===")
    print(json.dumps(places[:3], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
