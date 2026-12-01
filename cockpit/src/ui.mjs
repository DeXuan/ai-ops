// UI for the portfolio cockpit. Expects core.mjs to be inlined above.
const AI_URL = window.AI_ENDPOINT || "/web-ai/v1/chat/completions";

const state = {
  data: null,
  probe: null,
  status: "all",
  query: "",
  sortKey: "requests_30d",
  sortDir: "desc",
  aiText: "",
  aiBusy: false,
};

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

function toast(message) {
  let el = $("#toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.setAttribute("role", "status");
    el.style.cssText =
      "position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:#1b232d;border:1px solid rgba(255,255,255,.18);color:#e8eef6;padding:9px 14px;border-radius:999px;font:13px -apple-system,Segoe UI,sans-serif;z-index:80";
    document.body.appendChild(el);
  }
  el.textContent = message;
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.remove(), 2600);
}

async function load() {
  try {
    const [resp, probeResp] = await Promise.all([
      fetch(`./data/latest.json?t=${Date.now()}`, { cache: "no-store" }),
      fetch(`./data/probe.json?t=${Date.now()}`, { cache: "no-store" }).catch(() => null),
    ]);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    state.data = await resp.json();
    state.probe = probeResp && probeResp.ok ? await probeResp.json() : null;
  } catch (err) {
    state.data = null;
    renderEmpty(err.message);
    renderMeta();
    return;
  }
  render();
}

function render() {
  renderMeta();
  renderKpis();
  renderTabs();
  renderTable();
  renderLists();
  renderSpark();
  renderAi();
}

function renderMeta() {
  const meta = $("#meta");
  if (!state.data) {
    meta.innerHTML = '<span class="pill bad">未连接数据</span>';
    return;
  }
  const d = state.data;
  meta.innerHTML = `
    <div>生成于 <b>${esc((d.generated_at || "").replace("T", " ").slice(0, 16))}</b></div>
    <div>窗口 <b>${d.window_days || 30}</b> 天 · ${(d.log_files || []).length} 个日志文件</div>
    <div>扫描 ${fmtNum(d.lines_scanned)} 行 · 命中 ${fmtNum(d.lines_in_window)} 行</div>
  `;
}

function renderKpis() {
  const k = $("#kpis");
  if (!state.data) {
    k.innerHTML = "";
    return;
  }
  const s = summary(state.data);
  const withTraffic = s.active + s.low;
  k.innerHTML = `
    <div class="kpi"><div class="label">30 天请求</div><div class="value">${fmtNum(s.requests)}</div><div class="hint">近 7 天 ${fmtNum(s.requests7)}</div></div>
    <div class="kpi"><div class="label">独立 IP</div><div class="value">${fmtNum(s.unique)}</div><div class="hint">按 30 天去重</div></div>
    <div class="kpi good"><div class="label">有访问的应用</div><div class="value">${withTraffic}</div><div class="hint">活跃 ${s.active} · 低访问 ${s.low} · 零访问 ${s.zero}</div></div>
    <div class="kpi ${s.zero > 0 ? "bad" : "good"}"><div class="label">零访问</div><div class="value">${s.zero}</div><div class="hint">零入链 ${s.orphan} · 只在目录 ${s.catalogOnly} · 首页有入口 ${s.hidden}${
      state.probe
        ? ` · 健康异常 ${state.probe.totals.down ?? state.probe.totals.failed} · 降级 ${
            state.probe.totals.degraded || 0
          }`
        : ""
    }</div></div>
  `;
}

function renderTabs() {
  const apps = state.data?.apps || [];
  const counts = {
    all: apps.length,
    active: apps.filter((a) => a.status === "active").length,
    low: apps.filter((a) => a.status === "low").length,
    zero: apps.filter((a) => a.status === "zero").length,
  };
  const defs = [
    ["all", "全部", counts.all],
    ["active", "活跃", counts.active],
    ["low", "低访问", counts.low],
    ["zero", "零访问", counts.zero],
  ];
  $("#tabs").innerHTML = defs
    .map(
      ([key, label, n]) =>
        `<button class="tab" role="tab" aria-selected="${state.status === key}" data-status="${key}">${label}<span class="n">${n}</span></button>`
    )
    .join("");
}

function appHref(id) {
  return `/web/${encodeURIComponent(id)}/`;
}

