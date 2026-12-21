-- Synthetic map coordinates in metres. IDs also identify vertices in paths.
CREATE TABLE campus_nodes (
    node TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    kind TEXT NOT NULL,
    x_m INTEGER NOT NULL,
    y_m INTEGER NOT NULL
) STRICT;
INSERT INTO campus_nodes VALUES
    ('D3','Giảng đường D3','CLASSROOM',0,0),
    ('GATE','Cổng trường','GATE',288,-72),
    ('J','Ngã rẽ J','JUNCTION',144,0),
    ('K','Ngã rẽ K','JUNCTION',288,0),
    ('A','Quầy A','STORE',144,72),
    ('B','Quầy B','STORE',504,0),
    ('C','Quầy C','STORE',288,72);

CREATE TABLE campus_routes (
    origin TEXT REFERENCES campus_nodes,
    store TEXT REFERENCES stores,
    meters INTEGER NOT NULL CHECK(meters >= 0),
    walk_s INTEGER NOT NULL CHECK(walk_s >= 0),
    route_nodes TEXT NOT NULL CHECK(json_valid(route_nodes)),
    PRIMARY KEY(origin,store)
) STRICT;

ALTER TABLE stores ADD COLUMN store_type TEXT;
ALTER TABLE stores ADD COLUMN node TEXT REFERENCES campus_nodes;
UPDATE stores SET node=store, store_type=CASE store
    WHEN 'A' THEN 'Căng tin' WHEN 'B' THEN 'Quán ăn' WHEN 'C' THEN 'Quầy ăn nhanh' END;
ALTER TABLE menu ADD COLUMN category TEXT;
UPDATE menu SET category=CASE
    WHEN item IN ('B2','B3') THEN 'Bún'
    WHEN item IN ('C1','C2') THEN 'Bánh mì'
    WHEN item='C3' THEN 'Xôi' WHEN item='C4' THEN 'Bánh bao'
    ELSE 'Cơm' END;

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
    active_stations INTEGER NOT NULL CHECK(active_stations>0),
    busy_stations INTEGER NOT NULL CHECK(busy_stations BETWEEN 0 AND active_stations),
    backlog_work_s INTEGER NOT NULL CHECK(backlog_work_s >= 0),
    estimated_queue_s INTEGER NOT NULL CHECK(estimated_queue_s >= 0),
    service_factor REAL NOT NULL CHECK(service_factor>0),
    CHECK(pending_orders=queued_orders+busy_stations),
    FOREIGN KEY(run,store) REFERENCES conditions,
    FOREIGN KEY(order_id,store) REFERENCES orders(order_id,store)
) STRICT;
CREATE UNIQUE INDEX public_snapshots ON store_snapshots(run,store,as_of_s)
    WHERE order_id IS NULL;

CREATE VIEW training_context AS
SELECT t.*, t.weekday >= 5 AS is_weekend, t.minute_of_day / 15 AS slot_15min,
       s.orders_last_5min,s.orders_last_15min,s.completed_last_15min,
       s.avg_wait_last_15min_s,s.avg_service_last_15min_s,
       s.pending_orders,s.pending_portions,s.queued_orders,
       s.active_stations,s.busy_stations,s.backlog_work_s,s.estimated_queue_s,
       s.service_factor,
       CAST(round(o.expected_service_s*s.service_factor) AS INTEGER) AS estimated_service_s,
       s.estimated_queue_s + CAST(round(o.expected_service_s*s.service_factor) AS INTEGER)
           AS estimated_total_s
FROM training_orders t
JOIN order_totals o USING(order_id)
JOIN store_snapshots s ON s.order_id=o.order_id AND s.run=o.run AND s.store=o.store;

CREATE VIEW student_options AS
WITH choices AS (
    SELECT s.run,s.as_of_s,r.start_utc+s.as_of_s AS as_of_epoch,
           p.origin,p.meters,p.walk_s,p.route_nodes,
           s.store,b.name AS store_name,b.store_type,b.node,b.opens_local,b.closes_local,
           m.item,m.name AS item_name,m.category,m.price_vnd+m.required_vnd AS total_vnd,
           c.is_open
               AND strftime('%H:%M',r.start_utc+s.as_of_s,'unixepoch','+7 hours')>=b.opens_local
               AND strftime('%H:%M',r.start_utc+s.as_of_s,'unixepoch','+7 hours')<b.closes_local
               AS is_open,
           so.item IS NOT NULL AS is_sold_out,
           s.pending_orders,s.pending_portions,s.active_stations,s.busy_stations,
           s.estimated_queue_s, max(0,s.estimated_queue_s-p.walk_s) AS wait_at_store_s,
           CAST(round(m.service_s*s.service_factor) AS INTEGER) AS estimated_service_s
    FROM store_snapshots s JOIN runs r USING(run) JOIN conditions c USING(run,store)
    JOIN stores b USING(store) JOIN menu m USING(store) JOIN campus_routes p USING(store)
    LEFT JOIN sold_out so ON so.run=s.run AND so.item=m.item
    WHERE s.order_id IS NULL
), timed AS (
    SELECT *, is_open AND NOT is_sold_out
           AND strftime('%H:%M',as_of_epoch+walk_s,'unixepoch','+7 hours')<closes_local
           AS is_available
    FROM choices
)
SELECT *, strftime('%Y-%m-%dT%H:%M:%SZ',as_of_epoch,'unixepoch') AS as_of_at,
       CASE WHEN is_available THEN walk_s+wait_at_store_s+estimated_service_s END AS total_s,
       CASE WHEN is_available THEN strftime('%Y-%m-%dT%H:%M:%SZ',
           as_of_epoch+walk_s+wait_at_store_s+estimated_service_s,'unixepoch') END AS estimated_completed_at
FROM timed;
PRAGMA user_version=4;
