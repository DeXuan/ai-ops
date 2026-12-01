import datetime as dt
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from collect import preselect, minimal_ideas, build_one_prompt, load_seen, update_seen, save_cache, load_cache  # noqa: E402


def item(source, title, kind="story", score=0, comments=0, summary=""):
    return {"source": source, "title": title, "kind": kind, "score": score, "comments": comments, "summary": summary, "url": f"https://x/{title}"}


class PreselectTest(unittest.TestCase):
    def test_one_per_source_and_ask_first(self):
        items = [
            item("HN", "Funding round raises $10M", score=500),
            item("HN", "Ask HN: How do you track receipts?", kind="ask", score=10, comments=40),
            item("GitHub", "owner/repo", kind="repo", score=80),
            item("ProductHunt", "Receipt app", kind="product"),
        ]
        picks = preselect(items)
        self.assertEqual(len(picks), 3)
        self.assertEqual(len({p[1]["source"] for p in picks}), 3)
        self.assertIn("Ask HN", picks[0][1]["title"])

    def test_fills_when_only_one_source(self):
        items = [item("HN", f"Story {i}", score=i) for i in range(5)]
        picks = preselect(items)
        self.assertEqual(len(picks), 3)

    def test_minimal_and_prompt(self):
        items = [item("HN", "Ask HN: need a better budget", kind="ask", summary="I struggle")]
        picks = preselect(items)
        ideas = minimal_ideas(picks, items)
        self.assertEqual(len(ideas), 1)
        self.assertEqual(ideas[0]["evidence"][0]["url"], items[0]["url"])
        prompt = build_one_prompt(0, items[0], [])
        self.assertIn('"evidence": [0]', prompt)
        self.assertIn("第一个字符必须是 {", prompt)


class CacheTest(unittest.TestCase):
    def test_cache_roundtrip_and_expiry(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            save_cache(out, "HN", [{"url": "u", "title": "t"}], dt.date.today().isoformat())
            self.assertEqual(len(load_cache(out, "HN")), 1)
            save_cache(out, "HN", [{"url": "u2", "title": "t2"}], "2020-01-01")
            self.assertEqual(load_cache(out, "HN"), [])


class SeenTest(unittest.TestCase):
    def test_seen_roundtrip_and_prune(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            update_seen(out, [{"url": "https://old"}], "2020-01-01")
            update_seen(out, [{"url": "https://new"}], dt.date.today().isoformat())
            seen = load_seen(out)
            self.assertIn("https://new", seen)
            self.assertNotIn("https://old", seen)


if __name__ == "__main__":
    unittest.main()
