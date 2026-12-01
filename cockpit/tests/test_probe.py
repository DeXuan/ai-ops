import http.server
import sys
import threading
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from probe import run  # noqa: E402


class Handler(http.server.BaseHTTPRequestHandler):
    def do_HEAD(self):  # noqa: N802
        if self.path.startswith("/ok"):
            self.send_response(200)
        elif self.path.startswith("/missing"):
            self.send_response(404)
        else:
            self.send_response(500)
        self.end_headers()

    def log_message(self, *args):  # noqa: D102
        pass


class ProbeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_probe_status_and_failure_streak(self):
        apps = [{"id": "ok"}, {"id": "missing"}, {"id": "error"}]
        previous = {"apps": {"missing": {"consecutive_failures": 2, "last_ok_at": "2026-11-01"}}}
        data = run(
            apps,
            f"http://127.0.0.1:{self.port}",
            timeout=2,
            workers=3,
            previous=previous,
        )
        self.assertEqual(data["totals"]["apps"], 3)
        self.assertEqual(data["totals"]["ok"], 1)
        self.assertEqual(data["totals"]["failed"], 2)
        self.assertTrue(data["apps"]["ok"]["ok"])
        self.assertEqual(data["apps"]["missing"]["status_code"], 404)
        self.assertEqual(data["apps"]["missing"]["consecutive_failures"], 3)
        self.assertEqual(data["apps"]["error"]["status_code"], 500)
        self.assertEqual(data["apps"]["error"]["consecutive_failures"], 1)


if __name__ == "__main__":
    unittest.main()
