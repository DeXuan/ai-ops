import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

KB = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(KB))

import import_bookmarks as ib  # noqa: E402

BOOKMARKS = """<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
  <DT><H3>书签栏</H3>
  <DL><p>
    <DT><A HREF="https://www.cnblogs.com/rag.html" ADD_DATE="1700000000">RAG 切块笔记</A>
    <DT><A HREF="https://github.com/openai/openai-python">openai-python</A>
    <DT><A HREF="https://support.huawei.com/enterprise/zh/doc/EDOC1">GaussDB 文档</A>
    <DT><A HREF="https://www.huaweicloud.com/product/gaussdb.html">GaussDB 产品页</A>
    <DT><A HREF="https://example.com/empty"></A>
    <DT><A HREF="https://app.huawei.com/esc/ticket?ticket=ST-123">工单</A>
    <DT><A HREF="http://127.0.0.1:8080/admin">本地管理</A>
    <DT><H3>AI平台</H3>
    <DL><p>
      <DT><A HREF="https://mp.weixin.qq.com/s/abc">大模型应用实践</A>
    </DL><p>
  </DL><p>
  <DT><H3>Learning</H3>
  <DL><p>
    <DT><A HREF="https://www.cnblogs.com/linux.html">Linux 排查</A>
    <DT><A HREF="https://www.runoob.com/linux">Linux 教程</A>
  </DL><p>
</DL><p>
</DL><p>
"""

ARTICLE = """<html><head><title>测试文章</title><style>.x{}</style></head>
<body><script>alert(1)</script><h1>标题</h1><p>这是正文第一段。</p>
<p>这是正文第二段，包含足够多的内容用于测试。</p></body></html>"""


class BookmarkParserTest(unittest.TestCase):
    def test_folder_hierarchy(self):
        items = ib.parse_bookmarks(BOOKMARKS)
        rag = next(x for x in items if "RAG" in x["title"])
        self.assertEqual(rag["folder"], "书签栏")
        ai = next(x for x in items if "大模型" in x["title"])
        self.assertEqual(ai["folder"], "书签栏/AI平台")
        learning = next(x for x in items if "Linux 排查" in x["title"])
        self.assertEqual(learning["folder"], "Learning")
        self.assertEqual(rag["add_date"], "1700000000")


class ClassifyTest(unittest.TestCase):
    def test_categories_and_skips(self):
        items = {x["title"]: x for x in ib.parse_bookmarks(BOOKMARKS) if x["title"]}
        self.assertEqual(ib.classify(items["RAG 切块笔记"])[0], "ReadLater")
        self.assertEqual(ib.classify(items["openai-python"])[0], "Dev")
        self.assertEqual(ib.classify(items["GaussDB 文档"])[0], "Work")
        self.assertEqual(ib.classify(items["大模型应用实践"])[0], "AI")
        self.assertEqual(ib.classify(items["Linux 排查"])[0], "Learning")
        self.assertEqual(ib.classify(items["工单"])[2], "session/token URL")
        self.assertEqual(ib.classify(items["本地管理"])[2], "localhost/private host")
        self.assertEqual(ib.classify({"title": "", "url": "https://x.test", "folder": ""})[0], "Skip")

    def test_extract_article_drops_script_and_style(self):
        title, body = ib.extract_article(ARTICLE.encode("utf-8"), "text/html; charset=utf-8")
        self.assertEqual(title, "测试文章")
        self.assertIn("这是正文第一段", body)
        self.assertNotIn("alert", body)
        self.assertNotIn(".x{}", body)


class _ArticleHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        body = ("<html><head><title>本地文章</title></head><body><p>" + "正文内容。" * 50 + "</p></body></html>").encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class ImportFlowTest(unittest.TestCase):
    def test_manifest_marks_work_skipped(self):
        with tempfile.TemporaryDirectory() as tmp:
            manifest = Path(tmp) / "manifest.json"
            stats = ib.import_bookmarks(
                BOOKMARKS,
                manifest_path=manifest,
                out_dir=Path(tmp) / "docs",
                categories=set(),
                limit=0,
                fetch=False,
                include_work=False,
            )
            self.assertEqual(stats["categories"].get("Work"), 2)
            work_rows = [x for x in stats["items"] if x["category"] == "Work"]
            self.assertTrue(all(x["status"] == "skipped" for x in work_rows))
            self.assertIn("work excluded", work_rows[0]["reason"])
            self.assertTrue(manifest.exists())

    def test_fetch_writes_markdown_and_ingests(self):
        with tempfile.TemporaryDirectory() as tmp:
            manifest = Path(tmp) / "manifest.json"
            out = Path(tmp) / "docs"
            with mock.patch.object(ib, "fetch_article", return_value=("页标题", "正文。" * 120, "")), \
                    mock.patch.object(ib.time, "sleep", return_value=None):
                stats = ib.import_bookmarks(
                    BOOKMARKS,
                    manifest_path=manifest,
                    out_dir=out,
                    categories={"ReadLater"},
                    limit=10,
                    fetch=True,
                    include_work=False,
                )
            rows = [x for x in stats["items"] if x["status"] == "imported"]
            self.assertEqual(len(rows), 1)
            saved = Path(rows[0]["path"])
            self.assertTrue(saved.exists())
            text = saved.read_text(encoding="utf-8")
            self.assertIn("source: \"https://www.cnblogs.com/rag.html\"", text)
            self.assertIn("category: ReadLater", text)
            self.assertIn("正文。", text)

    def test_resume_keeps_imported_without_refetching(self):
        with tempfile.TemporaryDirectory() as tmp:
            manifest = Path(tmp) / "manifest.json"
            out = Path(tmp) / "docs"
            with mock.patch.object(ib, "fetch_article", return_value=("页标题", "正文。" * 120, "")), \
                    mock.patch.object(ib.time, "sleep", return_value=None):
                ib.import_bookmarks(
                    BOOKMARKS,
                    manifest_path=manifest,
                    out_dir=out,
                    categories={"ReadLater"},
                    limit=10,
                    fetch=True,
                    include_work=False,
                )
            with mock.patch.object(ib, "fetch_article", side_effect=AssertionError("should not refetch")):
                stats = ib.import_bookmarks(
                    BOOKMARKS,
                    manifest_path=manifest,
                    out_dir=out,
                    categories={"ReadLater"},
                    limit=10,
                    fetch=True,
                    include_work=False,
                )
            imported = [x for x in stats["items"] if x["status"] == "imported"]
            self.assertEqual(len(imported), 1)
            self.assertTrue(Path(imported[0]["path"]).exists())

    def test_fetch_local_article(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), _ArticleHandler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            url = f"http://127.0.0.1:{server.server_address[1]}/a"
            title, body, error = ib.fetch_article(url, timeout=5)
            self.assertEqual(error, "")
            self.assertEqual(title, "本地文章")
            self.assertGreater(len(body), 200)
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()