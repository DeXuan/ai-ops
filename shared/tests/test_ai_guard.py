import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from ai_guard import GuardError, RateLimiter, sanitize_payload  # noqa: E402


class GuardTest(unittest.TestCase):
    def test_allows_and_clamps(self):
        out = sanitize_payload(
            {"model": "gpt-4o-mini", "messages": [{"role": "user", "content": "hi"}], "max_tokens": 99999}
        )
        self.assertEqual(out["max_tokens"], 2000)
        self.assertFalse(out["stream"])

    def test_rejects_disallowed_model(self):
        with self.assertRaises(GuardError):
            sanitize_payload({"model": "expensive", "messages": [{"role": "user", "content": "x"}]})

    def test_rejects_missing_messages(self):
        with self.assertRaises(GuardError):
            sanitize_payload({"model": "gpt-4o-mini", "messages": []})

    def test_rate_limiter(self):
        limiter = RateLimiter(2)
        self.assertTrue(limiter.allow("ip", now=0))
        self.assertTrue(limiter.allow("ip", now=1))
        self.assertFalse(limiter.allow("ip", now=2))
        self.assertTrue(limiter.allow("ip", now=61.1))
        self.assertTrue(limiter.allow("other", now=2))


if __name__ == "__main__":
    unittest.main()
