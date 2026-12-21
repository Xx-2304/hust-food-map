-- SQLite v4 schema for HUST Food Map V1 (10 stores on WGS84 HUST walking graph)

CREATE TABLE campus_nodes (
    node TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('CLASSROOM', 'GATE', 'JUNCTION', 'STORE')),
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    x_m INTEGER NOT NULL DEFAULT 0,
    y_m INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE stores (
    store TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    lanes INTEGER NOT NULL CHECK(lanes > 0),
    opens_local TEXT NOT NULL,
    closes_local TEXT NOT NULL,
    handoff_s INTEGER NOT NULL DEFAULT 30 CHECK(handoff_s > 0),
    store_type TEXT NOT NULL,
    node TEXT NOT NULL REFERENCES campus_nodes(node)
) STRICT;

CREATE TABLE menu (
    item TEXT PRIMARY KEY,
    store TEXT NOT NULL REFERENCES stores(store),
    name TEXT NOT NULL,
    price_vnd INTEGER NOT NULL CHECK(price_vnd >= 0),
    required_vnd INTEGER NOT NULL DEFAULT 0 CHECK(required_vnd >= 0),
    service_s INTEGER NOT NULL CHECK(service_s > 0),
    category TEXT NOT NULL
) STRICT;
CREATE UNIQUE INDEX menu_key ON menu(store, item);

CREATE TABLE paths (
    node_a TEXT NOT NULL REFERENCES campus_nodes(node),
    node_b TEXT NOT NULL REFERENCES campus_nodes(node),
    meters INTEGER NOT NULL CHECK(meters > 0),
    PRIMARY KEY(node_a, node_b)
) STRICT;

CREATE TABLE campus_routes (
    origin TEXT NOT NULL REFERENCES campus_nodes(node),
    store TEXT NOT NULL REFERENCES stores(store),
    meters INTEGER NOT NULL CHECK(meters >= 0),
    walk_s INTEGER NOT NULL CHECK(walk_s >= 0),
    route_nodes TEXT NOT NULL CHECK(json_valid(route_nodes)),
    PRIMARY KEY(origin, store)
) STRICT;

CREATE TABLE runs (
    run TEXT PRIMARY KEY,
    seed INTEGER NOT NULL,
    start_utc INTEGER NOT NULL,
    config TEXT NOT NULL CHECK(json_valid(config))
) STRICT;

CREATE TABLE conditions (
    run TEXT NOT NULL REFERENCES runs(run),
    store TEXT NOT NULL REFERENCES stores(store),
    is_open INTEGER NOT NULL CHECK(is_open IN (0, 1)),
    PRIMARY KEY(run, store)
) STRICT;

CREATE TABLE sold_out (
    run TEXT NOT NULL REFERENCES runs(run),
    item TEXT NOT NULL REFERENCES menu(item),
    PRIMARY KEY(run, item)
) STRICT;

CREATE TABLE orders (
    order_id TEXT PRIMARY KEY NOT NULL,
    run TEXT NOT NULL,
    seq INTEGER NOT NULL CHECK(seq > 0),
    store TEXT NOT NULL,
    placed_s INTEGER NOT NULL CHECK(placed_s >= 0),
    handoff_s INTEGER NOT NULL CHECK(handoff_s > 0),
    UNIQUE(run, seq),
    UNIQUE(order_id, store),
    FOREIGN KEY(run, store) REFERENCES conditions(run, store)
) STRICT;

CREATE TABLE order_items (
    order_id TEXT NOT NULL,
    store TEXT NOT NULL,
    item TEXT NOT NULL,
    qty INTEGER NOT NULL CHECK(qty > 0),
    unit_vnd INTEGER NOT NULL CHECK(unit_vnd >= 0),
    unit_prep_s INTEGER NOT NULL CHECK(unit_prep_s > 0),
    PRIMARY KEY(order_id, item),
    FOREIGN KEY(order_id, store) REFERENCES orders(order_id, store),
    FOREIGN KEY(store, item) REFERENCES menu(store, item)
) STRICT;

