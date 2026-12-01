// UI for Money X-Ray. Expects core.mjs to be inlined above.
const LS_RECORDS = "moneyx.records.v1";
const LS_HOLDINGS = "moneyx.holdings.v1";
const LS_RULES = "moneyx.rules.v1";
const LS_BUDGETS = "moneyx.budgets.v1";
const LS_RECURRING = "moneyx.recurring.v1";
const AI_URL = window.AI_ENDPOINT || "/web-ai/v1/chat/completions";

const storageErrors = [];
const state = {
  records: load(LS_RECORDS, []),
  holdings: load(LS_HOLDINGS, []),
  rules: load(LS_RULES, []),
  budgets: load(LS_BUDGETS, {}),
  recurring: load(LS_RECURRING, {}),
  month: "",
  tab: "import",
  aiText: "",
  aiMonth: "",
  fundAiText: "",
  aiBusy: false,
  clearArmed: false,
};

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    storageErrors.push(key);
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    toast("本机存储空间不足，请先导出备份");
    return false;
  }
}

let toastTimer = null;
function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}

function shiftMonth(month, delta) {
  const [y, m] = String(month || new Date().toISOString().slice(0, 7)).split("-").map(Number);
  if (!y || !m) return "";
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function ensureMonth() {
  const months = listMonths(state.records);
  if (!state.month) state.month = months[0] || new Date().toISOString().slice(0, 7);
  if (months.length && !months.includes(state.month)) state.month = months[0];
}

function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll(".tab").forEach((b) => {
    b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  });
  document.querySelectorAll(".pane").forEach((p) => {
    p.hidden = p.id !== `tab-${tab}`;
  });
  if (tab === "report") renderReport();
  if (tab === "fund") renderFund();
}

function renderBadges() {
  const badge = $("#dataBadge");
  const n = state.records.length;
  const h = state.holdings.length;
  if (!n && !h) {
    badge.textContent = "未导入";
    badge.className = "badge warn";
    return;
  }
  badge.textContent = `${n} 笔账单 · ${h} 只基金`;
  badge.className = "badge ok";
}

function renderImport() {
  const months = listMonths(state.records);
  const range = months.length ? `${months[months.length - 1]} ~ ${months[0]}` : "—";
  $("#dataStatus").innerHTML = state.records.length
    ? `账单 <b>${state.records.length}</b> 笔，覆盖 <b>${months.length}</b> 个月（${esc(range)}）；基金 <b>${state.holdings.length}</b> 只。`
    : "还没有账单。导入 JSON/CSV，或先载入示例看看效果。";
  if (storageErrors.length) {
    $("#dataStatus").innerHTML +=
      '<br><span style="color:#f0c98a">⚠ 部分本机数据损坏，已用空数据启动；请从备份恢复。</span>';
  }
}

function renderAll() {
  ensureMonth();
  renderBadges();
  renderImport();
  renderRules();
  renderMonthOptions();
  renderReport();
  renderFund();
}

function conditionLabel(c) {
  if (!c) return "";
  const names = { remark: "备注", category: "类别", account: "账户", amount: "金额", type: "类型" };
  const ops = { contains: "包含", equals: "等于", notContains: "不含", gte: "≥", lte: "≤", is: "是" };
  const name = names[c.field] || c.field;
  if (c.field === "amount") {
    return c.op === "between"
      ? `${name} ${fmt(c.value[0])}–${fmt(c.value[1])}`
      : `${name} ${ops[c.op] || c.op} ${fmt(c.value)}`;
  }
  if (c.field === "type") return `${name} 是${c.value === "expense" ? "支出" : "收入"}`;
  return `${name} ${ops[c.op] || c.op} “${c.value}”`;
}

function renderRules() {
  const host = $("#ruleList");
  if (!host) return;
  const rules = state.rules.map(normalizeRule).filter((r) => r.conditions.length);
  host.innerHTML = rules.length
    ? rules
        .map((r, i) => {
          const hits = countRuleHits(state.records, r);
          const joiner = r.match === "any" ? " 或 " : " 且 ";
          return `<div class="rule-row">
            <span class="rule-conds">${r.conditions.map((c) => `<span class="rule-kw">${esc(conditionLabel(c))}</span>`).join(`<span class="rule-arrow">${joiner}</span>`)}</span>
            <span class="rule-arrow">→</span>
            <span>${esc(r.actions.category || "（不改类别）")}</span>
            ${r.actions.account ? `<span class="muted small">· ${esc(r.actions.account)}</span>` : ""}
            <span class="pill ${hits ? "" : "muted"}">命中 ${hits}</span>
            <button class="icon" data-del-rule="${i}" type="button" aria-label="删除规则">✕</button>
          </div>`;
        })
        .join("")
    : '<p class="muted small">还没有规则。导入时按条件自动归类。</p>';
}

function renderMonthOptions() {
  const months = listMonths(state.records);
  const sel = $("#monthSelect");
  if (!months.length) {
    sel.innerHTML = `<option>${esc(state.month)}</option>`;
    return;
  }
  if (!months.includes(state.month)) months.unshift(state.month);
  sel.innerHTML = months
    .map((m) => `<option value="${esc(m)}" ${m === state.month ? "selected" : ""}>${esc(monthLabel(m))}</option>`)
    .join("");
}