function healthDot(id) {
  const h = state.probe?.apps?.[id];
  if (!h) return "";
  const st = h.state || (h.ok ? "up" : "down");
  const cls = st === "up" ? "ok" : st === "degraded" ? "warn" : st === "unknown" ? "unknown" : "bad";
  const text =
    st === "up"
      ? `正常 · ${h.response_ms}ms`
      : st === "degraded"
        ? `降级 · ${h.response_ms}ms`
        : `异常 · ${h.error || "失败"} · 连续 ${h.consecutive_failures} 次`;
  return `<span class="health ${cls}" title="${esc(text)}">●</span>`;
}

function renderTable() {
  const tbody = $("#tbody");
  const data = state.data;
  if (!data) return;
  const filtered = filterApps(data.apps, { status: state.status, query: state.query });
  const rows = sortApps(filtered, state.sortKey, state.sortDir);
  $("#tableNote").textContent = `显示 ${rows.length} / ${data.apps.length} 个应用 · 按${
    state.sortKey === "requests_30d"
      ? " 30 天请求"
      : state.sortKey === "requests_7d"
        ? " 7 天请求"
        : state.sortKey === "unique_30d"
          ? "独立 IP"
          : state.sortKey === "errors_30d"
            ? "错误数"
            : state.sortKey === "inbound_links"
              ? "入口数"
              : state.sortKey === "delta_7d"
                ? "7 日变化"
                : state.sortKey === "title"
                  ? "名称"
                  : "最近访问"
  }${state.sortDir === "asc" ? "升序" : "降序"}`;
  document.querySelectorAll("th button[data-sort]").forEach((b) => {
    const active = b.dataset.sort === state.sortKey;
    b.classList.toggle("active", active);
    b.textContent = `${b.dataset.label || b.textContent.replace(/[↑↓]\s*$/, "").trim()} ${
      active ? (state.sortDir === "asc" ? "↑" : "↓") : ""
    }`.trim();
    b.closest("th")?.setAttribute(
      "aria-sort",
      active ? (state.sortDir === "asc" ? "ascending" : "descending") : "none"
    );
  });
  if (!rows.length) {
    tbody.innerHTML = "";
    $("#empty").hidden = false;
    $("#empty").innerHTML = `<h3>这个筛选下没有应用</h3><p>换一个筛选或清空搜索。</p>`;
    return;
  }
  $("#empty").hidden = true;
  tbody.innerHTML = rows
    .map((a) => {
      const act = actionMeta(a.action);
      const rate = errorRate(a);
      const delta =
        a.delta_7d === null || a.delta_7d === undefined
          ? "—"
          : `${a.delta_7d >= 0 ? "+" : ""}${a.delta_7d}%`;
      return `<tr class="${a.status === "zero" ? "zero" : ""}">
        <td>${healthDot(a.id)}<a class="app-link" href="${esc(appHref(a.id))}" target="_blank" rel="noopener">${esc(
          a.title
        )}</a><div class="app-id">${esc(a.id)}</div></td>
        <td class="cat">${esc(a.category || "—")}</td>
        <td class="num">${fmtNum(a.requests_7d)}</td>
        <td class="num">${fmtNum(a.requests_30d)}</td>
        <td class="num">${fmtNum(a.unique_30d)}</td>
        <td class="num" title="首页 ${a.home_inbound || 0} / 目录 ${a.catalog_inbound || 0}">${a.home_inbound || 0}${
          a.catalog_inbound ? ` / ${a.catalog_inbound}` : ""
        }</td>
        <td class="num ${a.delta_7d > 0 ? "pos" : a.delta_7d < 0 ? "neg" : ""}">${delta}</td>
        <td class="num ${rate >= 10 ? "err-high" : ""}">${a.errors_30d}${
          a.errors_30d ? `<span class="app-id"> ${rate}%</span>` : ""
        }</td>
        <td>${esc(lastSeenText(a.last_seen))}</td>
        <td><span class="pill ${act.cls}">${act.label}</span> <button class="linkbtn" data-detail="${esc(
          a.id
        )}" type="button">详情</button></td>
      </tr>`;
    })
    .join("");
}

function chip(a, cls) {
  return `<span class="chip ${cls}"><b>${esc(a.title)}</b><span class="tag">${esc(a.id)}</span></span>`;
}

