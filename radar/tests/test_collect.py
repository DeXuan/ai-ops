import datetime as dt
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from collect import (  # noqa: E402
    preselect,
    load_interests,
    minimal_ideas,
    build_one_prompt,
    build_detail_prompt,
    hn_item_id,
    load_seen,
    update_seen,
    save_cache,
    load_cache,
    main,
)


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

    def test_interest_boost(self):
        items = [
            item("HN", "A random story", score=10),
            item("HN", "AI agent for receipts", score=10),
            item("GitHub", "owner/repo", kind="repo", score=5),
        ]
        picks = preselect(items, interests=["AI"])
        self.assertEqual(picks[0][1]["title"], "AI agent for receipts")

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


class MainFlowTest(unittest.TestCase):
    def test_main_no_llm_writes_payload_and_seen(self):
        fixture = [
            {
                "source": source,
                "kind": "story",
                "title": f"{source} item {i}",
                "url": f"https://example.com/{source}/{i}",
                "summary": "a real user pain",
                "score": 10 + i,
                "comments": 2,
                "created": "",
            }
            for source, i in (("HN", 0), ("GitHub", 1), ("ProductHunt", 2))
        ]
        with tempfile.TemporaryDirectory() as tmp, patch(
            "collect.collect_hn", return_value=fixture
        ), patch("collect.collect_github", return_value=fixture), patch(
            "collect.collect_producthunt", return_value=fixture
        ):
            argv = ["collect.py", "--no-llm", "--out", tmp]
            with patch.object(sys, "argv", argv):
                self.assertEqual(main(), 0)
            data = json.loads((Path(tmp) / "latest.json").read_text(encoding="utf-8"))
            self.assertEqual(data["schema_version"], 2)
            self.assertEqual(len(data["ideas"]), 3)
            self.assertTrue((Path(tmp) / "seen.json").exists())
            self.assertTrue((Path(tmp) / "feed.xml").exists())


class CommentPromptTest(unittest.TestCase):
    def test_hn_item_id(self):
        self.assertEqual(hn_item_id("https://news.ycombinator.com/item?id=123"), "123")
        self.assertEqual(hn_item_id("https://example.com/x"), "")
        self.assertEqual(hn_item_id(""), "")

    def test_community_is_in_prompts(self):
        item = {
            "source": "HN",
            "title": "Ask HN: receipts",
            "summary": "pain",
            "url": "https://news.ycombinator.com/item?id=1",
            "score": 10,
            "comments": 5,
            "community": ["comment one", "comment two"],
        }
        picks = [(0, item, "reason")]
        batch = build_detail_prompt(picks, [])
        single = build_one_prompt(0, item, [])
        self.assertIn("comment one", batch)
        self.assertIn("comment one", single)


class InterestsTest(unittest.TestCase):
    def test_load_interests(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "interests.json"
            p.write_text('{"tags":["AI","财务","AI",""]}', encoding="utf-8")
            self.assertEqual(load_interests(p), ["AI", "财务", "AI"])
            self.assertEqual(load_interests(Path(tmp) / "missing.json"), [])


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