function kpi(label, value, hint = "", cls = "") {
  return `<div class="kpi ${cls}"><div class="label">${label}</div><div class="value">${value}</div><div class="hint">${hint}</div></div>`;
}

function deltaText(cur, prev, suffix = "%") {
  if (prev === 0 || prev === null || prev === undefined) return "—";
  const d = ((cur - prev) / prev) * 100;
  const sign = d > 0 ? "+" : "";
  return `${sign}${d.toFixed(1)}${suffix}`;
}

function renderReport() {
  const host = $("#report");
  if (!state.records.length) {
    host.innerHTML = emptyBox("还没有账单", "先去「导入」页导入财务 JSON/CSV，或载入示例。");
    return;
  }
  const month = state.month;
  const s = summarize(state.records, month);
  if (!s.count) {
    host.innerHTML = emptyBox(
      `${esc(monthLabel(month))} 没有记录`,
      "换个月份看看，或回导入页补充数据。"
    );
    return;
  }
  const c = compare(state.records, month);
  const a = anomalies(state.records, month);
  const ideas = savingsIdeas(state.records, month);
  const f = fundDiagnostics(state.holdings);
  const rec = recurringCosts(state.records, month);
  const budgets = state.budgets[month] || {};
  const bp = budgetProgress(state.records, month, state.budgets);
  const budgeted = bp.filter((x) => x.budget > 0);
  const overItems = budgeted.filter((x) => x.status === "over");
  const warnItems = budgeted.filter((x) => x.status === "warn" && x.pct >= 95);
  const nearItems = budgeted.filter((x) => x.status === "warn" && x.pct < 95);
  const budgetNote = overItems.length
    ? `<span class="neg">超支：${overItems
        .map((x) => `${esc(x.category)} ${fmt(Math.abs(x.remaining))}`)
        .join("、")}</span>${warnItems.length ? `；接近上限：${warnItems.map((x) => esc(x.category)).join("、")}` : ""}`
    : warnItems.length
      ? `接近上限：${warnItems.map((x) => `${esc(x.category)} ${x.pct}%`).join("、")}${
          nearItems.length ? `；已用八成以上：${nearItems.map((x) => esc(x.category)).join("、")}` : ""
        }`
      : "所有已设预算的类别都在范围内。";
  const budgetCats = [
    ...new Set([...s.byCategory.slice(0, 8).map((x) => x.category), ...Object.keys(budgets)]),
  ];
  const accounts = accountSummary(state.records, month);
  const top = a[0];
  const idea = ideas[0];

  const anomalyCard = top
    ? `<div class="action anomaly"><div class="tag">异常</div><div class="title">${esc(
        top.title
      )}</div><div class="detail">${esc(top.detail)}</div><div class="amount">${fmt(top.amount)}</div></div>`
    : `<div class="action"><div class="tag">异常</div><div class="title">没有明显异常</div><div class="detail">这个月的支出结构比较平稳。</div></div>`;
  const savingCard = idea
    ? `<div class="action saving"><div class="tag">可省</div><div class="title">${esc(
        idea.category
      )}</div><div class="detail">${esc(idea.text)}</div><div class="amount">可省 ${fmt(idea.cut)}</div></div>`
    : `<div class="action"><div class="tag">可省</div><div class="title">暂无可自动识别的项</div><div class="detail">先看分类占比，手动挑一个非固定支出。</div></div>`;
  const decisionText = idea
    ? `下个月把 ${idea.category} 控制在 ${fmt(idea.target)} 以内`
    : "本月不新增任何固定支出";
  const decisionCard = `<div class="action decision"><div class="tag">本月决策</div><div class="title">只做一件事</div><div class="detail">${esc(
    decisionText
  )}</div><div class="row" style="margin:8px 0 0"><button class="btn" data-copy="${esc(
    decisionText
  )}" type="button">复制为待办</button></div></div>`;

  const bars = s.byCategory
    .slice(0, 8)
    .map(
      (x) => `<div class="bar-row"><span class="name" title="${esc(x.category)}">${esc(
        x.category
      )}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.min(
        100,
        x.share
      )}%"></div></div><span class="val">${fmt(x.amount)} · ${x.share}%</span></div>`
    )
    .join("");

  const maxIn = Math.max(1, ...s.daily.map((d) => d.income));
  const maxOut = Math.max(1, ...s.daily.map((d) => d.expense));
  const daily = s.daily
    .map((d) => {
      const hIn = Math.round((d.income / maxIn) * 78);
      const hOut = Math.round((d.expense / maxOut) * 78);
      return `<div class="day" title="${d.date} 收入 ${fmt(d.income)} / 支出 ${fmt(
        d.expense
      )}"><div class="pairs"><i class="in" style="height:${hIn}px"></i><i style="height:${hOut}px"></i></div></div>`;
    })
    .join("");

  const topRows = s.topExpenses
    .map(
      (r) => `<tr><td>${esc(r.date)}</td><td>${esc(r.category)}</td><td class="num">${fmt(
        r.amount
      )}</td><td class="muted">${esc(r.remark || "—")}</td></tr>`
    )
    .join("");

  const compareRows = [
    ["收入", s.income, c.prev.income, c.yoy.income, false],
    ["支出", s.expense, c.prev.expense, c.yoy.expense, true],
    ["结余", s.net, c.prev.net, c.yoy.net, false],
  ]
    .map(([label, cur, prev, yoy, downIsGood]) => {
      const good = downIsGood ? cur <= prev : cur >= prev;
      return `<tr><td>${label}</td><td class="num">${fmt(cur)}</td><td class="num">${fmt(
        prev
      )}</td><td class="num ${prev ? (good ? "pos" : "neg") : ""}">${deltaText(
        cur,
        prev
      )}</td><td class="num">${fmt(yoy)}</td></tr>`;
    })
    .join("");

  host.innerHTML = `
    <div class="kpis">
      ${kpi("收入", fmt(s.income), `环比 ${deltaText(s.income, c.prev.income)}`)}
      ${kpi("支出", fmt(s.expense), `环比 ${deltaText(s.expense, c.prev.expense)}`, "bad")}
      ${kpi("结余", fmt(s.net), `储蓄率 ${s.savingsRate}%`, s.net >= 0 ? "good" : "bad")}
      ${kpi("笔数", String(s.count), `固定支出 ${fmt(rec.total)} · 占 ${rec.share}%`, "amber")}
    </div>

    <div class="section">
      <div class="section-head"><h2>这个月，先看三件事</h2><span class="note">${esc(
        monthLabel(month)
      )} · 自动识别</span></div>
      <div class="action-grid">${anomalyCard}${savingCard}${decisionCard}</div>
    </div>

    <div class="section">
      <div class="section-head"><h2>钱花在哪</h2><span class="note">支出分类 · 前 8</span></div>
      <div class="bars">${bars}</div>
    </div>

    <div class="section">
      <div class="section-head"><h2>固定支出</h2><span class="note">连续 3 个月以上、波动小于 35%</span></div>
      ${
        rec.items.length
          ? `<div class="bars">${rec.items
              .map(
                (x) =>
                  `<div class="bar-row"><span class="name" title="${esc(x.category)}">${esc(
                    x.category
                  )}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.min(
                    100,
                    x.current > 0 ? (x.current / Math.max(rec.total, 1)) * 100 : 0
                  )}%;background:#6c9fe8"></div></div><span class="val">${fmt(x.current)} · 下次 ${esc(x.nextDue || "—")} · ${x.confidence || 0}% ${
                    (state.recurring[x.category]?.confirmed || []).includes(month)
                      ? '<span class="pill done">本月已确认</span>'
                      : `<button class="btn tiny" data-confirm-rec="${esc(x.category)}" type="button">确认已付</button>`
                  }</span></div>`
              )
              .join("")}</div>
             <p class="muted small" style="margin:10px 0 0">合计 ${fmt(rec.total)}，占本月支出 ${rec.share}%。这部分是每月先要留出来的钱。</p>`
          : '<p class="muted">没有识别到稳定重复的支出。</p>'
      }
    </div>

    <div class="section">
      <div class="section-head"><h2>预算 vs 实际</h2><span class="note">只跟踪你设置的类别</span></div>
      ${
        budgeted.length
          ? `<div class="bars">${budgeted
              .map(
                (x) =>
                  `<div class="bar-row"><span class="name" title="${esc(x.category)}">${esc(
                    x.category
                  )}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.min(
                    100,
                    x.pct || 0
                  )}%;background:${
                    x.status === "over" ? "var(--red)" : x.status === "warn" ? "var(--amber)" : "var(--green)"
                  }"></div></div><span class="val">${fmt(
                    x.spent
                  )} / ${fmt(x.budget)} · ${x.pct}%</span></div>`
              )
              .join("")}</div>
             <p class="muted small" style="margin:10px 0 0">${budgetNote}</p>`
          : '<p class="muted">还没有设置预算。展开下面，给最在意的 1-3 个类别设个数。</p>'
      }
      <details class="budget-edit" ${budgeted.length ? "" : "open"}>
        <summary>设置 ${esc(monthLabel(month))} 预算</summary>
        <div class="budget-inputs">
          ${budgetCats
            .map(
              (c) =>
                `<label class="budget-input"><span>${esc(c)}</span><input type="number" min="0" step="50" data-budget-cat="${esc(
                  c
                )}" value="${budgets[c] ? esc(budgets[c]) : ""}" placeholder="不限制"></label>`
            )
            .join("")}
        </div>
        <button class="btn primary" id="saveBudgets" type="button">保存预算</button>
      </details>
    </div>

    <div class="section">
      <div class="section-head"><h2>每天花多少</h2><span class="note">绿=收入 · 红=支出（各自归一化）</span></div>
      <div class="daily">${daily}</div>
      <div class="daily-axis"><span>${esc(month)}-01</span><span>${esc(month)}-${String(
        s.daily.length
      ).padStart(2, "0")}</span></div>
    </div>

    <div class="section">
      <div class="section-head"><h2>账户</h2><span class="note">本月收入 / 支出 / 净额</span></div>
      <table><thead><tr><th>账户</th><th class="num">收入</th><th class="num">支出</th><th class="num">净额</th><th class="num">笔数</th></tr></thead><tbody>${accounts
        .map(
          (x) =>
            `<tr><td>${esc(x.account)}</td><td class="num">${fmt(x.income)}</td><td class="num">${fmt(
              x.expense
            )}</td><td class="num ${x.net < 0 ? "neg" : "pos"}">${fmt(x.net)}</td><td class="num">${
              x.count
            }</td></tr>`
        )
        .join("")}</tbody></table>
    </div>

    <div class="section">
      <div class="section-head"><h2>和上月、去年同月比</h2><span class="note">环比 / 同比</span></div>
      <table><thead><tr><th>项目</th><th class="num">本月</th><th class="num">上月</th><th class="num">环比</th><th class="num">去年同月</th></tr></thead><tbody>${compareRows}</tbody></table>
      <p class="muted small" style="margin:10px 0 0">储蓄率：本月 ${s.savingsRate}% · 上月 ${c.prev.savingsRate}% · 去年同月 ${c.yoy.savingsRate}%（${(
        s.savingsRate - c.prev.savingsRate
      ).toFixed(1)} pp）</p>
    </div>

    <div class="section">
      <div class="section-head"><h2>本月最大支出</h2><span class="note">前 5 笔</span></div>
      <table><thead><tr><th>日期</th><th>类别</th><th class="num">金额</th><th>备注</th></tr></thead><tbody>${topRows}</tbody></table>
    </div>

    ${
      f.total > 0
        ? `<div class="section"><div class="section-head"><h2>基金一句话</h2><span class="note">完整体检在「基金体检」页</span></div><p class="muted">总市值 ${fmt(
            f.total
          )}，前三大 ${f.top3.share}%，年费率约 ${fmt(f.feeDrag)}。${
            f.risk ? `<span style="color:#f0c98a">${esc(f.risk)}</span>` : ""
          }</p></div>`
        : ""
    }

    <div class="section">
      <div class="section-head"><h2>本地解读</h2><span class="note">不联网，按规则生成</span></div>
      <div class="ai-box"><p>${esc(narrative(state.records, month, state.holdings)).replace(
        /\n/g,
        "</p><p>"
      )}</p></div>
      ${
        state.aiText && state.aiMonth === month
          ? `<div class="ai-box"><h3>AI 解读</h3>${state.aiText
              .split(/\n+/)
              .filter(Boolean)
              .map((p) => `<p>${esc(p)}</p>`)
              .join("")}<div class="meta">只发送聚合数字；不发送账户名、备注、原始流水。</div></div>`
          : ""
      }
    </div>
  `;
}

function emptyBox(title, body) {
  return `<div class="empty"><h3>${esc(title)}</h3><p>${esc(body)}</p></div>`;
}

function renderFund() {
  const host = $("#fundReport");
  const f = fundDiagnostics(state.holdings);
  if (!state.holdings.length) {
    host.innerHTML = `
      <div class="empty">
        <h3>还没有基金持仓</h3>
        <p>去「导入」页粘贴持仓 CSV，或在下面手动添加。</p>
      </div>
      ${manualHoldingForm()}
    `;
    return;
  }
  const themes = f.themes
    .map(
      (t) => `<div class="bar-row"><span class="name" title="${esc(t.theme)}">${esc(
        t.theme
      )}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.min(
        100,
        t.share
      )}%;background:#e0ad5a"></div></div><span class="val">${fmt(t.value)} · ${
        t.share
      }%</span></div>`
    )
    .join("");
  const rows = f.list
    .map((h, i) => {
      const pnl = h.currentValue - (h.cost || 0);
      return `<tr>
        <td>${esc(h.name)}<div class="muted small">${esc(h.code || "—")}</div></td>
        <td>${esc(h.theme)}</td>
        <td class="num">${fmt(h.currentValue)}</td>
        <td class="num">${((h.currentValue / f.total) * 100).toFixed(1)}%</td>
        <td class="num ${pnl < 0 ? "neg" : "pos"}">${pnl >= 0 ? "+" : ""}${fmt(pnl)}</td>
        <td class="num">${esc(h.feeRate)}%</td>
        <td><button class="btn danger" data-del-holding="${i}" type="button">删除</button></td>
      </tr>`;
    })
    .join("");
  const overlaps = f.overlaps.length
    ? `<div class="risk">主题重叠：${f.overlaps
        .map((t) => `${esc(t.theme)}（${t.funds.map(esc).join(" / ")}）`)
        .join("；")}。同一主题多只基金，可能只是买了同一个 beta。</div>`
    : "";
  host.innerHTML = `
    <div class="kpis">
      ${kpi("总市值", fmt(f.total), `${f.list.length} 只基金`)}
      ${kpi("累计盈亏", `${f.pnl >= 0 ? "+" : ""}${fmt(f.pnl)}`, "按成本估算", f.pnl >= 0 ? "good" : "bad")}
      ${kpi("第一大", f.top1 ? `${f.top1.share}%` : "—", f.top1 ? esc(f.top1.name) : "", "amber")}
      ${kpi("年费率", fmt(f.feeDrag), "持有成本估算", "amber")}
    </div>
    ${f.risk ? `<div class="risk">${esc(f.risk)}。</div>` : ""}
    ${overlaps}
    <div class="section">
      <div class="section-head"><h2>主题暴露</h2><span class="note">按当前市值</span></div>
      <div class="bars">${themes}</div>
    </div>
    <div class="section">
      <div class="section-head"><h2>持仓明细</h2><span class="note">成本 / 市值 / 费率</span></div>
      <table><thead><tr><th>基金</th><th>主题</th><th class="num">市值</th><th class="num">占比</th><th class="num">盈亏</th><th class="num">费率</th><th></th></tr></thead><tbody>${rows}</tbody></table>
    </div>
    <div class="section">
      <div class="section-head"><h2>持仓体检</h2><span class="note">AI 只收到聚合数据</span></div>
      <button class="btn primary" id="fundAiBtn" type="button">AI 体检</button>
      ${
        state.fundAiText
          ? `<div class="ai-box">${state.fundAiText
              .split(/\n+/)
              .filter(Boolean)
              .map((p) => `<p>${esc(p)}</p>`)
              .join("")}<div class="meta">不推荐具体基金；只指出结构问题。</div></div>`
          : ""
      }
    </div>
    ${manualHoldingForm()}
  `;
  $("#fundAiBtn").addEventListener("click", aiFund);
}

function manualHoldingForm() {
  return `<div class="section">
    <div class="section-head"><h2>手动添加一只</h2><span class="note">不想做 CSV 就用这个</span></div>
    <div class="row">
      <input class="input" id="mhName" placeholder="名称" style="flex:2 1 140px" />
      <input class="input" id="mhCode" placeholder="代码" style="flex:1 1 80px" />
      <input class="input" id="mhValue" placeholder="当前市值" type="number" style="flex:1 1 100px" />
      <input class="input" id="mhCost" placeholder="成本" type="number" style="flex:1 1 100px" />
      <input class="input" id="mhTheme" placeholder="主题" style="flex:1 1 90px" />
      <input class="input" id="mhFee" placeholder="费率%" type="number" step="0.1" style="flex:1 1 80px" />
      <button class="btn primary" id="mhAdd" type="button">添加</button>
    </div>
  </div>`;
}

function addRule() {
  const keyword = $("#ruleKeyword").value.trim();
  const category = $("#ruleCategory").value.trim();
  const min = toNumber($("#ruleMin").value);
  const max = toNumber($("#ruleMax").value);
  const type = $("#ruleType").value;
  const match = $("#ruleMatch")?.value === "any" ? "any" : "all";

  if (!category) {
    toast("至少要填「归到类别」");
    return;
  }
  const conditions = [];
  if (keyword) conditions.push({ field: "remark", op: "contains", value: keyword });
  if (min > 0 && max > 0) conditions.push({ field: "amount", op: "between", value: [round2(min), round2(max)] });
  else if (min > 0) conditions.push({ field: "amount", op: "gte", value: round2(min) });
  else if (max > 0) conditions.push({ field: "amount", op: "lte", value: round2(max) });
  if (type) conditions.push({ field: "type", op: "is", value: type });
  if (!conditions.length) {
    toast("至少填一个条件：关键词、金额区间或收支类型");
    return;
  }

  const rule = normalizeRule({
    id: `rule-${Date.now()}`,
    conditions,
    match,
    actions: { category, account: $("#ruleAccount").value.trim() },
    stop: true,
  });
  const hits = countRuleHits(state.records, rule);
  state.rules.push(rule);
  save(LS_RULES, state.rules);
  renderRules();
  ["#ruleKeyword", "#ruleCategory", "#ruleAccount", "#ruleMin", "#ruleMax", "#ruleType"].forEach((sel) => {
    const el = $(sel);
    if (el) el.value = "";
  });
  toast(`规则已添加${hits ? `，可命中 ${hits} 笔` : ""}`);
}

function applyRulesToExisting() {
  if (!state.rules.length) {
    toast("还没有规则");
    return;
  }
  const before = state.records.length;
  let changed = 0;
  state.records = applyRules(state.records, state.rules);
  changed = state.records.filter((r) => r.ruleKeyword).length;
  save(LS_RECORDS, state.records);
  renderAll();
  toast(`已应用规则：${changed} 条账单命中（共 ${before} 条）`);
}

function saveBudgets() {
  const next = {};
  document.querySelectorAll("[data-budget-cat]").forEach((input) => {
    const value = toNumber(input.value);
    if (value > 0) next[input.dataset.budgetCat] = value;
  });
  state.budgets[state.month] = next;
  save(LS_BUDGETS, state.budgets);
  renderReport();
  toast("预算已保存");
}

function addManualHolding() {
  const name = $("#mhName").value.trim();
  const currentValue = toNumber($("#mhValue").value);
  if (!name || currentValue <= 0) {
    toast("至少填名称和当前市值");
    return;
  }
  state.holdings.push(
    normalizeHolding({
      code: $("#mhCode").value.trim(),
      name,
      amount: currentValue,
      cost: toNumber($("#mhCost").value),
      currentValue,
      theme: $("#mhTheme").value.trim() || "未分类",
      feeRate: toNumber($("#mhFee").value),
    })
  );
  save(LS_HOLDINGS, state.holdings);
  renderAll();
  toast("已添加");
}

async function aiReport() {
  if (state.aiBusy) return;
  if (!state.records.length) {
    toast("先导入账单");
    return;
  }
  state.aiBusy = true;
  const btn = $("#aiBtn");
  btn.disabled = true;
  btn.textContent = "解读中…";
  try {
    const payload = aiPayload(state.records, state.month, state.holdings, state.budgets);
    const prompt = `你是我的财务参谋。下面是我这个月的聚合数据（不含账户名和备注）。请写一份不超过 350 字的中文月报，固定结构：