function renderLists() {
  if (!state.data) return;
  const s = summary(state.data);
  const limit = 18;
  $("#orphanList").innerHTML = s.orphanApps.length
    ? s.orphanApps.slice(0, limit).map((a) => chip(a, "orphan")).join("") +
      (s.orphanApps.length > limit
        ? `<span class="chip orphan"><b>+${s.orphanApps.length - limit}</b><span class="tag">在表格里看全部</span></span>`
        : "")
    : '<span class="muted">没有「零访问 + 零入链」的应用。</span>';
  $("#catalogList").innerHTML = s.catalogOnlyApps.length
    ? s.catalogOnlyApps.slice(0, limit).map((a) => chip(a, "hidden")).join("") +
      (s.catalogOnlyApps.length > limit
        ? `<span class="chip hidden"><b>+${s.catalogOnlyApps.length - limit}</b><span class="tag">在表格里看全部</span></span>`
        : "")
    : '<span class="muted">没有「只在目录」的应用。</span>';
  $("#hiddenList").innerHTML = s.hiddenApps.length
    ? s.hiddenApps.slice(0, limit).map((a) => chip(a, "hidden")).join("") +
      (s.hiddenApps.length > limit
        ? `<span class="chip hidden"><b>+${s.hiddenApps.length - limit}</b><span class="tag">在表格里看全部</span></span>`
        : "")
    : '<span class="muted">没有「有入口但没人点」的应用。</span>';
  $("#lowList").innerHTML = s.lowApps.length
    ? s.lowApps
        .slice(0, 16)
        .map((a) => `<span class="chip low"><b>${esc(a.title)}</b><span class="tag">${a.requests_30d} 次</span></span>`)
        .join("")
    : '<span class="muted">没有低访问应用。</span>';
  const unknown = state.data.unknown || [];
  $("#unknownList").innerHTML = unknown.length
    ? unknown
        .slice(0, 12)
        .map(
          (u) =>
            `<span class="chip unknown"><b>${esc(u.id)}</b><span class="tag">${u.requests_30d} 次</span></span>`
        )
        .join("") +
      (unknown.length > 12
        ? `<span class="chip unknown"><b>+${unknown.length - 12}</b><span class="tag">更多</span></span>`
        : "")
    : '<span class="muted">没有清单外流量。</span>';
}

function renderSpark() {
  const data = state.data;
  if (!data) return;
  const daily = data.daily || [];
  const max = maxDaily(data);
  $("#sparkNote").textContent = `${daily.length} 天 · 峰值 ${fmtNum(max)}`;
  $("#spark").setAttribute("role", "img");
  $("#spark").setAttribute("aria-label", `最近 ${daily.length} 天请求趋势`);
  $("#spark").innerHTML = daily
    .map(
      (d) =>
        `<i style="height:${Math.max(2, Math.round((d.requests / max) * 84))}px" title="${esc(
          d.date
        )} · ${d.requests} 次 · ${d.unique} IP"></i>`
    )
    .join("");
  let axis = $("#sparkAxis");
  if (!axis) {
    axis = document.createElement("div");
    axis.id = "sparkAxis";
    axis.className = "spark-axis";
    $("#spark").after(axis);
  }
  axis.innerHTML = daily.length
    ? `<span>${esc(daily[0].date)}</span><span>${esc(daily[daily.length - 1].date)}</span>`
    : "";
}