CREATE TABLE order_service (
    order_id TEXT PRIMARY KEY NOT NULL REFERENCES orders(order_id),
    lane INTEGER NOT NULL CHECK(lane > 0),
    started_s INTEGER NOT NULL CHECK(started_s >= 0),
    finished_s INTEGER NOT NULL CHECK(finished_s > started_s),
    ready_s INTEGER CHECK(ready_s IS NULL OR (ready_s >= started_s AND ready_s <= finished_s))
) STRICT;

-- A NULL order_id denotes a public snapshot, not a training observation.
CREATE TABLE store_snapshots (
    run TEXT NOT NULL,
    store TEXT NOT NULL,
    as_of_s INTEGER NOT NULL,
    order_id TEXT UNIQUE,
    orders_last_5min INTEGER NOT NULL,
    orders_last_15min INTEGER NOT NULL,
    completed_last_15min INTEGER NOT NULL,
    avg_wait_last_15min_s REAL,
    avg_service_last_15min_s REAL,
    pending_orders INTEGER NOT NULL,
    pending_portions INTEGER NOT NULL,
    queued_orders INTEGER NOT NULL,
    active_stations INTEGER NOT NULL CHECK(active_stations > 0),
    busy_stations INTEGER NOT NULL CHECK(busy_stations BETWEEN 0 AND active_stations),
    backlog_work_s INTEGER NOT NULL CHECK(backlog_work_s >= 0),
    estimated_queue_s INTEGER NOT NULL CHECK(estimated_queue_s >= 0),
    service_factor REAL NOT NULL CHECK(service_factor > 0),
    CHECK(pending_orders = queued_orders + busy_stations),
    FOREIGN KEY(run, store) REFERENCES conditions(run, store),
    FOREIGN KEY(order_id, store) REFERENCES orders(order_id, store)
) STRICT;
CREATE UNIQUE INDEX public_snapshots ON store_snapshots(run, store, as_of_s)
    WHERE order_id IS NULL;

CREATE VIEW order_totals AS
SELECT o.order_id, o.run, o.seq, o.store, o.placed_s,
       count(*) AS item_count, sum(i.qty) AS portions,
       sum(i.qty * i.unit_vnd) AS total_vnd,
       sum(i.qty * i.unit_prep_s) + o.handoff_s AS expected_service_s
FROM orders o JOIN order_items i USING(order_id) GROUP BY o.order_id;

CREATE VIEW order_summary AS
SELECT t.*, s.lane, s.started_s, s.finished_s,
       s.started_s - t.placed_s AS queue_s,
       s.finished_s - s.started_s AS observed_service_s,
       s.finished_s - t.placed_s AS total_s,
       s.ready_s,
       strftime('%Y-%m-%dT%H:%M:%SZ', r.start_utc + t.placed_s, 'unixepoch') AS ordered_at,
       strftime('%Y-%m-%dT%H:%M:%SZ', r.start_utc + s.started_s, 'unixepoch') AS started_at,
       strftime('%Y-%m-%dT%H:%M:%SZ', r.start_utc + s.ready_s, 'unixepoch') AS ready_at,
       strftime('%Y-%m-%dT%H:%M:%SZ', r.start_utc + s.finished_s, 'unixepoch') AS completed_at,
       s.ready_s - t.placed_s AS time_to_ready_s
FROM order_totals t JOIN runs r USING(run) LEFT JOIN order_service s USING(order_id);

CREATE VIEW order_events AS
SELECT order_id, 'PLACED' AS event, placed_s AS at_s, ordered_at AS event_at FROM order_summary
UNION ALL SELECT order_id, 'PREPARING', started_s, started_at FROM order_summary WHERE started_s IS NOT NULL
UNION ALL SELECT order_id, 'READY', ready_s, ready_at FROM order_summary WHERE ready_s IS NOT NULL
UNION ALL SELECT order_id, 'SERVED', finished_s, completed_at FROM order_summary WHERE finished_s IS NOT NULL;