1) 三句话总结收入、支出、结余、储蓄率；
2) 三个异常（只根据数据，不要编造）；
3) 两个可省项（给具体金额目标）；
4) 一个本月决策（只做一件事）。
不要用表格，不要用 Markdown 标题，用短段落。所有数字必须来自数据。
数据：${JSON.stringify(payload)}`;
    const text = await callAi(prompt, 900);
    state.aiText = text;
    state.aiMonth = state.month;
    renderReport();
    toast("AI 解读已生成");
  } catch (err) {
    toast(`AI 不可用：${err.message}。已保留本地解读。`);
  } finally {
    state.aiBusy = false;
    btn.disabled = false;
    btn.textContent = "AI 解读";
  }
}

async function aiFund() {
  if (state.aiBusy) return;
  state.aiBusy = true;
  const btn = $("#fundAiBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "体检中…";
  }
  try {
    const f = fundDiagnostics(state.holdings);
    const payload = {
      total: f.total,
      pnl: f.pnl,
      top1Share: f.top1 ? f.top1.share : 0,
      top3Share: f.top3.share,
      feeDrag: f.feeDrag,
      themes: f.themes.map((t) => ({ theme: t.theme, share: t.share })),
      overlapThemes: f.overlaps.map((t) => t.theme),
    };
    const prompt = `你是我的基金体检顾问。只根据下面的聚合数据，指出集中度、主题重叠、费率拖累，给出 3 条不超过 250 字的中文建议。不要推荐具体基金，不要预测涨跌。
