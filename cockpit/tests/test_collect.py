import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from collect import collect  # noqa: E402

FIX = Path(__file__).resolve().parent / "fixtures"


class CollectTest(unittest.TestCase):
    def setUp(self):
        self.data = collect(
            str(FIX / "apps.json"),
            str(FIX / "logs"),
            30,
            __import__("datetime").datetime.fromisoformat("2026-12-01T12:00:00+08:00"),
            [],
            internal_hosts=("example.com",),
            home_path=str(FIX / "portal.html"),
            catalog_path=str(FIX / "catalog.html"),
        )
        self.by_id = {a["id"]: a for a in self.data["apps"]}

    def test_requests_and_status(self):
        self.assertEqual(self.by_id["agora"]["requests_30d"], 6)
        self.assertEqual(self.by_id["agora"]["errors_30d"], 1)
        self.assertEqual(self.by_id["agora"]["unique_30d"], 6)
        self.assertEqual(self.by_id["agora"]["status"], "active")
        self.assertEqual(self.by_id["ledger"]["status"], "low")
        self.assertEqual(self.by_id["ledger"]["requests_30d"], 3)
        self.assertEqual(self.by_id["ledger"]["requests_prev7"], 2)
        self.assertEqual(self.by_id["ledger"]["delta_7d"], -50.0)
        self.assertEqual(self.by_id["zero-app"]["status"], "zero")
        self.assertEqual(self.by_id["metro3d"]["requests_30d"], 1)

    def test_bot_and_referer(self):
        self.assertEqual(self.by_id["agora"]["bot_share"], 16.7)
        self.assertEqual(self.by_id["agora"]["referers"].get("internal"), 1)
        self.assertEqual(self.by_id["agora"]["referers"].get("direct"), 5)
        self.assertEqual(self.by_id["ledger"]["referers"].get("external"), 1)

    def test_unknown_and_portal(self):
        self.assertEqual(self.data["unknown"], [{"id": "newthing", "requests_30d": 1}])
        self.assertEqual(self.data["portal"]["requests_30d"], 1)
        self.assertEqual(self.data["totals"]["requests_30d"], 12)

    def test_inbound_links_and_action(self):
        self.assertEqual(self.by_id["agora"]["inbound_links"], 3)
        self.assertEqual(self.by_id["agora"]["home_inbound"], 2)
        self.assertEqual(self.by_id["agora"]["catalog_inbound"], 1)
        self.assertEqual(self.by_id["agora"]["action"], "active")
        self.assertEqual(self.by_id["ledger"]["inbound_links"], 1)
        self.assertEqual(self.by_id["ledger"]["action"], "low")
        self.assertEqual(self.by_id["zero-app"]["inbound_links"], 1)
        self.assertEqual(self.by_id["zero-app"]["home_inbound"], 0)
        self.assertEqual(self.by_id["zero-app"]["action"], "catalog_only")
        self.assertEqual(self.by_id["metro3d"]["action"], "low")
        self.assertEqual(self.data["totals"]["apps_orphan"], 0)
        self.assertEqual(self.data["totals"]["apps_catalog_only"], 1)
        self.assertEqual(self.data["totals"]["apps_hidden"], 0)
        self.assertEqual(self.data["totals"]["apps_linked"], 4)
        self.assertEqual(self.data["totals"]["inbound_links"], 6)

    def test_window_excludes_old_lines(self):
        self.assertEqual(self.data["lines_scanned"], 14)
        self.assertEqual(self.data["lines_in_window"], 13)
        self.assertEqual(self.by_id["agora"]["requests_7d"], 6)
        self.assertEqual(len(self.by_id["agora"]["trend_14d"]), 14)
        self.assertEqual(len(self.by_id["agora"]["trend_30d"]), 30)
        self.assertEqual(sum(self.by_id["agora"]["trend_30d"]), 6)


if __name__ == "__main__":
    unittest.main()
