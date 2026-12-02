# AI OPS · 选题雷达 / 钱的 X 光 / 站点驾驶舱

[![ci](https://github.com/DeXuan/ai-ops/actions/workflows/ci.yml/badge.svg)](https://github.com/DeXuan/ai-ops/actions/workflows/ci.yml)
![license](https://img.shields.io/badge/license-MIT-blue)
![python](https://img.shields.io/badge/python-3.12+-3776ab)
![node](https://img.shields.io/badge/node-22+-339933)
![single-file](https://img.shields.io/badge/frontend-single--file-6bd5ff)

> 三个能每天/每月真的用起来的小工具。不是又一个作品集，是把「信息 → 决策 → 行动」接起来。

| 工具 | 一句话 | 形态 |
|---|---|---|
| **选题雷达** `radar/` | 每天从 HN / GitHub / Product Hunt 抓候选，规则初筛 + AI 写成 3 张立项卡 | Python 采集器 + 单文件看板 |
| **钱的 X 光** `moneyx/` | 导入账单和基金持仓，输出「3 个异常、2 个可省、1 个决策」 | 纯浏览器，本地优先 |
| **站点驾驶舱** `cockpit/` | 读 nginx 日志和门户入链，回答「谁在活、谁只在目录、谁该改入口」 | Python 采集器 + 单文件看板 |
| **知识库 KB** `kb/` | 本地文档 → FTS5 + 可选向量 → 带引用回答 | SQLite + stdlib HTTP + 单文件前端 |

![选题雷达](docs/screenshots/radar.png)

## 为什么做它

大部分个人工具停在「记录/展示」：又一个记账 App、又一个仪表盘、又一个 AI 套壳。
AI OPS 只做三件有明确下一步的事：

1. **选题雷达**：不给 100 条资讯，只给 3 个「7 天能做完」的机会，并强制收敛到「本周只做一个」。
2. **钱的 X 光**：不画 20 张图，只回答这个月哪 3 件事异常、哪 2 件事可省、下个月只改哪 1 件。
3. **站点驾驶舱**：不把几十个应用当成几十个作品，而是区分「零入链」「只在目录」「首页有入口但没人点」。

## 功能

### 选题雷达

- 数据源：Hacker News（front page + Ask HN）、GitHub Trending、Product Hunt Atom。
- 每源缓存 7 天：某个源挂了就用缓存，并在 UI 标记 `stale`。
- 跨天 URL 去重：14 天内出现过的来源不再重复推荐（候选不足 3 个时自动放宽）。
- 本地规则初筛 3 个候选（Ask HN / Show HN / 热度，保证来源多样），AI 只负责写卡。
- AI 失败时退回「规则初筛卡」，页面标记 `AI 初筛`，不会拿旧结果冒充新数据。
- 标签筛选/关注画像（`radar.interests.v1`）+ 关注标签排序加权；导出 `interests.json` 后，采集器初筛也会按关注词加权。日期回看（`index.json`）、决策（要做/不做/理由）只存本机。
- 只对最终 3 个候选抓取 HN 顶层评论，作为 AI 写卡与卡片的“社区讨论”证据。
- 输出 RSS（`data/feed.xml`），可把每日三个机会接到阅读器。

### 钱的 X 光

- 导入：财务应用 JSON 备份 / CSV；兼容支付宝「交易时间/收/支/金额(元)」和微信「交易时间/商品/收/支」表头、前置说明行、交易对方兜底备注、交易关闭/失败过滤；基金持仓 CSV；自有备份。
- 自动分类规则：多条件（备注/类别/账户/金额/类型）可组合「且/或」→ 类别/账户，按顺序首条命中即停，带命中预览（借鉴 Firefly III 的规则语义）。
- 导入去重：稳定 `importedId`，改规则后重新导入不会重复。
- 月度 X 光：收入/支出/结余/储蓄率、分类占比、每日收支、环比/同比、最大支出。
- 固定支出：连续 3 个月以上、波动 <35%、非可选消费的类别，给出下次到期日、置信度，并可“确认已付”。
- 预算 vs 实际：按类别设预算，80% 预警、95% 提醒、超支高亮（借鉴 Actual Budget 的信封预算）。
- 账户汇总、基金体检（集中度、主题重叠、年费率）。
- 隐私：数据只存 `localStorage`；AI 只收到聚合数字与分类/主题名，不发送账户名、备注、原始流水或基金名称。

![钱的 X 光](docs/screenshots/moneyx.png)

### 站点驾驶舱

- 解析 nginx combined 日志（含 `.gz`），默认 30 天。
- 解析门户 HTML，分别统计首页入链和全量目录入链。
- 动作分类：
  - `orphan` 零访问 + 零入链（可退役）
  - `catalog_only` 零访问 + 只在目录（缺首页入口）
  - `hidden` 零访问 + 首页有入口（入口/文案问题）
  - `low` 低访问；`active` 活跃
- 每个应用：7 天 / 30 天请求、独立 IP、错误、bot 占比、来源结构、30 天趋势。
- 可选周度健康探测：四态（正常/降级/异常/未知）、响应时延、连续失败、状态变化告警（借鉴 Uptime Kuma 的心跳模型）。
- 应用详情抽屉、搜索、筛选、CSV 导出。
- 只输出聚合计数，不保存 IP；示例 nginx 片段给 cockpit 加 Basic Auth。

![站点驾驶舱](docs/screenshots/cockpit.png)

## 快速开始

```bash
git clone https://github.com/DeXuan/ai-ops.git
cd ai-ops

# 直接打开已构建的单文件应用
python -m http.server 8781
# http://127.0.0.1:8781/radar/dist/index.html
# http://127.0.0.1:8781/moneyx/dist/index.html
# http://127.0.0.1:8781/cockpit/dist/index.html
```

修改 `src/` 后重新构建：

```bash
python scripts/build_app.py radar
python scripts/build_app.py moneyx
python scripts/build_app.py cockpit
```

### 运行采集器

```bash
# 选题雷达（需要外网；AI 可选）
python radar/collect.py --apps path/to/apps.json --out radar/data

# 站点驾驶舱（需要 nginx 日志）
python cockpit/collect.py \
  --apps path/to/apps.json \
  --logs /var/log/nginx \
  --portal-home path/to/index.html \
  --portal-catalog path/to/apps-all.html \
  --internal-host example.com \
  --out cockpit/data
```

## 配置

复制 `.env.example` 为 `.env.local`（已 gitignore）：

```bash
SERVER=user@your-server
WEB_ROOT=/var/www/ai-ops
OPS_ROOT=/opt/ai-ops
SITE_HOST=example.com
LOG_DIR=/var/log/nginx
AI_BASE_URL=http://127.0.0.1:3000/v1
AI_HOST=localhost
```

- `AI_BASE_URL` / `AI_HOST`：采集器调用的 OpenAI 兼容端点。默认指向本机
  `http://127.0.0.1:3000/v1`，按你的代理/网关修改。
- TLS 默认校验。仅当端点在本机回环且使用自签证书时，才设置 `AI_INSECURE=1`。
- 浏览器端 AI 默认走同源 `/web-ai/v1/chat/completions`（守卫代理）；
  也可在页面加载前设置 `window.AI_ENDPOINT` 指向自己的网关。
- `shared/ai_guard.py` 是独立守卫：模型白名单、`max_tokens`/请求体/消息长度上限、
  每 IP 每分钟限流；通过 `deploy/nginx-ai-apps.conf` 暴露 `/web-ai/v1/`。
- `--apps`：应用清单 JSON，至少包含 `{"apps":[{"id","title","category","path"}]}`。
- `--portal-home` / `--portal-catalog`：用于统计入链的门户 HTML。

## 测试

```bash
bash scripts/check.sh
```

包含：

- Python：共享 LLM 4 项、AI 守卫 4 项、雷达 10 项、驾驶舱采集 5 项、健康探测 2 项、KB 11 项
- Node：雷达 8 项、钱 X 光 28 项、驾驶舱 10 项、共享 UI 1 项
- 构建：三个单文件应用
- 浏览器（需 Playwright）：`node tests/browser-smoke.mjs`

CI 在 GitHub Actions 上跑 Python/Node 单测和构建；浏览器测试本地执行。

## 部署

```bash
bash scripts/deploy.sh              # 构建 + 上传
bash scripts/deploy.sh --build-only # 只构建
bash scripts/install_cron.sh        # 安装雷达/驾驶舱/健康探测定时任务
# 生产建议：CRON_USER=aiops；本项目线上已切换到 aiops（adm 组读 nginx 日志）
```

`deploy.sh` 会把静态文件放到 `$WEB_ROOT/{radar,moneyx,cockpit}`，采集器放到
`$OPS_ROOT`。

### 保护驾驶舱

把 [deploy/nginx-cockpit.conf](deploy/nginx-cockpit.conf) include 到 `/web/` 的
server block，按需修改 alias 和 htpasswd 路径，然后验证：

```bash
bash scripts/check_cockpit_auth.sh https://example.com/web/cockpit/ user pass
```

脚本会检查页面和 `data/latest.json` 未登录必须 401、登录后 200。
全站安全头模板见 [deploy/nginx-security-headers.conf](deploy/nginx-security-headers.conf)；
三个页面的 `src/index.html` 也内置了 CSP meta，避免依赖反向代理配置。

### AI 网关安全

浏览器端默认走 `/web-ai/v1/`，由 `shared/ai_guard.py` 限制模型（默认
`gpt-4o-mini`）、`max_tokens`、请求体/消息长度和每 IP 速率。共享 `/ai/v1/`
本身仍未加认证；不要把无鉴权的 LLM 代理直接暴露在公网，建议在守卫之前再加
认证/短时令牌。`limit_req` 只能限速，不能替代鉴权。示例 cron：

```cron
0 8 * * *  flock -n /tmp/radar.lock timeout 420 python3 $OPS/radar/collect.py --skip-if-full --apps $WEB/data/apps.json --out $WEB/radar/data
5 8 * * 1  flock -n /tmp/cockpit.lock timeout 900 python3 $OPS/cockpit/collect.py --apps $WEB/data/apps.json --logs /var/log/nginx --portal-home $WEB/index.html --portal-catalog $WEB/apps-all.html --internal-host example.com --out $WEB/cockpit/data
10 8 * * 1 flock -n /tmp/probe.lock timeout 300 python3 $OPS/cockpit/probe.py --apps $WEB/data/apps.json --base https://127.0.0.1:9006/web --insecure --out $WEB/cockpit/data
```

## 知识库 KB

```bash
python kb/ingest.py kb_docs --db kb/data/kb.sqlite
python kb/server.py --db kb/data/kb.sqlite --port 8020
# http://127.0.0.1:8020/
```

浏览器书签也可以直接倒入：`kb/import_bookmarks.py` 会按文件夹/域名分类、
过滤 session/内网链接、生成待导入清单，并抓取文章正文写成 Markdown：

```bash
python kb/import_bookmarks.py bookmarks.html \
  --manifest kb/data/bookmarks_manifest.json \
  --out kb_docs/bookmarks --limit 50 --ingest
```

清单和 `kb_docs/` 含私人链接，均已 gitignore，不要提交。

详细说明见 [kb/README.md](kb/README.md)。默认只用 FTS5，零额外依赖；安装
`sentence-transformers` 后可加 `--embed` 启用向量检索。

## 架构与数据

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/DATA-SCHEMA.md](docs/DATA-SCHEMA.md)

## 参考的开源项目

| 项目 | 借鉴点 | 本项目落点 |
|---|---|---|
| [Firefly III](https://github.com/firefly-iii/firefly-iii) | 规则引擎、预算、重复交易、导入 | 关键词规则、导入去重、固定支出 |
| [Actual Budget](https://github.com/actualbudget/actual) | 信封预算、本地优先 | 按类别预算 vs 实际 |
| [Ghostfolio](https://github.com/ghostfolio/ghostfolio) | 组合集中度、费用、风险分析 | 基金体检（前三大、主题重叠、年费率） |
| [ezBookkeeping](https://github.com/mayswind/ezbookkeeping) | CSV/Excel 导入映射与规则 | 支付宝/微信表头兼容、xlsx→CSV 转换 |
| [dompetku](https://github.com/ilramdhan/dompetku) | 周期性交易、预算提醒 | 固定支出识别、预算进度 |
| [hacker-news-digest](https://github.com/polyrabbit/hacker-news-digest) | LLM 摘要、RSS、本地回退 | 3 张立项卡、`feed.xml`、AI 失败兜底 |
| [github-trending-api](https://github.com/huchenme/github-trending-api) | 趋势数据 API/缓存语义 | 每源缓存、stale 标记 |
| [GoAccess](https://github.com/allinurl/goaccess) | 日志指标分类（hits/visitors/errors/referrers） | 驾驶舱指标与 CSV |
| [Umami](https://github.com/umami-software/umami) | 隐私优先、聚合分析 | 只存计数、不存 IP |
| [Uptime Kuma](https://github.com/louislam/uptime-kuma) | 状态/心跳/连续失败 | `cockpit/probe.py` 周度健康探测 |

## 路线图

- [ ] 驾驶舱：增量日志解析（`app_daily` + offset），支持 90 天
- [x] 驾驶舱：应用健康探测（状态码/响应时延/连续失败）
- [x] 钱 X 光：金额区间规则、支付宝/微信表头兼容
- [x] 钱 X 光：周期性交易 `next_due`、预算 80% 预警
- [ ] 钱 X 光：预算 100% 提醒、日期条件规则
- [x] 雷达：RSS 输出
- [ ] 雷达：「为什么是今天」的逐条摘要与评论洞察
- [ ] 共享前端工具（esc/toast/AI client）减少三份重复

## License

MIT. See [LICENSE](LICENSE).
