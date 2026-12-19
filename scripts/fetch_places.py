# -*- coding: utf-8 -*-
"""سحب أماكن OpenStreetMap حول نقطة واحدة وتحويلها إلى data/places.json."""

import argparse
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

# جهاز مدينة حدائق أكتوبر، شارع زويل، 6 أكتوبر، الجيزة (OSM).
# مركز ويكيبيديا 29.890833, 30.91275 يبعد حوالي 14 كم غرب المنطقة السكنية.
CENTER_LAT = 29.935812
CENTER_LNG = 31.046938
RADIUS_METERS = 6000

OVERPASS_URLS = (
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
)
PLACE_FILTERS = (
    ("amenity", "restaurant"),
    ("amenity", "cafe"),
    ("amenity", "fast_food"),
    ("leisure", "park"),
    ("amenity", "cinema"),
    ("shop", "mall"),
    ("tourism", "theme_park"),
    ("leisure", "bowling_alley"),
    ("leisure", "escape_game"),
)
MAX_ATTEMPTS = 4
BUSY_STATUS = {429, 502, 503, 504}

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
RAW_OUTPUT_PATH = DATA_DIR / "raw_places.json"
PLACES_OUTPUT_PATH = DATA_DIR / "places.json"

# نطاقات الأسعار التقديرية للفرد (بالجنيه المصري)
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

POPULAR_CUISINES = {
    "egyptian",
    "oriental",
    "koshari",
    "ful",
    "falafel",
    "shawarma",
    "kebab",
    "grilled",
    "local",
    "bakery",
}

CATEGORY_LABELS_AR = {
    "restaurant": "مطاعم",
    "cafe": "كافيهات",
    "fast_food": "فاست فود",
    "cinema": "سينمات",
    "entertainment": "ملاهي وألعاب وأنشطة",
    "park": "حدائق",
    "mall": "مولات",
}

ARABIC_RE = re.compile(r"[\u0600-\u06FF]")


class OverpassBusy(Exception):
    pass


def build_query():
    parts = ["[out:json][timeout:90];", "("]
    for key, value in PLACE_FILTERS:
        for kind in ("node", "way", "relation"):
            parts.append(
                f'  {kind}["{key}"="{value}"](around:{RADIUS_METERS},{CENTER_LAT},{CENTER_LNG});'
            )
    parts.append(");")
    parts.append("out center tags;")
    return "\n".join(parts)


def clean_text(value):
    if not isinstance(value, str):
        return None
    text = value.strip()
    return text or None


def has_name(element):
    tags = element.get("tags") or {}
    return bool(clean_text(tags.get("name")) or clean_text(tags.get("name:ar")))


def is_busy_payload(payload):
    remark = payload.get("remark")
    text = remark if isinstance(remark, str) else json.dumps(payload, ensure_ascii=False)
    lowered = text.lower()
    return any(
        token in lowered
        for token in ("runtime error", "too many", "rate_limited", "timeout", "busy")
    )


