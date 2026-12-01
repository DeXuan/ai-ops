import test from "node:test";
import assert from "node:assert/strict";
import {
  fmtNum,
  errorRate,
  statusMeta,
  actionMeta,
  filterApps,
  sortApps,
  lastSeenText,
  summary,
  aiPayload,
  toCsv,
  maxDaily,
} from "../src/core.mjs";

const apps = [
  { id: "a", title: "A", category: "可视化", requests_30d: 100, requests_7d: 20, unique_30d: 10, errors_30d: 5, status: "active", action: "active", inbound_links: 3, delta_7d: 12.5 },
  { id: "b", title: "B", category: "实验", requests_30d: 2, requests_7d: 1, unique_30d: 1, errors_30d: 0, status: "low", action: "low", inbound_links: 1, delta_7d: -20 },
  { id: "c", title: "C", category: "实验", requests_30d: 0, requests_7d: 0, unique_30d: 0, errors_30d: 0, status: "zero", action: "orphan", inbound_links: 0, delta_7d: null },
];
const data = {
  generated_at: "2026-12-01T08:00:00+08:00",
  totals: { requests_30d: 102, requests_7d: 21, unique_30d: 11, apps_active: 1, apps_zero: 1 },
  portal: { requests_30d: 5, requests_7d: 2, unique_30d: 3, unique_7d: 1 },
  apps,
  unknown: [{ id: "x", requests_30d: 3 }],
  daily: [{ date: "2026-11-30", requests: 10, unique: 2 }, { date: "2026-12-01", requests: 40, unique: 5 }],
};

test("fmtNum", () => {
  assert.equal(fmtNum(0), "0");
  assert.equal(fmtNum(999), "999");
  assert.equal(fmtNum(1500), "1.5k");
  assert.equal(fmtNum(12000), "1.2万");
  assert.equal(fmtNum(120000), "12万");
});

test("errorRate", () => {
  assert.equal(errorRate({ requests_30d: 100, errors_30d: 5 }), 5);
  assert.equal(errorRate({ requests_30d: 0, errors_30d: 3 }), 0);
});

test("status labels", () => {
  assert.equal(statusMeta("active").label, "活跃");
  assert.equal(statusMeta("low").label, "低访问");
  assert.equal(statusMeta("zero").label, "零访问");
  assert.equal(actionMeta("orphan").label, "零入链");
  assert.equal(actionMeta("hidden").label, "首页有入口没人点");
});

test("filterApps", () => {
  assert.equal(filterApps(apps, { status: "zero" }).length, 1);
  assert.equal(filterApps(apps, { query: "实验" }).length, 2);
  assert.equal(filterApps(apps, { status: "all", query: "a" }).length, 1);
});

test("sortApps", () => {
  assert.equal(sortApps(apps, "requests_30d", "desc")[0].id, "a");
  assert.equal(sortApps(apps, "requests_30d", "asc")[0].id, "c");
  assert.equal(sortApps(apps, "title", "asc")[0].id, "a");
  assert.equal(sortApps(apps, "inbound_links", "desc")[0].id, "a");
});

test("lastSeenText", () => {
  const now = new Date("2026-12-01T12:00:00+08:00").getTime();
  assert.equal(lastSeenText("", now), "从未");
  assert.equal(lastSeenText("2026-12-01T10:00:00+08:00", now), "今天");
  assert.equal(lastSeenText("2026-11-30T10:00:00+08:00", now), "昨天");
  assert.equal(lastSeenText("2026-11-20T10:00:00+08:00", now), "11 天前");
});

test("summary", () => {
  const s = summary(data);
  assert.equal(s.requests, 102);
  assert.equal(s.active, 1);
  assert.equal(s.zero, 1);
  assert.equal(s.orphan, 1);
  assert.equal(s.hidden, 0);
  assert.equal(s.zeroApps[0].id, "c");
});

test("aiPayload omits bytes and raw logs", () => {
  const p = aiPayload(data);
  assert.equal(p.totals.requests_30d, 102);
  assert.equal(p.top[0].id, "a");
  assert.deepEqual(p.zero, [{ id: "c", title: "C" }]);
  assert.ok(!JSON.stringify(p).includes("127.0.0.1"));
});

test("toCsv has BOM and headers", () => {
  const csv = toCsv(data);
  assert.ok(csv.startsWith("\ufeff"));
  assert.match(csv, /id,title,category/);
  assert.match(csv, /"a","A"/);
  assert.match(csv, /"orphan"/);
});

test("maxDaily", () => {
  assert.equal(maxDaily(data), 40);
  assert.equal(maxDaily({}), 1);
});