function renderAi() {
  const section = $("#aiSection");
  if (!state.aiText) {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  $("#aiBox").innerHTML =
    state.aiText
      .split(/\n+/)
      .filter(Boolean)
      .map((p) => `<p>${esc(p)}</p>`)
      .join("") +
    '<div class="meta">只发送 totals / top / zero / low / unknown 聚合字段；不发送 IP。</div>';
}

function renderEmpty(message) {
  const empty = $("#empty");
  empty.hidden = false;
  empty.innerHTML = `<h3>还没有驾驶舱数据</h3><p>在服务器运行采集器：<br><code>python3 cockpit/collect.py --out cockpit/data</code></p><p style="font-size:12px;color:#6a7787">${esc(
    message
  )}</p>`;
}

async function aiWeekly() {
  if (state.aiBusy || !state.data) return;
  state.aiBusy = true;
  const btn = $("#aiBtn");
  btn.disabled = true;
  btn.textContent = "生成中…";
  try {
    const payload = aiPayload(state.data);
    const prompt = `你是我的站点产品经理。下面是我 ${state.data.apps.length} 个静态应用的 30 天聚合流量（不含 IP、不含日志）。
请写一份不超过 300 字的中文周报，固定输出 3 条本周动作：
1) 下架：点名一个 zero 应用 id，说明理由；
2) 合并/改造：点名一个 low 应用 id，说明它能并到哪里或怎么改造；
3) 加入口：点名一个高访问应用，说明首页该怎么给它更多曝光。
只根据数据说话，不要泛泛而谈，不要编造应用。用短段落，不要表格。
数据：${JSON.stringify(payload)}`;
    const text = await callAi(prompt, 900);
    state.aiText = text;
    renderAi();
    toast("周报已生成");
  } catch (err) {
    toast(`AI 不可用：${err.message}`);
  } finally {
    state.aiBusy = false;
    btn.disabled = false;
    btn.textContent = "AI 周报";
  }
}

async function callAi(prompt, maxTokens) {
  const last = Number(localStorage.getItem("cockpit.ai.last") || 0);
  const wait = 30000 - (Date.now() - last);
  if (wait > 0) throw new Error(`请等待 ${Math.ceil(wait / 1000)} 秒再试`);
  localStorage.setItem("cockpit.ai.last", String(Date.now()));
  if (location.protocol === "file:") {
    throw new Error("file:// 模式无法调用 AI，请通过 HTTP(S) 访问，或设置 window.AI_ENDPOINT");
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60000);
  try {
    const resp = await fetch(AI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.4,
        max_tokens: maxTokens,
        stream: false,
      }),
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      throw new Error(
        resp.status === 404 || resp.status === 501
          ? "当前站点未配置 AI 接口（/ai/v1/）；可在页面加载前设置 window.AI_ENDPOINT"
          : `HTTP ${resp.status}`
      );
    }
    const data = await resp.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new Error("空响应");
    return content.trim();
  } finally {
    clearTimeout(timer);
  }
}

function exportCsv() {
  if (!state.data) return;
  const blob = new Blob([toCsv(state.data)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `cockpit-${state.data.generated_at?.slice(0, 10) || "export"}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function openDetail(id) {
  const app = (state.data?.apps || []).find((x) => x.id === id);
  if (!app) return;
  state.trigger = document.activeElement;
  const act = actionMeta(app.action);
  const rate = errorRate(app);
  const trend = app.trend_30d || app.trend_14d || [];
  const max = Math.max(1, ...trend);
  const dates = state.data?.trend_dates || [];
  const bars = trend
    .map(
      (v, i) =>
        `<i style="height:${Math.max(2, Math.round((v / max) * 50))}px" title="${esc(
          dates[i] || ""
        )} · ${v} 次"></i>`
    )
    .join("");
  const refs = app.referers || {};
  $("#detailTitle").textContent = app.title;
  $("#detailBody").innerHTML = `
    <p class="detail-sub">${esc(app.id)} · ${esc(app.category || "未分类")} · ${act.label}</p>
    <div class="detail-grid">
      <div class="detail-kpi"><span>30 天请求</span><b>${fmtNum(app.requests_30d)}</b></div>
      <div class="detail-kpi"><span>7 天请求</span><b>${fmtNum(app.requests_7d)}</b></div>
      <div class="detail-kpi"><span>独立 IP</span><b>${fmtNum(app.unique_30d)}</b></div>
      <div class="detail-kpi"><span>错误率</span><b>${rate}%</b></div>
    </div>
    <div class="detail-grid">
      <div class="detail-kpi"><span>首页入链</span><b>${app.home_inbound || 0}</b></div>
      <div class="detail-kpi"><span>目录入链</span><b>${app.catalog_inbound || 0}</b></div>
      <div class="detail-kpi"><span>bot 占比</span><b>${app.bot_share || 0}%</b></div>
      <div class="detail-kpi"><span>最近访问</span><b style="font-size:13px">${esc(
        lastSeenText(app.last_seen)
      )}</b></div>
    </div>
    ${
      state.probe?.apps?.[app.id]
        ? (() => {
            const h = state.probe.apps[app.id];
            const st = h.state || (h.ok ? "up" : "down");
            const label = st === "up" ? "正常" : st === "degraded" ? "降级" : st === "unknown" ? "未探测" : "异常";
            return `<div class="detail-block"><h3>健康探测</h3><p>${label} · HTTP ${
              h.status_code
            } · ${h.response_ms}ms · 连续失败 ${h.consecutive_failures} 次${
              h.last_ok_at ? ` · 上次正常 ${esc(h.last_ok_at)}` : ""
            }${h.alerts?.length ? ` · 最近告警：${esc(h.alerts[h.alerts.length - 1].message)}` : ""}</p></div>`;
          })()
        : ""
    }
    <div class="detail-block"><h3>来源结构</h3><p>站内 ${refs.internal || 0} · 站外 ${refs.external || 0} · 直接 ${
      refs.direct || 0
    }${app.top_external?.length ? ` · 主要站外：${app.top_external.map(esc).join("、")}` : ""}</p></div>
    <div class="detail-block"><h3>30 天趋势</h3><div class="spark-mini">${bars || '<span class="muted">无数据</span>'}</div>
      <p class="muted small" style="margin-top:6px">${esc(dates[0] || "")} → ${esc(
        dates[dates.length - 1] || ""
      )}</p></div>
  `;
  const modal = $("#detail");
  modal.hidden = false;
  $("#app").inert = true;
  modal.querySelector("[data-close-detail]")?.focus();
}

