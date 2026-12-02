# KB · 本地优先个人知识库（RAG MVP）

一个极小、可离线、单文件前端的 RAG 知识库：

```
文档目录 → 切块 → SQLite FTS5（+ 可选向量）→ 混合检索 → 带引用回答
```

## 快速开始

```bash
# 1. 放入文档（md / txt / html / pdf / docx）
mkdir -p kb_docs
cp ~/notes/*.md kb_docs/

# 2. 建索引（先用 FTS5，零额外依赖）
python kb/ingest.py kb_docs --db kb/data/kb.sqlite

# 3. 启动
python kb/server.py --db kb/data/kb.sqlite --port 8020
# 打开 http://127.0.0.1:8020/
```

## 可选：向量检索

```bash
pip install sentence-transformers
python kb/ingest.py kb_docs --db kb/data/kb.sqlite --embed
python kb/server.py --db kb/data/kb.sqlite --port 8020 --embed
```

默认模型 `BAAI/bge-small-zh-v1.5`；可用 `KB_EMBED_MODEL` 覆盖。
没有安装 `sentence-transformers` 时，系统自动只用 FTS5（关键词检索）。

## 接 AI 回答

`kb/search.py` 通过 `shared/llm.py` 调用 OpenAI 兼容端点：

```bash
export AI_BASE_URL=https://127.0.0.1:9006/web-ai/v1
export AI_HOST=your-site-host
export AI_INSECURE=1
export KB_LLM_MODEL=gpt-4o-mini
```

回答提示要求模型只根据检索片段作答，并用 `[1][2]` 标注来源；资料不足时明确拒答。

## 导入浏览器书签

Chrome/Edge 导出的 Netscape HTML 可以直接转成 KB 文档：

```bash
# 只分类、生成清单，不联网
python kb/import_bookmarks.py bookmarks.html \
  --manifest kb/data/bookmarks_manifest.json --no-fetch

# 抓取文章正文（默认最多 50 篇），写入 kb_docs/bookmarks/ 并入库
python kb/import_bookmarks.py bookmarks.html \
  --manifest kb/data/bookmarks_manifest.json \
  --out kb_docs/bookmarks \
  --limit 50 --ingest --db kb/data/kb.sqlite

# 代理坏了？显式直连
python kb/import_bookmarks.py bookmarks.html --no-proxy --limit 10
```

- 自动按文件夹/域名分成 `Learning / AI / Dev / Life / ReadLater / Job / Work`，
  并过滤空标题、带 ticket/session/token 的 URL、localhost/内网地址和完全重复项。
- `Work`（华为 support/RFC/OA）默认只进清单、不抓取；需要时才加 `--include-work`。
- 默认只抓文章型链接（博客园、CSDN、微信、知乎等），不抓工具首页/登录页。
- 每篇写成带 frontmatter 的 Markdown（标题、来源 URL、原书签文件夹、抓取时间），
  之后可反复 `python kb/ingest.py kb_docs --db kb/data/kb.sqlite` 增量索引。
- **断点续跑**：重复执行会跳过清单里已 `imported` 的文章，继续抓后面的；
  `--retry-failed` 才会重试失败/正文为空的链接。
- 清单 `bookmarks_manifest.json` 里有私人 URL，已在 `.gitignore`；**不要提交**。

## 目录

```
kb/
├── core.py        # 切块、FTS 分词、RRF、余弦
├── embed.py       # 可选 sentence-transformers
├── store.py       # SQLite schema / FTS5 / 向量 BLOB
├── ingest.py      # 扫描/解析/增量更新
├── import_bookmarks.py # 书签 HTML → 分类清单 → 抓正文入库
├── search.py      # 混合检索 + 带引用回答
├── server.py      # stdlib HTTP API + 单文件 UI
├── web/index.html # 前端
├── sample_docs/   # 示例文档（非私有）
└── tests/
```

## 部署到服务器（可选）

- 把 `kb/` 放到 `/opt/ai-ops/kb/`，建 `/var/lib/ai-ops/kb.sqlite`（属主 `aiops`）；
- 用 `deploy/kb.service` 作为 systemd 服务；
- 用 `deploy/nginx-kb.conf` 暴露 `/web/kb/`，**必须**改 htpasswd 并加 Basic Auth；
- `kb_docs/` 与 SQLite 文件不要放进 Web 根目录，也不要提交 Git。

## 说明

- 默认监听 `127.0.0.1`；公网部署请放在 nginx Basic Auth 后。
- `kb_docs/` 与 `kb/data/*.sqlite` 已 gitignore，不会进入公开仓库。
- 中文 FTS5 使用 `jieba`（若安装）或字符/双字回退；向量检索可选。
- 这是 MVP：后续可加 PDF OCR、重排器、评估集、按 ACL 过滤。