def fetch_once(url, query):
    body = urllib.parse.urlencode({"data": query}).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=body,
        headers={"User-Agent": "WhatsThePlan/1.0 (local raw fetch)"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            raw = response.read()
    except urllib.error.HTTPError as error:
        if error.code in BUSY_STATUS:
            raise OverpassBusy(f"HTTP {error.code}") from error
        detail = error.read().decode("utf-8", errors="replace")[:300]
        raise RuntimeError(f"HTTP {error.code}: {detail}") from error
    except (urllib.error.URLError, TimeoutError) as error:
        raise OverpassBusy(str(error)) from error

    try:
        payload = json.loads(raw.decode("utf-8"))
    except json.JSONDecodeError as error:
        raise RuntimeError("رد Overpass مش JSON") from error
    if is_busy_payload(payload):
        raise OverpassBusy(payload.get("remark") or "overpass busy")
    if "elements" not in payload:
        raise RuntimeError("رد Overpass من غير elements")
    return payload


def fetch_with_retries(query):
    last_error = None
    for attempt in range(1, MAX_ATTEMPTS + 1):
        url = OVERPASS_URLS[(attempt - 1) % len(OVERPASS_URLS)]
        try:
            print(f"محاولة {attempt}/{MAX_ATTEMPTS}: {url}")
            return fetch_once(url, query)
        except OverpassBusy as error:
            last_error = error
            wait = 2 ** attempt
            print(f"Overpass مشغول ({error}). انتظار {wait} ثواني.")
            time.sleep(wait)
        except (RuntimeError, OSError) as error:
            last_error = error
            print(f"فشل: {error}")
            if attempt == MAX_ATTEMPTS:
                break
            time.sleep(2)
    raise RuntimeError(f"تعذر السحب بعد {MAX_ATTEMPTS} محاولات: {last_error}")


def extract_coords(element):
    lat = element.get("lat")
    lng = element.get("lon")
    if lat is None or lng is None:
        center = element.get("center") or {}
        lat = center.get("lat")
        lng = center.get("lon")
    if lat is None or lng is None:
        return None, None
    return round(float(lat), 7), round(float(lng), 7)


def pick_names(tags):
    arabic_candidates = (
        tags.get("name:ar"),
        tags.get("name:arz"),
        tags.get("name"),
        tags.get("loc_name"),
        tags.get("short_name"),
    )
    name_ar = next(
        (clean_text(v) for v in arabic_candidates if clean_text(v) and ARABIC_RE.search(v)),
        None,
    )
    if not name_ar:
        name_ar = clean_text(tags.get("name:ar")) or clean_text(tags.get("name"))

    name = clean_text(tags.get("name")) or clean_text(tags.get("name:en")) or name_ar
    return name, name_ar


def parse_cuisines(tags):
    raw = clean_text(tags.get("cuisine"))
    if not raw:
        return []
    return [part.strip().lower() for part in raw.split(";") if part.strip()]


def classify_and_price(tags):
    amenity = clean_text(tags.get("amenity"))
    leisure = clean_text(tags.get("leisure"))
    tourism = clean_text(tags.get("tourism"))
    shop = clean_text(tags.get("shop"))
    cuisines = parse_cuisines(tags)

    if amenity == "cafe":
        return "cafe", cuisines[0] if cuisines else "cafe", PRICE_RANGES["cafe"]

    if amenity == "fast_food":
        return "fast_food", cuisines[0] if cuisines else "fast_food", PRICE_RANGES["fast_food"]

    if amenity == "restaurant":
        is_popular = any(c in POPULAR_CUISINES for c in cuisines)
        if is_popular:
            return "restaurant", "popular", PRICE_RANGES["restaurant_popular"]
        return "restaurant", "mid_range", PRICE_RANGES["restaurant_mid"]

    if amenity == "cinema":
        return "cinema", "cinema", PRICE_RANGES["cinema"]

    if tourism == "theme_park":
        return "entertainment", "theme_park", PRICE_RANGES["entertainment"]

    if leisure in ("bowling_alley", "escape_game"):
        return "entertainment", leisure, PRICE_RANGES["entertainment"]

    if leisure == "park":
        return "park", "park", PRICE_RANGES["park"]

    if shop == "mall":
        return "mall", "mall", PRICE_RANGES["mall"]

    return None, None, None


def build_address(tags):
    full = clean_text(tags.get("addr:full"))
    if full:
        return full

    parts = []
    house = clean_text(tags.get("addr:housenumber"))
    street = clean_text(tags.get("addr:street"))
    if house and street:
        parts.append(f"{house} {street}")
    elif street:
        parts.append(street)

    for key in (
        "addr:neighbourhood",
        "addr:subdistrict",
        "addr:district",
        "addr:city",
        "addr:province",
    ):
        value = clean_text(tags.get(key))
        if value and value not in parts:
            parts.append(value)

    return "، ".join(parts) if parts else None


def build_tags(tags, cuisines, subcategory):
    result = []

    def add(label):
        if label and label not in result:
            result.append(label)

    for cuisine in cuisines:
        add(cuisine)
    if subcategory in ("popular", "mid_range", "theme_park", "bowling_alley", "escape_game"):
        add(subcategory)

    flag_map = (
        ("takeaway", "takeaway"),
        ("delivery", "delivery"),
        ("indoor_seating", "indoor_seating"),
        ("outdoor_seating", "outdoor_seating"),
        ("air_conditioning", "air_conditioning"),
        ("wheelchair", "wheelchair_accessible"),
        ("diet:halal", "halal"),
        ("payment:cash", "cash"),
    )
    for key, label in flag_map:
        if clean_text(tags.get(key)) == "yes":
            add(label)

    if clean_text(tags.get("internet_access")) in ("wlan", "yes"):
        add("wifi")

    if any(
        clean_text(tags.get(k)) == "yes"
        for k in ("payment:cards", "payment:credit_cards", "payment:debit_cards", "payment:apple_pay")
    ):
        add("cards")

    if clean_text(tags.get("opening_hours")) == "24/7":
        add("24/7")

    if clean_text(tags.get("access")) == "private":
        add("private")

    if clean_text(tags.get("brand")):
        add("chain")

    return result


def convert_element(element):
    tags = element.get("tags") or {}
    if not has_name(element):
        return None

    lat, lng = extract_coords(element)
    if lat is None or lng is None:
        return None

    category, subcategory, price_range = classify_and_price(tags)
    if not category:
        return None

    name, name_ar = pick_names(tags)
    cuisines = parse_cuisines(tags)
    phone = (
        clean_text(tags.get("phone"))
        or clean_text(tags.get("contact:phone"))
        or clean_text(tags.get("mobile"))
        or clean_text(tags.get("contact:mobile"))
    )
    website = clean_text(tags.get("website")) or clean_text(tags.get("contact:website"))

    return {
        "id": f"{element.get('type', 'node')}/{element['id']}",
        "name": name,
        "name_ar": name_ar,
        "category": category,
        "subcategory": subcategory,
        "lat": lat,
        "lng": lng,
        "address": build_address(tags),
        "phone": phone,
        "opening_hours": clean_text(tags.get("opening_hours")),
        "website": website,
        "estimated_price_per_person": dict(price_range),
        "price_source": "estimated",
        "tags": build_tags(tags, cuisines, subcategory),
    }


def transform_payload(payload):
    elements = payload.get("elements") or []
    places = []
    skipped_unnamed = 0
    skipped_other = 0
    seen_ids = set()

    for element in elements:
        if not has_name(element):
            skipped_unnamed += 1
            continue
        place = convert_element(element)
        if not place:
            skipped_other += 1
            continue
        if place["id"] in seen_ids:
            continue
        seen_ids.add(place["id"])
        places.append(place)

    places.sort(key=lambda item: (item["category"], item["name_ar"] or item["name"] or ""))
    return places, skipped_unnamed, skipped_other


def print_summary(places, skipped_unnamed, skipped_other):
    counts = Counter(place["category"] for place in places)
    print("\n=== ملخص الأماكن حسب التصنيف ===")
    for category, count in counts.most_common():
        label = CATEGORY_LABELS_AR.get(category, category)
        print(f"- {label} ({category}): {count}")
    print(f"الإجمالي المحفوظ: {len(places)}")
    print(f"اتجاهل من غير اسم: {skipped_unnamed}")
    if skipped_other:
        print(f"اتجاهل لعدم وجود تصنيف/إحداثيات صالحة: {skipped_other}")


def main():
    parser = argparse.ArgumentParser(description="Fetch OSM places and convert to data/places.json")
    parser.add_argument(
        "--from-raw",
        action="store_true",
        help="تحويل data/raw_places.json الحالي مباشرة بدون اتصال بـ Overpass",
    )
    args = parser.parse_args()

    DATA_DIR.mkdir(parents=True, exist_ok=True)

    if args.from_raw:
        if not RAW_OUTPUT_PATH.exists():
            raise FileNotFoundError(f"الملف مش موجود: {RAW_OUTPUT_PATH}")
        payload = json.loads(RAW_OUTPUT_PATH.read_text(encoding="utf-8"))
        print(f"تمت القراءة من {RAW_OUTPUT_PATH}")
    else:
        payload = fetch_with_retries(build_query())
        named_elements = [el for el in (payload.get("elements") or []) if has_name(el)]
        skipped_fetch = len(payload.get("elements") or []) - len(named_elements)
        payload["elements"] = named_elements
        RAW_OUTPUT_PATH.write_text(
            json.dumps(payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        print(f"اتحفظ الخام ({len(named_elements)} مكان باسم) في {RAW_OUTPUT_PATH}")
        print(f"اتجاهل من غير اسم أثناء السحب: {skipped_fetch}")

    places, skipped_unnamed, skipped_other = transform_payload(payload)
    PLACES_OUTPUT_PATH.write_text(
        json.dumps(places, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(f"اتحفظ {len(places)} مكان بصيغة places.json في {PLACES_OUTPUT_PATH}")
    print_summary(places, skipped_unnamed, skipped_other)


if __name__ == "__main__":
    main()
