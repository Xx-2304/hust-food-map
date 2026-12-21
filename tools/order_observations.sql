-- A point-in-time observation reveals only the current event and placement context.
-- An immediate start is simultaneous with PLACED, so it adds no new observation.
CREATE VIEW order_observations AS
WITH milestones AS (
    SELECT order_id,'PLACED' AS stage,placed_s AS at_s FROM orders
    UNION ALL
    SELECT order_id,'PREPARING',started_s FROM order_service JOIN orders USING(order_id)
    WHERE started_s>placed_s
    UNION ALL
    SELECT order_id,'READY',ready_s FROM order_service WHERE ready_s IS NOT NULL
)
SELECT o.order_id, o.store, json_extract(r.config,'$.split') AS split,
       strftime('%Y-%m-%dT%H:%M:%SZ',r.start_utc+m.at_s,'unixepoch') AS as_of_at,
       m.stage, m.at_s-o.placed_s AS elapsed_s,
       (SELECT json_group_object(item,qty) FROM order_items i
        WHERE i.order_id=o.order_id) AS basket,
       s.pending_orders AS pending_orders_at_order,
       s.pending_portions AS pending_portions_at_order,
       s.busy_stations AS busy_stations_at_order,
       s.active_stations AS active_stations_at_order,
       s.orders_last_15min AS orders_last_15min_at_order,
       s.avg_service_last_15min_s AS avg_service_last_15min_s_at_order,
       s.estimated_queue_s AS estimated_queue_s_at_order
FROM milestones m JOIN orders o USING(order_id)
JOIN runs r ON r.run=o.run
LEFT JOIN store_snapshots s ON s.order_id=o.order_id;

-- Only join these outcomes after constructing features for a past observation.
CREATE VIEW order_labels AS
SELECT order_id, ready_at, completed_at, target_ready_s, target_completed_s
FROM training_orders;
