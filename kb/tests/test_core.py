import sys
import tempfile
import unittest
from pathlib import Path

KB = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(KB))

import core  # noqa: E402
import ingest  # noqa: E402
import search  # noqa: E402
import store  # noqa: E402


class CoreTest(unittest.TestCase):
    def test_chunk_keeps_heading(self):
        text = "# 标题\n\n第一段内容。" + "这是一段比较长的内容。" * 40
        chunks = core.chunk_text(text, max_chars=120, overlap=20)
        self.assertGreaterEqual(len(chunks), 2)
        self.assertTrue(all(c["heading"] == "标题" for c in chunks))

    def test_rrf(self):
        fused = core.rrf_fuse([1, 2], [2, 3])
        self.assertEqual(fused[0][0], 2)

    def test_tokenize(self):
        tokens = core.tokenize_for_fts("报销 流程")
        self.assertIn("报销", tokens)


class IngestSearchTest(unittest.TestCase):
    def test_ingest_and_search(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "docs"
            root.mkdir()
            (root / "a.md").write_text("# 报销流程\n\n发票需要在月底前提交给财务。\n", encoding="utf-8")
            (root / "b.md").write_text("# 其他\n\n今天天气不错。\n", encoding="utf-8")
            db = Path(tmp) / "kb.sqlite"
            stats = ingest.ingest(str(root), str(db), embed=False)
            self.assertEqual(stats["added"], 2)
            conn = store.connect(db)
            try:
                store.init_db(conn)
                results = search.search(conn, "报销", k=5)
                self.assertTrue(results)
                self.assertIn("报销", results[0]["heading"] + results[0]["text"])
                self.assertGreaterEqual(store.stats(conn)["chunks"], 2)
            finally:
                conn.close()


if __name__ == "__main__":
    unittest.main()
