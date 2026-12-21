import csv
import sqlite3
import unittest
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace

from tools.build_order_history import SAMPLE, build, copy_catalog, daily_arrivals
from tools.student_context import workload


class DailyDemandTest(unittest.TestCase):
    def test_observations_hide_future_milestones(self):
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        copy_catalog(db)
        views = {row[0] for row in db.execute("SELECT name FROM sqlite_schema")}
        self.assertIn("order_observations", views)
        db.execute("INSERT INTO runs VALUES ('demo',42,0,'{}')")
        for seq, start in [(1, 10), (2, 80)]:
            db.execute("INSERT INTO orders VALUES (?, 'demo', ?, 'A',10,30)", (str(seq), seq))
            db.execute("INSERT INTO order_service VALUES (?,1,?,?,?)",
                       (str(seq), start, start + 70, start + 60))
        rows = db.execute("""
            SELECT order_id,stage,elapsed_s FROM order_observations
            ORDER BY order_id,elapsed_s
        """).fetchall()
        self.assertEqual(rows, [('1','PLACED',0), ('1','READY',60),
                                ('2','PLACED',0), ('2','PREPARING',70), ('2','READY',130)])
        cols = {row[1] for row in db.execute("PRAGMA table_info(order_observations)")}
        self.assertFalse(cols & {'ready_at','completed_at','target_ready_s','target_completed_s'})

    def test_each_of_ten_stores_receives_at_least_100_orders_every_day(self):
        days = list(daily_arrivals())
        self.assertEqual(len(days), 90)
        for index, (day, _, arrivals) in enumerate(days):
            self.assertEqual(day, date(2026, 9, 22) + timedelta(days=index))
            for store in "ABCDEFGHIJ":
                self.assertGreaterEqual(sum(s == store for _, s in arrivals), 100)
        self.assertEqual(sum(len(arrivals) for _, _, arrivals in days), 100000)


class StudentContextTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        directory = TemporaryDirectory()
        cls.addClassCleanup(directory.cleanup)
        target = Path(directory.name)
        build(target)
        cls.csv_path = target / "training-orders.csv"
        cls.history = sqlite3.connect((target / "order-history.sqlite3").as_uri() + "?mode=ro", uri=True)
        cls.addClassCleanup(cls.history.close)
        cls.sample = sqlite3.connect(SAMPLE.as_uri() + "?mode=ro", uri=True)
        cls.addClassCleanup(cls.sample.close)

    def test_history_covers_all_stores_and_items(self):
        self.assertEqual(self.history.execute("SELECT count(*) FROM orders").fetchone()[0], 100000)
        self.assertEqual(self.history.execute("SELECT count(*) FROM stores").fetchone()[0], 10)
        self.assertEqual(self.history.execute("SELECT count(*) FROM campus_routes").fetchone()[0], 20)
        self.assertFalse(self.history.execute("PRAGMA foreign_key_check").fetchall())
        with self.csv_path.open(encoding="utf-8-sig") as stream:
            reader = csv.DictReader(stream)
            dishes = [name for name in reader.fieldnames if name.startswith("qty_")]
            self.assertEqual(len(dishes), 40)
            ids = set()
            stores_by_split = {}
            for row in reader:
                ids.add(row["order_id"])
                stores_by_split.setdefault(row["split"], set()).add(row["store"])
                self.assertEqual(sum(int(row[name]) for name in dishes), int(row["portions"]))
        self.assertEqual(len(ids), 100000)
        self.assertEqual(stores_by_split, {
            split: set("ABCDEFGHIJ") for split in ("train", "validation", "test")
        })

    def test_context_precedes_the_order(self):
        with self.csv_path.open(encoding="utf-8-sig") as stream:
            rows = csv.DictReader(stream)
            first = next(rows)
            self.assertEqual(first["orders_last_15min"], "0")
            self.assertEqual(first["avg_service_last_15min_s"], "")
            row = next(r for r in rows if r["pending_orders"] == "1" and r["active_stations"] == "1")
            self.assertEqual(row["busy_stations"], "1")
            self.assertEqual(row["queued_orders"], "0")

    def test_future_service_duration_is_not_visible(self):
        # B's first order started 2 s ago. Its 330 s estimate is known,
        # but its actual 352 s duration is still in the future.
        order = SimpleNamespace(placed_s=220, started_s=220, finished_s=572,
                                expected_service_s=330, lane=1, portions=2)
        with_original_finish = workload([order], 222, 1)
        self.assertEqual(with_original_finish[-2], 328)
        order.finished_s = 900
        self.assertEqual(workload([order], 222, 1), with_original_finish)

    def test_same_count_different_basket_changes_wait(self):
        views = dict(self.sample.execute("SELECT name,sql FROM sqlite_schema WHERE type='view'"))
        self.assertIn("student_options", views.keys())
        rows = self.sample.execute("""
            SELECT run,pending_orders,pending_portions,walk_s,wait_at_store_s,total_s
            FROM student_options WHERE origin='D3' AND item='A1' AND as_of_s=0
            AND run IN ('quiet','rush','group_rush') ORDER BY run
        """).fetchall()
        self.assertEqual(rows, [
            ("group_rush", 10, 14, 180, 960, 1320),
            ("quiet", 0, 0, 180, 0, 360),
            ("rush", 10, 10, 180, 720, 1080),
        ])

    def test_filters_distinguish_item_and_store_availability(self):
        names = {r[0] for r in self.sample.execute("SELECT name FROM sqlite_schema")}
        self.assertIn("student_options", names)
        rows = self.sample.execute("""
            SELECT run,item FROM student_options WHERE origin='D3' AND as_of_s=0
            AND run IN ('closed','sold','quiet') AND category='Cơm'
            AND store='A' AND is_available=1 AND total_vnd<=33000 ORDER BY run,item
        """).fetchall()
        self.assertEqual(rows, [('quiet','A1'), ('quiet','A2'), ('quiet','A4'),
                                ('sold','A2'), ('sold','A4')])
