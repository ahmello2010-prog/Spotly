# -*- coding: utf-8 -*-
"""سحب خام لأماكن OpenStreetMap حول نقطة واحدة. من غير تحويل أو تصنيف."""

import json
import time
import urllib.error
import urllib.parse
import urllib.request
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
OUTPUT_PATH = Path(__file__).resolve().parent.parent / "data" / "raw_places.json"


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


def has_name(element):
    tags = element.get("tags") or {}
    for key in ("name", "name:ar"):
        value = tags.get(key)
        if isinstance(value, str) and value.strip():
            return True
    return False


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


def main():
    payload = fetch_with_retries(build_query())
    elements = payload.get("elements") or []
    named = [element for element in elements if has_name(element)]
    payload["elements"] = named
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(f"اتحفظ {len(named)} مكان في {OUTPUT_PATH}")
    print(f"اتجاهل {len(elements) - len(named)} مكان من غير اسم")


if __name__ == "__main__":
    main()
