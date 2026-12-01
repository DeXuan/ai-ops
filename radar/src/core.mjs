// Pure functions for the radar dashboard. No DOM here.
export const WEIGHTS = { need: 0.35, fit: 0.25, feasible: 0.25, distribution: 0.15 };

export function scoreTotal(scores = {}) {
  const n = (k) => {
    const v = Number(scores[k]);
    return Number.isFinite(v) ? Math.max(0, Math.min(10, v)) : 0;
  };
  const sum =
    n("need") * WEIGHTS.need +
    n("fit") * WEIGHTS.fit +
    n("feasible") * WEIGHTS.feasible +
    n("distribution") * WEIGHTS.distribution;
  return Math.round(sum * 100) / 10;
}

export function interestBoost(idea, interests = []) {
  const hits = (idea?.tags || []).filter((t) => (interests || []).includes(t)).length;
  return Math.min(10, hits * 5);
}

export function tier(total) {
  if (total >= 75) return { key: "now", label: "立即做", cls: "now" };
  if (total >= 60) return { key: "try", label: "值得试", cls: "try" };
  return { key: "watch", label: "先观察", cls: "watch" };
}

export function filterIdeas(ideas, { status = "all", query = "", tag = "all" } = {}, decisions = {}) {
  const q = query.trim().toLowerCase();
  return (ideas || []).filter((idea) => {
    const d = decisions[idea.id]?.status || "open";
    if (status !== "all" && d !== status) return false;
    if (tag !== "all" && !(idea.tags || []).includes(tag)) return false;
    if (!q) return true;
    return [idea.title, idea.one_liner, idea.need, idea.fit, idea.why_now]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
}

export function allTags(ideas) {
  const counts = new Map();
  for (const idea of ideas || []) {
    for (const tag of idea.tags || []) counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function decisionStats(ideas, decisions = {}) {
  const out = { all: ideas.length, open: 0, do: 0, skip: 0 };
  for (const idea of ideas) {
    const status = decisions[idea.id]?.status;
    if (status === "do" || status === "skip") out[status] += 1;
    else out.open += 1;
  }
  return out;
}

export function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

export function staleHours(payload, now = Date.now()) {
  if (!payload?.generated_at) return Infinity;
  const t = new Date(payload.generated_at).getTime();
  if (Number.isNaN(t)) return Infinity;
  return (now - t) / 36e5;
}

export function safeUrl(url) {
  return /^https?:\/\//i.test(String(url || "")) ? url : "";
}

export function toMarkdown(idea, date = "") {
  const ev = (idea.evidence || [])
    .map((e) => `- [${e.source}] ${e.title} — ${safeUrl(e.url)}`)
    .join("\n");
  const mvp = (idea.mvp || []).map((s, i) => `${i + 1}. ${s}`).join("\n");
  return `# ${idea.title}

> ${idea.one_liner}

- 日期：${date || "—"}
- 总分：${idea.total ?? scoreTotal(idea.scores)} / 100
- 评分：需求 ${idea.scores?.need ?? "—"} · 匹配 ${idea.scores?.fit ?? "—"} · 可交付 ${
    idea.scores?.feasible ?? "—"
  } · 渠道 ${idea.scores?.distribution ?? "—"}
${idea.duplicate_of ? `- ⚠️ 可能重复：/web/${idea.duplicate_of}/\n` : ""}
## 需求
${idea.need || "—"}

## 为什么现在
${idea.why_now || "—"}

## 与我的资产
${idea.fit || "—"}

## 7 天 MVP
${mvp || "—"}

## 风险
${idea.risks || "—"}

## 证据
${ev || "—"}
`;
}

export function decisionLabel(status) {
  return status === "do" ? "要做" : status === "skip" ? "不做" : "未决";
}
