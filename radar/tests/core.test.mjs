import test from "node:test";
import assert from "node:assert/strict";
import {
  scoreTotal,
  tier,
  filterIdeas,
  allTags,
  interestBoost,
  decisionStats,
  formatDate,
  staleHours,
  safeUrl,
  toMarkdown,
  decisionLabel,
} from "../src/core.mjs";

test("scoreTotal uses weights and clamps", () => {
  assert.equal(scoreTotal({ need: 10, fit: 10, feasible: 10, distribution: 10 }), 100);
  assert.equal(scoreTotal({ need: 10, fit: 0, feasible: 0, distribution: 0 }), 35);
  assert.equal(scoreTotal({ need: 99, fit: -5, feasible: "x", distribution: 2 }), 38);
  assert.equal(scoreTotal({}), 0);
});

test("tier boundaries", () => {
  assert.equal(tier(75).label, "立即做");
  assert.equal(tier(74.9).label, "值得试");
  assert.equal(tier(60).label, "值得试");
  assert.equal(tier(59.9).label, "先观察");
});

test("filterIdeas by status and query", () => {
  const ideas = [
    { id: "a", title: "家庭账本", need: "记账", one_liner: "x", fit: "", why_now: "" },
    { id: "b", title: "服务器巡检", need: "运维", one_liner: "", fit: "", why_now: "" },
  ];
  const decisions = { a: { status: "do" }, b: { status: "skip" } };
  assert.equal(filterIdeas(ideas, { status: "do" }, decisions).length, 1);
  assert.equal(filterIdeas(ideas, { status: "open" }, decisions).length, 0);
  assert.equal(filterIdeas(ideas, { status: "all", query: "服务" }, decisions).length, 1);
  assert.equal(filterIdeas(ideas, { status: "all", query: "不存在" }, decisions).length, 0);
  ideas[0].tags = ["工具"];
  ideas[1].tags = ["工具", "运维"];
  assert.equal(filterIdeas(ideas, { tag: "工具" }, decisions).length, 2);
  assert.deepEqual(allTags(ideas), [["工具", 2], ["运维", 1]]);
  assert.equal(interestBoost({ tags: ["工具", "运维"] }, ["工具"]), 5);
  assert.equal(interestBoost({ tags: ["工具"] }, ["工具", "运维"]), 5);
  assert.equal(interestBoost({ tags: [] }, ["工具"]), 0);
});

test("decisionStats counts open correctly", () => {
  const ideas = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const stats = decisionStats(ideas, { a: { status: "do" }, b: { status: "skip" } });
  assert.deepEqual(stats, { all: 3, open: 1, do: 1, skip: 1 });
});

test("formatDate and staleness", () => {
  assert.equal(formatDate("2026-12-01T08:00:00+08:00"), "2026-12-01");
  assert.equal(formatDate(""), "—");
  assert.equal(formatDate("not-a-date"), "not-a-date");
  const now = new Date("2026-12-02T09:00:00+08:00").getTime();
  assert.ok(staleHours({ generated_at: "2026-12-01T09:00:00+08:00" }, now) > 23.9);
  assert.equal(staleHours(null, now), Infinity);
});

test("safeUrl only allows http(s)", () => {
  assert.equal(safeUrl("https://example.com"), "https://example.com");
  assert.equal(safeUrl("javascript:alert(1)"), "");
  assert.equal(safeUrl("data:text/html,x"), "");
  assert.equal(safeUrl(""), "");
});

test("toMarkdown includes evidence, duplicate warning and MVP", () => {
  const md = toMarkdown(
    {
      title: "测试机会",
      one_liner: "一句话",
      total: 78,
      scores: { need: 8, fit: 9, feasible: 7, distribution: 6 },
      duplicate_of: "ledger",
      need: "需求",
      why_now: "现在",
      fit: "复用",
      mvp: ["a", "b"],
      risks: "风险",
      evidence: [{ source: "HN", title: "帖子", url: "https://news.ycombinator.com/item?id=1" }],
    },
    "2026-12-01"
  );
  assert.match(md, /# 测试机会/);
  assert.match(md, /可能重复：\/web\/ledger\//);
  assert.match(md, /\[HN\] 帖子/);
  assert.match(md, /1\. a/);
  assert.match(md, /总分：78 \/ 100/);
});

test("decisionLabel", () => {
  assert.equal(decisionLabel("do"), "要做");
  assert.equal(decisionLabel("skip"), "不做");
  assert.equal(decisionLabel(undefined), "未决");
});
