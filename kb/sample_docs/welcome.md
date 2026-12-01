# 欢迎使用 KB

这是一个本地优先的个人知识库示例。

## 使用方式

- 把 Markdown、TXT、HTML、PDF、DOCX 放进 `kb_docs/`。
- 运行 `python kb/ingest.py kb_docs --db kb/data/kb.sqlite`。
- 运行 `python kb/server.py --db kb/data/kb.sqlite --port 8020`。
- 打开 `http://127.0.0.1:8020/`。

## 隐私

数据只存在本机 SQLite 文件里；AI 回答只发送检索到的片段。