数据：${JSON.stringify(payload)}`;
    const text = await callAi(prompt, 700);
    state.fundAiText = text;
    renderFund();
    toast("体检完成");
  } catch (err) {
    toast(`AI 不可用：${err.message}`);
  } finally {
    state.aiBusy = false;
    const b = $("#fundAiBtn");
    if (b) {
      b.disabled = false;
      b.textContent = "AI 体检";
    }
  }
}

async function callAi(prompt, maxTokens) {
  const last = Number(localStorage.getItem("moneyx.ai.last") || 0);
  const wait = 30000 - (Date.now() - last);
  if (wait > 0) throw new Error(`请等待 ${Math.ceil(wait / 1000)} 秒再试`);
  localStorage.setItem("moneyx.ai.last", String(Date.now()));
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
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new Error("空响应");
    return content.trim();
  } finally {
    clearTimeout(timer);
  }
}

function parseAny(text, filename = "") {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) throw new Error("内容为空");
  if (/\.json$/i.test(filename) || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return { kind: "records", ...parseFinanceJson(trimmed) };
  }
  if (/代码\s*[,，\t]/.test(trimmed.split(/\r?\n/)[0] || "") || /current_value/i.test(trimmed.split(/\r?\n/)[0] || "")) {
    return { kind: "holdings", ...parseHoldingsCsv(trimmed) };
  }
  return { kind: "records", ...parseFinanceCsv(trimmed) };
}

function importRecords(text, filename = "") {
  try {
    let backup = null;
    try {
      const obj = JSON.parse(text);
      if (obj && obj.app === "moneyx") backup = obj;
    } catch {
      // not a JSON backup
    }
    if (backup) {
      if (state.records.length && !window.confirm("恢复备份会覆盖当前数据，继续？")) return;
      state.records = (backup.records || []).map(normalizeRecord).filter(Boolean);
      state.holdings = (backup.holdings || []).map(normalizeHolding).filter((h) => h.name);
      state.rules = (backup.rules || []).map(normalizeRule).filter((r) => r.keyword && r.category);
      state.budgets = normalizeBudgets(backup.budgets || {});
      state.recurring = normalizeRecurring(backup.recurring || {});
      save(LS_RECORDS, state.records);
      save(LS_HOLDINGS, state.holdings);
      save(LS_RULES, state.rules);
      save(LS_BUDGETS, state.budgets);
      save(LS_RECURRING, state.recurring);
      state.month = listMonths(state.records)[0] || state.month;
      renderAll();
      $("#importResult").innerHTML = `已恢复 Money X-Ray 备份：<b>${state.records.length}</b> 笔账单、<b>${state.holdings.length}</b> 只基金、<b>${state.rules.length}</b> 条规则。`;
      toast("备份已恢复");
      return;
    }

    const parsed = parseAny(text, filename);
    if (parsed.kind === "holdings") {
      importHoldings(text);
      return;
    }
    const records = parsed.records || [];
    if (!records.length) {
      $("#importResult").innerHTML = `<span class="err">没有解析到有效账单。检查日期、类型、金额三列。</span>`;
      return;
    }
    const hadCurrent = state.records.some((r) => monthKey(r.date) === state.month);
    const tagged = records.map((r) => ({
      ...r,
      importedId: r.importedId || (r.externalId ? `ext-${r.externalId}` : recordKey(r)),
    }));
    const withRules = applyRules(tagged, state.rules);
    const replace = $("#replaceRecords").checked;
    const { kept, duplicates } = dedupeIncoming(replace ? [] : state.records, withRules);
    state.records = replace ? kept : [...state.records, ...kept];
    state.records.sort((a, b) => a.date.localeCompare(b.date));
    save(LS_RECORDS, state.records);
    const months = listMonths(state.records);
    if (!hadCurrent) state.month = months[0] || state.month;
    renderAll();
    const ruled = withRules.filter((r) => r.ruleKeyword).length;
    $("#importResult").innerHTML = `已导入 <b>${kept.length}</b> 条${parsed.skipped ? `，跳过无效 ${parsed.skipped} 条` : ""}${
      ruled ? `，规则归类 <b>${ruled}</b> 条` : ""
    }${duplicates.length ? `，跳过重复 <b>${duplicates.length}</b> 条` : ""}。当前共 <b>${
      state.records.length
    }</b> 笔，覆盖 <b>${months.length}</b> 个月。`;
    toast("账单已导入");
  } catch (err) {
    const message =
      err instanceof SyntaxError ? "JSON 格式不正确，请检查备份文件是否完整" : err.message;
    $("#importResult").innerHTML = `<span class="err">解析失败：${esc(message)}</span>`;
  }
}

function importHoldings(text) {
  try {
    const { holdings, skipped } = parseHoldingsCsv(text);
    if (!holdings.length) {
      $("#holdingResult").innerHTML = `<span class="err">没有解析到持仓。检查表头：代码,名称,金额,成本,当前市值,主题,费率</span>`;
      return;
    }
    state.holdings = holdings;
    save(LS_HOLDINGS, state.holdings);
    renderAll();
    $("#holdingResult").innerHTML = `已导入 <b>${holdings.length}</b> 只基金${skipped ? `，跳过 ${skipped} 行` : ""}。`;
    toast("持仓已导入");
  } catch (err) {
    $("#holdingResult").innerHTML = `<span class="err">解析失败：${esc(err.message)}</span>`;
  }
}

async function readFile(file) {
  if (file.size > 8 * 1024 * 1024) throw new Error("文件超过 8MB");
  return file.text();
}

function download(name, text, type = "text/csv;charset=utf-8") {
  const blob = new Blob([text], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function exportRaw() {
  download(
    `moneyx-backup-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify(
      {
        app: "moneyx",
        schema_version: 2,
        exportedAt: new Date().toISOString(),
        records: state.records,
        holdings: state.holdings,
        rules: state.rules,
        budgets: state.budgets,
        recurring: state.recurring,
      },
      null,
      2
    ),
    "application/json"
  );
}

