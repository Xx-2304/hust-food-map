"""Build the compact campus walking graph from a downloaded OpenStreetMap map extract."""

import argparse
import heapq
import json
from collections import defaultdict
from math import asin, cos, radians, sin, sqrt
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OSM_PATH = ROOT / "data/osm-places.json"
WALK_PATH = ROOT / "data/campus-walks.json"
WALKABLE = {
    "footway", "pedestrian", "path", "steps", "living_street", "residential",
    "service", "unclassified", "tertiary", "secondary", "primary", "track",
}


def meters(a, b):
    lat_a, lng_a, lat_b, lng_b = map(radians, (*a, *b))
    arc = sin((lat_b - lat_a) / 2) ** 2
    arc += cos(lat_a) * cos(lat_b) * sin((lng_b - lng_a) / 2) ** 2
    return max(1, round(12_742_000 * asin(min(1, sqrt(arc)))))


def walkable(tags):
    if tags.get("highway") not in WALKABLE or tags.get("foot") in {"no", "private"}:
        return False
    return tags.get("access") not in {"no", "private"} or tags.get("foot") in {"yes", "designated", "permissive"}


def shortest_paths(graph, start):
    queue = [(0, start)]
    distances = {start: 0}
    parent = {}
    while queue:
        distance, node = heapq.heappop(queue)
        if distance != distances[node]:
            continue
        for next_node, length in graph[node].items():
            step = distance + length
            if step < distances.get(next_node, float("inf")):
                distances[next_node] = step
                parent[next_node] = node
                heapq.heappush(queue, (step, next_node))
    return distances, parent


def build(osm_path):
    records = json.loads(osm_path.read_text(encoding="utf-8"))["elements"]
    poi = json.loads(OSM_PATH.read_text(encoding="utf-8"))
    legacy_catalog = json.loads((ROOT / "data/catalog.json").read_text(encoding="utf-8"))
    origins = [n for n in legacy_catalog["campus_nodes"] if n["kind"] in {"CLASSROOM", "GATE"}]
    places = [dict(node=f"osm-{p['osm_type']}-{p['osm_id']}", label=p["name"], kind="STORE",
                   lat=p["lat"], lng=p["lng"]) for p in poi["places"]]
    endpoints = {
        p["node"]: {key: p[key] for key in ("node", "label", "kind", "lat", "lng")}
        for p in origins + places
    }

    coords = {str(e["id"]): (e["lat"], e["lon"]) for e in records if e["type"] == "node"}
    graph = defaultdict(dict)
    labels = {}
    for e in records:
        if e["type"] != "way" or not walkable(e.get("tags", {})):
            continue
        nodes = [str(n) for n in e["nodes"]]
        label = e["tags"].get("name")
        for a, b in zip(nodes, nodes[1:]):
            if a not in coords or b not in coords or a == b:
                continue
            length = meters(coords[a], coords[b])
            graph[a][b] = graph[b][a] = length
            if label:
                labels.setdefault(a, label)
                labels.setdefault(b, label)

    d3 = endpoints["D3"]
    start = min(graph, key=lambda node: meters(coords[node], (d3["lat"], d3["lng"])))
    reachable, _ = shortest_paths(graph, start)
    for key, point in endpoints.items():
        position = point["lat"], point["lng"]
        nearest = min(reachable, key=lambda node: meters(coords[node], position))
        distance = meters(coords[nearest], position)
        if distance > 90:
            raise ValueError(f"{key} is {distance} m from the campus walking network")
        graph[key][nearest] = graph[nearest][key] = distance

    edges = {}
    for origin in origins:
        start = origin["node"]
        _, parent = shortest_paths(graph, start)
        for place in places:
            node = place["node"]
            while node != start:
                previous = parent[node]
                a, b = sorted((previous, node))
                edges[(a, b)] = graph[a][b]
                node = previous

    nodes = dict(endpoints)
    for node in {n for pair in edges for n in pair} - nodes.keys():
        lat, lng = coords[node]
        nodes[node] = dict(node=node, label=labels.get(node, ""), kind="JUNCTION", lat=lat, lng=lng)
    data = dict(source=poi["source"], license=poi["license"], nodes=[nodes[n] for n in sorted(nodes)],
                paths=[dict(node_a=a, node_b=b, meters=m) for (a, b), m in sorted(edges.items())])
    WALK_PATH.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(nodes)} nodes, {len(edges)} walking edges")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("osm_path", type=Path)
    build(parser.parse_args().osm_path)
