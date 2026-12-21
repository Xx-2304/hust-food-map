"""Reconstruct only the workload visible at each order or student lookup."""

import heapq
import json
from collections import defaultdict, namedtuple
from pathlib import Path


def campus_routes(db):
    graph = defaultdict(list)
    for a, b, meters in db.execute("SELECT node_a,node_b,meters FROM paths"):
        graph[a].append((b, meters))
        graph[b].append((a, meters))
    stores = dict(db.execute("SELECT node,store FROM stores"))
    origins = db.execute("SELECT node FROM campus_nodes WHERE kind IN ('CLASSROOM','GATE')")
    for (origin,) in origins:
        queue = [(0, origin, [origin])]
        seen = set()
        while queue:
            meters, node, route = heapq.heappop(queue)
            if node in seen:
                continue
            seen.add(node)
            if node in stores:
                yield origin, stores[node], meters, round(meters / 1.2), json.dumps(route)
            for neighbor, length in graph[node]:
                if neighbor not in seen:
                    heapq.heappush(queue, (meters + length, neighbor, route + [neighbor]))


def workload(orders, now, lanes):
    """Prior orders are in FIFO order. Future starts and finishes are unobserved."""
    recent = [o for o in orders if o.placed_s > now - 900]
    done = [o for o in orders if now - 900 < o.finished_s <= now]
    # A completed order's actual service time becomes observable at handoff.
    factor = 1.0
    avg_wait = avg_service = None
    if done:
        service = sum(o.finished_s - o.started_s for o in done)
        factor = service / sum(o.expected_service_s for o in done)
        avg_wait = sum(o.started_s - o.placed_s for o in done) / len(done)
        avg_service = service / len(done)

    free_in = [0] * lanes
    waiting = []
    portions = 0
    for order in orders:
        if order.finished_s <= now:
            continue
        portions += order.portions
        service_s = round(order.expected_service_s * factor)
        if order.started_s <= now:
            free_in[order.lane - 1] = max(1, order.started_s + service_s - now)
        else:
            waiting.append(service_s)
    busy = sum(delay > 0 for delay in free_in)
    heapq.heapify(free_in)
    for duration in waiting:
        heapq.heapreplace(free_in, free_in[0] + duration)
    return (sum(o.placed_s > now - 300 for o in recent), len(recent), len(done),
            avg_wait, avg_service, busy + len(waiting), portions, len(waiting),
            lanes, busy, sum(free_in), free_in[0], factor)


def snapshot_rows(db):
    by_store = defaultdict(list)
    rows = db.execute("""
        SELECT run,store,order_id,placed_s,expected_service_s,portions,lane,started_s,finished_s
        FROM order_summary ORDER BY run,store,placed_s,seq
    """)
    order_type = namedtuple("Order", [column[0] for column in rows.description])
    for row in rows:
        order = order_type(*row)
        by_store[order.run, order.store].append(order)

    for run, store, lanes, dataset in db.execute("""
        SELECT run,store,lanes,json_extract(config,'$.dataset')
        FROM conditions JOIN stores USING(store) JOIN runs USING(run)
    """):
        orders = by_store[run, store]
        for index, order in enumerate(orders):
            # Same-second arrivals use seq to exclude the current and subsequent baskets.
            yield (run, store, order.placed_s, order.order_id,
                   *workload(orders[:index], order.placed_s, lanes))
        times = range(0, 11 * 3600, 300) if dataset == "history" else (0, 300, 600, 900)
        for now in times:
            arrived = [order for order in orders if order.placed_s <= now]
            yield (run, store, now, None, *workload(arrived, now, lanes))


def add_context(db):
    """Populate a fresh history build or migrate a v3 reference fixture."""
    version = db.execute("PRAGMA user_version").fetchone()[0]
    if version == 3:
        db.executescript(Path(__file__).with_suffix(".sql").read_text(encoding="utf-8"))
    elif version != 4:
        raise ValueError("Expected a v3 or v4 database")
    db.executemany("INSERT INTO campus_routes VALUES (?,?,?,?,?)", campus_routes(db))
    db.executemany("""
        INSERT INTO store_snapshots VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    """, snapshot_rows(db))