function bind() {
  document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
  $("#chooseFile").addEventListener("click", () => $("#file").click());
  $("#file").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      importRecords(await readFile(f), f.name);
    } catch (err) {
      toast(err.message);
    }
    e.target.value = "";
  });
  const drop = $("#drop");
  ["dragenter", "dragover"].forEach((ev) =>
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.classList.add("over");
    })
  );
  ["dragleave", "drop"].forEach((ev) =>
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.classList.remove("over");
    })
  );
  drop.addEventListener("drop", async (e) => {
    const f = e.dataTransfer.files[0];
    if (!f) return;
    try {
      importRecords(await readFile(f), f.name);
    } catch (err) {
      toast(err.message);
    }
  });
  $("#importText").addEventListener("click", () => importRecords($("#paste").value));
  $("#chooseHolding").addEventListener("click", () => $("#holdingFile").click());
  $("#holdingFile").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      importHoldings(await readFile(f));
    } catch (err) {
      toast(err.message);
    }
    e.target.value = "";
  });
  $("#importHoldingText").addEventListener("click", () => importHoldings($("#holdingPaste").value));
  $("#downloadHoldingTemplate").addEventListener("click", () =>
    download(
      "moneyx-holdings-template.csv",
      "\ufeff代码,名称,金额,成本,当前市值,主题,费率\n110011,易方达中小盘,60000,55000,62000,主动权益,1.5\n"
    )
  );
  $("#loadSample").addEventListener("click", loadSample);
  $("#sampleTop")?.addEventListener("click", loadSample);
  function loadSample() {
    const sample = sampleData();
    state.records = sample.records;
    state.holdings = sample.holdings;
    state.budgets = {
      "2026-11": { 房租: 6500, 餐饮: 1500, SPA: 1500, 旅行: 3000, 购物: 800 },
    };
    save(LS_RECORDS, state.records);
    save(LS_HOLDINGS, state.holdings);
    save(LS_BUDGETS, state.budgets);
    state.month = listMonths(state.records)[0];
    state.aiText = "";
    state.fundAiText = "";
    renderAll();
    setTab("report");
    toast("已载入虚构示例，随时可清空");
  }
  $("#exportRaw").addEventListener("click", exportRaw);
  $("#addRule").addEventListener("click", addRule);
  $("#applyRules").addEventListener("click", applyRulesToExisting);
  $("#clearAll").addEventListener("click", () => {
    if (!state.clearArmed) {
      state.clearArmed = true;
      $("#clearAll").textContent = "再点一次确认清空";
      setTimeout(() => {
        state.clearArmed = false;
        $("#clearAll").textContent = "清空本机数据";
      }, 4000);
      return;
    }
    state.records = [];
    state.holdings = [];
    state.rules = [];
    state.budgets = {};
    state.recurring = {};
    state.aiText = "";
    state.fundAiText = "";
    localStorage.removeItem(LS_RECORDS);
    localStorage.removeItem(LS_HOLDINGS);
    localStorage.removeItem(LS_RULES);
    localStorage.removeItem(LS_BUDGETS);
    localStorage.removeItem(LS_RECURRING);
    state.clearArmed = false;
    $("#clearAll").textContent = "清空本机数据";
    renderAll();
    toast("已清空");
  });
  $("#prevMonth").addEventListener("click", () => {
    state.month = shiftMonth(state.month, -1);
    renderMonthOptions();
    renderReport();
  });
  $("#nextMonth").addEventListener("click", () => {
    state.month = shiftMonth(state.month, 1);
    renderMonthOptions();
    renderReport();
  });
  $("#monthSelect").addEventListener("change", (e) => {
    state.month = e.target.value;
    renderReport();
  });
  $("#aiBtn").addEventListener("click", aiReport);
  $("#printBtn").addEventListener("click", () => window.print());
  $("#mdBtn").addEventListener("click", async () => {
    const md = toReportMarkdown(state.records, state.month, state.holdings, state.aiText, state.budgets);
    try {
      await navigator.clipboard.writeText(md);
      toast("Markdown 已复制");
    } catch {
      toast("复制失败，请手动选择页面内容");
    }
  });
  document.addEventListener("click", async (e) => {
    const copy = e.target.closest("[data-copy]");
    if (copy) {
      try {
        await navigator.clipboard.writeText(copy.dataset.copy);
        toast("已复制为待办");
      } catch {
        toast("复制失败");
      }
      return;
    }
    const delRule = e.target.closest("[data-del-rule]");
    if (delRule) {
      state.rules.splice(Number(delRule.dataset.delRule), 1);
      save(LS_RULES, state.rules);
      renderRules();
      toast("规则已删除");
      return;
    }
    if (e.target.id === "saveBudgets") {
      saveBudgets();
      return;
    }
    const confirmRec = e.target.closest("[data-confirm-rec]");
    if (confirmRec) {
      const category = confirmRec.dataset.confirmRec;
      const current = state.recurring[category] || { confirmed: [], skipped: [] };
      const set = new Set(current.confirmed || []);
      set.has(state.month) ? set.delete(state.month) : set.add(state.month);
      state.recurring[category] = { ...current, confirmed: [...set].sort() };
      save(LS_RECURRING, state.recurring);
      renderReport();
      toast(set.has(state.month) ? "已确认本月支付" : "已撤销确认");
      return;
    }
    const del = e.target.closest("[data-del-holding]");
    if (del) {
      state.holdings.splice(Number(del.dataset.delHolding), 1);
      save(LS_HOLDINGS, state.holdings);
      renderAll();
      toast("已删除");
      return;
    }
    if (e.target.id === "mhAdd") addManualHolding();
  });
}

function runSelfTest() {
  const checks = [];
  const ok = (name, cond) => checks.push([name, !!cond]);
  ok("score", toNumber("¥1,234") === 1234);
  ok("date", normalizeDate("20261120") === "2026-11-20");
  const sample = sampleData();
  ok("summary", summarize(sample.records, "2026-11").expense === 17200);
  ok("funds", fundDiagnostics(sample.holdings).total === 242000);
  ok(
    "rules",
    applyRules([{ id: "1", date: "2026-11-01", type: "expense", amount: 1, category: "x", remark: "咖啡" }], [
      { keyword: "咖啡", category: "咖啡因" },
    ])[0].category === "咖啡因"
  );
  ok("dom", !!document.querySelector("#monthSelect") && !!document.querySelector("#report"));
  const passed = checks.filter(([, v]) => v).length;
  const el = $("#selftest");
  el.textContent = `自检 ${passed}/${checks.length}`;
  el.className = `selftest ${passed === checks.length ? "ok" : "fail"}`;
  window.__moneyxSelfTest = () => checks;
}

window.__moneyx = { state, renderAll, importRecords };
bind();
renderAll();
setTab("import");
runSelfTest();