CREATE VIEW training_orders AS
SELECT t.order_id, json_extract(r.config, '$.source') AS source,
       json_extract(r.config, '$.split') AS split, t.store,
       t.ordered_at, t.started_at, t.ready_at, t.completed_at,
       (CAST(strftime('%w', t.ordered_at, '+7 hours') AS INTEGER) + 6) % 7 AS weekday,
       CAST(strftime('%H', t.ordered_at, '+7 hours') AS INTEGER) * 60
           + CAST(strftime('%M', t.ordered_at, '+7 hours') AS INTEGER) AS minute_of_day,
       t.item_count, t.portions, t.total_vnd,
       t.time_to_ready_s AS target_ready_s, t.total_s AS target_completed_s
FROM order_summary t JOIN runs r USING(run)
WHERE json_extract(r.config, '$.dataset') = 'history'
  AND t.placed_s <= t.started_s AND t.started_s <= t.ready_s AND t.ready_s <= t.finished_s;

CREATE VIEW training_context AS
SELECT t.*, t.weekday >= 5 AS is_weekend, t.minute_of_day / 15 AS slot_15min,
       s.orders_last_5min, s.orders_last_15min, s.completed_last_15min,
       s.avg_wait_last_15min_s, s.avg_service_last_15min_s,
       s.pending_orders, s.pending_portions, s.queued_orders,
       s.active_stations, s.busy_stations, s.backlog_work_s, s.estimated_queue_s,
       s.service_factor,
       CAST(round(o.expected_service_s * s.service_factor) AS INTEGER) AS estimated_service_s,
       s.estimated_queue_s + CAST(round(o.expected_service_s * s.service_factor) AS INTEGER)
           AS estimated_total_s
FROM training_orders t
JOIN order_totals o USING(order_id)
JOIN store_snapshots s ON s.order_id = o.order_id AND s.run = o.run AND s.store = o.store;

CREATE VIEW student_options AS
WITH choices AS (
    SELECT s.run, s.as_of_s, r.start_utc + s.as_of_s AS as_of_epoch,
           p.origin, p.meters, p.walk_s, p.route_nodes,
           s.store, b.name AS store_name, b.store_type, b.node, b.opens_local, b.closes_local,
           m.item, m.name AS item_name, m.category, m.price_vnd + m.required_vnd AS total_vnd,
           c.is_open
               AND strftime('%H:%M', r.start_utc + s.as_of_s, 'unixepoch', '+7 hours') >= b.opens_local
               AND strftime('%H:%M', r.start_utc + s.as_of_s, 'unixepoch', '+7 hours') < b.closes_local
               AS is_open,
           so.item IS NOT NULL AS is_sold_out,
           s.pending_orders, s.pending_portions, s.active_stations, s.busy_stations,
           s.estimated_queue_s, max(0, s.estimated_queue_s - p.walk_s) AS wait_at_store_s,
           CAST(round(m.service_s * s.service_factor) AS INTEGER) AS estimated_service_s
    FROM store_snapshots s JOIN runs r USING(run) JOIN conditions c USING(run, store)
    JOIN stores b USING(store) JOIN menu m USING(store) JOIN campus_routes p USING(store)
    LEFT JOIN sold_out so ON so.run = s.run AND so.item = m.item
    WHERE s.order_id IS NULL
), timed AS (
    SELECT *, is_open AND NOT is_sold_out
           AND strftime('%H:%M', as_of_epoch + walk_s, 'unixepoch', '+7 hours') < closes_local
           AS is_available
    FROM choices
)
SELECT *, strftime('%Y-%m-%dT%H:%M:%SZ', as_of_epoch, 'unixepoch') AS as_of_at,
       CASE WHEN is_available THEN walk_s + wait_at_store_s + estimated_service_s END AS total_s,
       CASE WHEN is_available THEN strftime('%Y-%m-%dT%H:%M:%SZ',
           as_of_epoch + walk_s + wait_at_store_s + estimated_service_s, 'unixepoch') END AS estimated_completed_at
FROM timed;

PRAGMA user_version = 4;
