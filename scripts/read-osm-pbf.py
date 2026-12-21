"""Stream named OSM place candidates as UTF-8 JSON lines from a local PBF."""
import json
import sys

import osmium

sys.stdout.reconfigure(encoding="utf-8")
path = sys.argv[1]
bounds = json.loads(sys.argv[2])  # south, west, north, east
categories = {
    "amenity": set("restaurant fast_food cafe cinema theatre arts_centre concert_hall music_venue food_court ice_cream marketplace".split()),
    "leisure": set("park garden bowling_alley escape_game amusement_arcade sports_centre fitness_centre swimming_pool stadium water_park playground".split()),
    "tourism": set("theme_park attraction museum viewpoint zoo aquarium".split()),
    "shop": set("mall department_store shopping_centre".split()),
    "building": set("theatre retail commercial".split()),
    "historic": {"monument"},
}


def candidate(tags):
    return (
        any(tags.get(k) for k in ("name", "name:ar", "name:arz", "name:en"))
        and any(tags.get(k) in values for k, values in categories.items())
        and not any(k.startswith(("disused:", "abandoned:", "was:", "construction:")) for k in tags)
        and tags.get("operational_status") != "closed" and "end_date" not in tags
    )


def inside(lat, lon):
    return any(s <= lat <= n and w <= lon <= e for s, w, n, e in bounds)


def overlaps(box):
    return box and any(box[0] <= n and box[2] >= s and box[1] <= e and box[3] >= w
                       for s, w, n, e in bounds)


def union(boxes):
    boxes = [b for b in boxes if b]
    return (min(b[0] for b in boxes), min(b[1] for b in boxes),
            max(b[2] for b in boxes), max(b[3] for b in boxes)) if boxes else None


nodes, ways, relations = {}, {}, {}
# Filter in libosmium before objects cross into Python.
for obj in osmium.FileProcessor(path).with_filter(osmium.filter.KeyFilter(*categories)):
    tags = dict(obj.tags)
    if not candidate(tags):
        continue
    if obj.is_node() and obj.location.valid():
        lat, lon = obj.location.lat, obj.location.lon
        if inside(lat, lon):
            nodes[obj.id] = (lat, lon, tags)
    elif obj.is_way():
        ways[obj.id] = tags
    elif obj.is_relation():
        relations[obj.id] = (tags, [(m.type, m.ref) for m in obj.members])

needed_ways = set(ways)
needed_nodes = set()
for _, members in relations.values():
    needed_ways.update(ref for kind, ref in members if kind == "w")
    needed_nodes.update(ref for kind, ref in members if kind == "n")
way_nodes = {}
for obj in osmium.FileProcessor(path, osmium.osm.WAY).with_filter(osmium.filter.IdFilter(needed_ways)):
    refs = [n.ref for n in obj.nodes]
    way_nodes[obj.id] = refs
    needed_nodes.update(refs)
locations = {}
for obj in osmium.FileProcessor(path, osmium.osm.NODE).with_filter(osmium.filter.IdFilter(needed_nodes)):
    if obj.location.valid():
        locations[obj.id] = (obj.location.lat, obj.location.lon, obj.location.lat, obj.location.lon)
way_boxes = {i: union(locations.get(n) for n in refs) for i, refs in way_nodes.items()}


def emit(kind, ident, tags, box):
    if not overlaps(box):
        return
    item = {"type": kind, "id": ident, "tags": tags}
    if kind == "node":
        item.update(lat=box[0], lon=box[1])
    else:
        item["center"] = {"lat": (box[0] + box[2]) / 2, "lon": (box[1] + box[3]) / 2}
    print(json.dumps(item, ensure_ascii=False, separators=(",", ":")))


for ident, (lat, lon, tags) in nodes.items():
    emit("node", ident, tags, (lat, lon, lat, lon))
for ident, tags in ways.items():
    emit("way", ident, tags, way_boxes.get(ident))
for ident, (tags, members) in relations.items():
    box = union(locations.get(ref) if kind == "n" else way_boxes.get(ref)
                for kind, ref in members if kind in ("n", "w"))
    emit("relation", ident, tags, box)
