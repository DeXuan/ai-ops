// UI for the radar dashboard. Expects core.mjs to be inlined above.
const LS_KEY = "radar.decisions.v1";
const REASONS = {
  do: ["复用现有资产", "一周能做完", "有人愿意用", "我自己想用"],
  skip: ["已有类似", "太复杂", "没渠道", "不感兴趣", "证据不足"],
  open: ["先放着", "需要更多信息"],
};

const state = {
  payload: null,
  interests: (() => {
    try {
      return JSON.parse(localStorage.getItem("radar.interests.v1") || "[]") || [];
    } catch {
      return [];
    }
  })(),
  decisions: loadDecisions(),
  status: "all",
  query: "",
  tag: "all",
  date: "",
  dates: [],
  editing: null,
  editStatus: "do",
};

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

function loadDecisions() {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function saveDecisions() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(state.decisions));
  } catch {
    toast("本机存储不可用，决策只在本次会话有效");
  }
}

function toast(message) {
  let el = $("#toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.setAttribute("role", "status");
    el.style.cssText =
      "position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:#1c2531;border:1px solid rgba(255,255,255,.18);color:#e8edf4;padding:9px 14px;border-radius:999px;font:13px/1.4 -apple-system,Segoe UI,sans-serif;z-index:80;box-shadow:0 10px 30px rgba(0,0,0,.45)";
    document.body.appendChild(el);
  }
  el.textContent = message;
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.remove(), 2600);
}