function closeDetail() {
  $("#detail").hidden = true;
  $("#app").inert = false;
  state.trigger?.focus?.();
  state.trigger = null;
}

function trapDetailFocus(e) {
  if (e.key !== "Tab" || $("#detail").hidden) return;
  const root = $("#detail .modal-card");
  const items = [...root.querySelectorAll('button:not([disabled]), [href], input, textarea, select, [tabindex]:not([tabindex="-1"])')].filter(
    (el) => el.offsetParent !== null
  );
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

function bind() {
  $("#tabs").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-status]");
    if (!btn) return;
    state.status = btn.dataset.status;
    renderTabs();
    renderTable();
  });
  let searchTimer = null;
  $("#search").addEventListener("input", (e) => {
    state.query = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderTable, 120);
  });
  $("#appTable").addEventListener("click", (e) => {
    const detail = e.target.closest("[data-detail]");
    if (detail) {
      openDetail(detail.dataset.detail);
      return;
    }
    const btn = e.target.closest("th button[data-sort]");
    if (!btn) return;
    const key = btn.dataset.sort;
    if (state.sortKey === key) state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
    else {
      state.sortKey = key;
      state.sortDir = key === "title" || key === "category" ? "asc" : "desc";
    }
    renderTable();
  });
  $("#export").addEventListener("click", exportCsv);
  $("#aiBtn").addEventListener("click", aiWeekly);
  $("#detail").addEventListener("click", (e) => {
    if (e.target.id === "detail" || e.target.closest("[data-close-detail]")) closeDetail();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("#detail").hidden) closeDetail();
    trapDetailFocus(e);
  });
}

function runSelfTest() {
  const checks = [];
  const ok = (name, cond) => checks.push([name, !!cond]);
  ok("fmt", fmtNum(12000) === "1.2万");
  ok("rate", errorRate({ requests_30d: 100, errors_30d: 5 }) === 5);
  ok("action", actionMeta("orphan").label === "零入链");
  ok("catalog", actionMeta("catalog_only").label === "只在目录");
  ok(
    "filter",
    filterApps(
      [{ status: "zero", id: "a", title: "A", category: "" }, { status: "active", id: "b", title: "B", category: "" }],
      { status: "zero" }
    ).length === 1
  );
  ok("csv", toCsv({ apps: [] }).startsWith("\ufeff"));
  ok("dom", !!document.querySelector("#appTable") && !!document.querySelector("#spark"));
  const passed = checks.filter(([, v]) => v).length;
  const el = $("#selftest");
  el.textContent = `自检 ${passed}/${checks.length}`;
  el.className = `selftest ${passed === checks.length ? "ok" : "fail"}`;
  window.__cockpitSelfTest = () => checks;
}

document.querySelectorAll("th button[data-sort]").forEach((b) => {
  b.dataset.label = b.textContent.trim();
});
window.__cockpit = { state, load };
bind();
load().then(runSelfTest);