async function load(date = state.date) {
  const list = $("#list");
  list.innerHTML = "";
  const url = date ? `./data/${date}.json` : "./data/latest.json";
  try {
    const resp = await fetch(`${url}?t=${Date.now()}`, { cache: "no-store" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    state.payload = await resp.json();
  } catch (err) {
    if (date) {
      state.date = "";
      return load("");
    }
    state.payload = null;
    renderEmpty(
      `还没有数据：<code>python3 radar/collect.py</code><br><span style="font-size:12px;color:#6b7787">${esc(
        err.message
      )}</span>`
    );
    renderMeta();
    return;
  }
  render();
}

function render() {
  renderMeta();
  renderHero();
  renderTags();
  renderTabs();
  renderList();
}

function renderTags() {
  const sel = $("#tagFilter");
  const ideas = state.payload?.ideas || [];
  const tags = allTags(ideas);
  const starred = ideas.filter((i) => (i.tags || []).some((t) => state.interests.includes(t))).length;
  sel.innerHTML =
    '<option value="all">全部标签</option>' +
    (starred ? `<option value="star">★ 关注 (${starred})</option>` : "") +
    tags.map(([tag, n]) => `<option value="${esc(tag)}">${esc(tag)} (${n})</option>`).join("");
  if (state.tag === "star" && !starred) state.tag = "all";
  if (state.tag !== "all" && state.tag !== "star" && !tags.some(([tag]) => tag === state.tag)) {
    state.tag = "all";
  }
  sel.value = state.tag;
}

function toggleInterest(tag) {
  const set = new Set(state.interests);
  set.has(tag) ? set.delete(tag) : set.add(tag);
  state.interests = [...set].sort();
  try {
    localStorage.setItem("radar.interests.v1", JSON.stringify(state.interests));
  } catch {
    toast("本机存储不可用");
  }
  renderTags();
  renderList();
  toast(set.has(tag) ? `已关注 #${tag}` : `已取消关注 #${tag}`);
}

async function loadIndex() {
  try {
    const resp = await fetch(`./data/index.json?t=${Date.now()}`, { cache: "no-store" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    state.dates = data.dates || [];
  } catch {
    state.dates = [];
  }
  const sel = $("#dateSelect");
  const current = state.dates.find((d) => d.date === state.payload?.date);
  sel.innerHTML =
    '<option value="">最新</option>' +
    state.dates
      .map(
        (d) =>
          `<option value="${esc(d.date)}">${esc(d.date)}${
            d.ai_stage === "full" ? " · AI" : d.ai_stage === "select_only" ? " · 初筛" : ""
          }</option>`
      )
      .join("");
  sel.value = state.date || "";
  if (current) sel.title = current.titles?.slice(0, 3).join(" / ") || "";
}

function aiStage(p) {
  return p?.ai_stage || (p?.ai_generated ? "full" : "heuristic");
}

function renderMeta() {
  const meta = $("#meta");
  const p = state.payload;
  if (!p) {
    meta.innerHTML = '<span class="badge warn">未连接数据</span>';
    return;
  }
  const hours = staleHours(p);
  const stale = hours > 36;
  const sourceHealth = Object.entries(p.source_status || {})
    .map(([k, v]) => `<span class="badge ${v.ok ? "ok" : "warn"}">${esc(k)} ${v.count}</span>`)
    .join(" ");
  const stage = aiStage(p);
  const ai =
    stage === "full"
      ? '<span class="badge ok">AI 已分析</span>'
      : stage === "select_only"
        ? '<span class="badge warn">AI 初筛</span>'
        : '<span class="badge warn">AI 未参与</span>';
  const sources = Object.entries(p.source_counts || {})
    .map(([k, v]) => {
      const health = p.source_status?.[k];
      const mark = health && health.ok === false ? "⚠" : "";
      return `${esc(k)} ${v}${mark}`;
    })
    .join(" · ");
  meta.innerHTML = `
    <div>${ai} ${stale ? '<span class="badge warn">数据超过 36 小时</span>' : ""}</div>
    <div>${sourceHealth}</div>
    <div><b>${esc(p.date || "—")}</b> · ${esc(p.item_count || 0)} 条候选</div>
    <div>${sources || "—"}</div>
  `;
}

function sortedIdeas() {
  const score = (idea) =>
    (idea.total ?? scoreTotal(idea.scores)) + interestBoost(idea, state.interests);
  return [...(state.payload?.ideas || [])].sort((a, b) => score(b) - score(a));
}

function renderHero() {
  const hero = $("#hero");
  const p = state.payload;
  if (!p) {
    hero.innerHTML = "";
    return;
  }
  const stats = decisionStats(p.ideas || [], state.decisions);
  const top = sortedIdeas()[0];
  const open = top && !state.decisions[top.id];
  const dupCount = (p.ideas || []).filter((x) => x.duplicate_of).length;
  const dedup = p.dedup_skipped || 0;
  hero.innerHTML = `
    <p class="memo">${esc(p.memo || "今天没有忠告，只有三个候选。")}</p>
    <p class="hint">
      ${
        open
          ? `本周只做一个：<b style="color:#f3d7ab">${esc(top.title)}</b>（${esc(
              tier(top.total).label
            )} · ${top.total} 分）`
          : `已决策 ${stats.do + stats.skip} / ${stats.all} 个候选`
      }
      ${dupCount ? ` · <span class="warnline">${dupCount} 个机会与已有应用可能重复</span>` : ""}
      ${dedup ? ` · 今天跳过 ${dedup} 条近 14 天重复来源` : ""}
      ${stats.open === 0 && stats.all > 0 ? " · 今天已经收工，别再刷了。" : ""}
    </p>
  `;
}

function renderTabs() {
  const tabs = $("#tabs");
  const ideas = state.payload?.ideas || [];
  const stats = decisionStats(ideas, state.decisions);
  const defs = [
    ["all", "全部", stats.all],
    ["open", "未决", stats.open],
    ["do", "要做", stats.do],
    ["skip", "不做", stats.skip],
  ];
  tabs.innerHTML = defs
    .map(
      ([key, label, n]) => `
      <button class="tab" role="tab" aria-selected="${state.status === key}" data-status="${key}">
        ${label}<span class="n">${n}</span>
      </button>`
    )
    .join("");
}

function renderList() {
  const list = $("#list");
  const ideas = sortedIdeas();
  let filtered = filterIdeas(
    ideas,
    { status: state.status, query: state.query, tag: state.tag === "star" ? "all" : state.tag },
    state.decisions
  );
  if (state.tag === "star") {
    filtered = filtered.filter((i) => (i.tags || []).some((t) => state.interests.includes(t)));
  }
  if (!state.payload) return;
  if (!filtered.length) {
    renderEmpty(
      ideas.length
        ? "这个筛选下没有候选。换个筛选，或者清空搜索。"
        : "今天没有生成候选。检查采集器日志，或明天再来。"
    );
    return;
  }
  $("#empty").hidden = true;
  list.innerHTML = filtered.map(cardHtml).join("");
}

function cardHtml(idea, index) {
  const t = tier(idea.total ?? scoreTotal(idea.scores));
  const d = state.decisions[idea.id];
  const statusCls = d?.status === "do" ? "do" : d?.status === "skip" ? "skip" : "";
  const labels = [];
  if (idea.duplicate_of) {
    labels.push(
      `<span class="pill dup">可能重复 <a href="/web/${encodeURIComponent(
        idea.duplicate_of
      )}/" target="_blank" rel="noopener" style="color:inherit">${esc(idea.duplicate_of)}</a></span>`
    );
  }
  if (d?.status === "do") labels.push('<span class="pill done">已标记要做</span>');
  if (d?.status === "skip") labels.push('<span class="pill skipped">已标记不做</span>');
  if (aiStage(state.payload) === "select_only") labels.push('<span class="pill">仅 AI 初筛</span>');
  if (aiStage(state.payload) === "heuristic") labels.push('<span class="pill">AI 未参与</span>');

  const evidence = (idea.evidence || [])
    .map((e) => {
      const url = safeUrl(e.url);
      return `<a href="${esc(url || "#")}" target="_blank" rel="noopener"><span class="src">${esc(
        e.source
      )}</span>${esc(e.title)}</a>`;
    })
    .join("");

  const mvp = (idea.mvp || []).map((s) => `<li>${esc(s)}</li>`).join("");
  return `
  <article class="card ${t.cls} ${statusCls}" data-id="${esc(idea.id)}">
    <div class="card-head">
      <div class="rank">${String(index + 1).padStart(2, "0")}</div>
      <div class="title-wrap">
        <h2 class="title">${esc(idea.title)}</h2>
        <p class="one-liner">${esc(idea.one_liner)}</p>
        <div class="labels">${labels.join("")}</div>
      </div>
      <div class="score">
        <div class="total">${idea.total ?? scoreTotal(idea.scores)}<small>/100</small></div>
        <div class="tier">${t.label}</div>
      </div>
    </div>
    <div class="bars">
      ${bar("需求", idea.scores?.need)}
      ${bar("匹配", idea.scores?.fit)}
      ${bar("可交付", idea.scores?.feasible)}
      ${bar("渠道", idea.scores?.distribution)}
    </div>
    <div class="body">
      <div class="block"><h3>需求</h3><p>${esc(idea.need)}</p></div>
      <div class="block"><h3>为什么现在</h3><p>${esc(idea.why_now)}</p></div>
      <div class="block"><h3>与我的资产</h3><p>${esc(idea.fit)}</p></div>
      <div class="block"><h3>证据</h3><div class="evidence">${evidence}</div></div>
      ${
        (idea.community || []).length
          ? `<div class="block"><h3>社区讨论</h3><div class="community">${(idea.community || [])
              .map((x) => `<p>${esc(x)}</p>`)
              .join("")}</div></div>`
          : ""
      }
      <div class="block"><h3>7 天 MVP</h3><ol class="mvp">${mvp}</ol></div>
      <div class="block"><h3>风险</h3><p class="risk">${esc(idea.risks)}</p></div>
    </div>
    <div class="actions">
      <button class="btn good" data-act="do" type="button">要做</button>
      <button class="btn bad" data-act="skip" type="button">不做</button>
      <span class="spacer"></span>
      <button class="btn ghost" data-act="prd" type="button">复制立项卡</button>
      <button class="btn ghost" data-act="decide" type="button">记录理由</button>
    </div>
  </article>`;
}

function bar(label, value) {
  const v = Math.max(0, Math.min(10, Number(value) || 0));
  return `<div class="bar"><label><span>${label}</span><span>${v}</span></label><div class="track"><div class="fill" style="width:${v * 10}%"></div></div></div>`;
}

function renderEmpty(html) {
  const empty = $("#empty");
  empty.hidden = false;
  empty.innerHTML = `<h2>没有可展示的候选</h2><p>${html}</p>`;
  $("#list").innerHTML = "";
}

function findIdea(id) {
  return (state.payload?.ideas || []).find((x) => x.id === id);
}

function toggleDecision(id, status) {
  const current = state.decisions[id]?.status;
  if (current === status) {
    delete state.decisions[id];
    toast("已撤销");
  } else {
    state.decisions[id] = { status, reason: "", note: "", at: Date.now() };
    toast(status === "do" ? "已标记要做" : "已标记不做");
  }
  saveDecisions();
  render();
}

function openDecision(id, preset = "do") {
  const idea = findIdea(id);
  if (!idea) return;
  state.editing = id;
  state.trigger = document.activeElement;
  state.editStatus = state.decisions[id]?.status || preset;
  $("#modal-title").textContent = state.editStatus === "skip" ? "为什么不做" : "记录决策理由";
  $("#modal-idea").textContent = idea.title;
  $("#note").value = state.decisions[id]?.note || "";
  renderReasons();
  $("#modal").hidden = false;
  $("#app").inert = true;
  $("#note").focus();
}

function renderReasons() {
  const current = state.decisions[state.editing]?.reason || "";
  const list = REASONS[state.editStatus] || REASONS.open;
  $("#reasons").innerHTML = list
    .map(
      (r) =>
        `<button class="reason" type="button" data-reason="${esc(r)}" aria-pressed="${r === current}">${esc(
          r
        )}</button>`
    )
    .join("");
}

function saveDecision() {
  const id = state.editing;
  if (!id) return;
  const reason = $("#reasons .reason[aria-pressed='true']")?.dataset.reason || "";
  state.decisions[id] = {
    status: state.editStatus,
    reason,
    note: $("#note").value.trim().slice(0, 400),
    at: Date.now(),
  };
  saveDecisions();
  closeModal();
  render();
  toast("决策已保存");
}

function closeModal() {
  $("#modal").hidden = true;
  $("#app").inert = false;
  state.editing = null;
  state.trigger?.focus?.();
  state.trigger = null;
}

function trapFocus(e) {
  if (e.key !== "Tab" || $("#modal").hidden) return;
  const root = $("#modal .modal-card");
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

async function copyPrd(id) {
  const idea = findIdea(id);
  if (!idea) return;
  const text = toMarkdown(idea, state.payload?.date);
  try {
    await navigator.clipboard.writeText(text);
    toast("立项卡已复制，去粘到你的笔记里");
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    toast("立项卡已复制");
  }
}

function exportDecisions() {
  const payload = {
    exported_at: new Date().toISOString(),
    radar_date: state.payload?.date || null,
    decisions: state.decisions,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `radar-decisions-${state.payload?.date || "export"}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function bind() {
  $("#tabs").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-status]");
    if (!btn) return;
    state.status = btn.dataset.status;
    renderTabs();
    renderList();
  });
  $("#search").addEventListener("input", (e) => {
    state.query = e.target.value;
    renderList();
  });
  $("#tagFilter").addEventListener("change", (e) => {
    state.tag = e.target.value;
    renderList();
  });
  $("#export").addEventListener("click", exportDecisions);
  $("#reload").addEventListener("click", () => load(state.date));
  $("#dateSelect").addEventListener("change", (e) => {
    state.date = e.target.value;
    load(state.date);
  });
  $("#list").addEventListener("click", (e) => {
    const interest = e.target.closest("[data-interest]");
    if (interest) {
      toggleInterest(interest.dataset.interest);
      return;
    }
    const card = e.target.closest("[data-id]");
    const btn = e.target.closest("[data-act]");
    if (!card || !btn) return;
    const id = card.dataset.id;
    const act = btn.dataset.act;
    if (act === "do" || act === "skip") toggleDecision(id, act);
    if (act === "decide") openDecision(id, act);
    if (act === "prd") copyPrd(id);
  });
  $("#modal").addEventListener("click", (e) => {
    if (e.target.id === "modal" || e.target.closest("[data-close]")) closeModal();
  });
  $("#reasons").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-reason]");
    if (!btn) return;
    const was = btn.getAttribute("aria-pressed") === "true";
    $("#reasons")
      .querySelectorAll("[data-reason]")
      .forEach((b) => b.setAttribute("aria-pressed", "false"));
    btn.setAttribute("aria-pressed", was ? "false" : "true");
  });
  $("#save").addEventListener("click", saveDecision);
  $("#clear").addEventListener("click", () => {
    if (state.editing) delete state.decisions[state.editing];
    saveDecisions();
    closeModal();
    render();
    toast("已清除");
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("#modal").hidden) closeModal();
    trapFocus(e);
  });
}

function runSelfTest() {
  const checks = [];
  const ok = (name, cond) => checks.push([name, !!cond]);
  ok("scoreTotal 100", scoreTotal({ need: 10, fit: 10, feasible: 10, distribution: 10 }) === 100);
  ok("tier now", tier(76).label === "立即做");
  ok(
    "filter status",
    filterIdeas(
      [{ id: "a" }, { id: "b" }],
      { status: "do" },
      { a: { status: "do" } }
    ).length === 1
  );
  ok("markdown", toMarkdown({ title: "T", one_liner: "x" }).includes("# T"));
  ok("tags", allTags([{ tags: ["AI"] }, { tags: ["AI", "工具"] }]).length === 2);
  ok("dom", !!document.querySelector("#list") && !!document.querySelector("#modal"));
  const passed = checks.filter(([, v]) => v).length;
  const el = $("#selftest");
  el.textContent = `自检 ${passed}/${checks.length}`;
  el.className = `selftest ${passed === checks.length ? "ok" : "fail"}`;
  window.__radarSelfTest = () => checks;
  return checks;
}

window.__radar = { state, render, load };
bind();
renderMeta();
loadIndex()
  .then(() => load(state.date))
  .then(runSelfTest);
