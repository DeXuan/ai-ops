import { chromium } from "playwright";
import assert from "node:assert/strict";

const BASE = process.env.BASE || "http://127.0.0.1:8781";
const errors = [];

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
page.on("console", (m) => {
  if (m.type() === "error") errors.push(`console: ${m.text()}`);
});
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

async function overflowFree(p) {
  return p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}

// ---------------------------------------------------------------- radar
await page.goto(`${BASE}/radar/dist/index.html`, { waitUntil: "networkidle" });
await page.waitForSelector("#list .card");
assert.equal(await page.locator("#list .card").count(), 3, "radar fixture has 3 cards");
assert.match(await page.locator("#hero").innerText(), /本周只做一个/);
assert.match(await page.locator("#selftest").innerText(), /自检 6\/6/);
assert.ok((await page.locator("#dateSelect option").count()) >= 2, "history options present");
assert.ok((await page.locator("#tagFilter option").count()) >= 3, "tag options present");
await page.locator("#tagFilter").selectOption("工具");
assert.equal(await page.locator("#list .card").count(), 2, "tag filter");
await page.locator("#tagFilter").selectOption("all");

await page.locator("#dateSelect").selectOption("2026-11-30");
await page.waitForFunction(() => document.querySelector("#hero")?.innerText.includes("历史示例"));
assert.match(await page.locator("#list .card").first().innerText(), /历史示例/);
await page.locator("#dateSelect").selectOption("");
await page.waitForFunction(() => document.querySelector("#hero")?.innerText.includes("本周只做一个"));
assert.match(await page.locator("#list .card").first().innerText(), /巡检犬/);
assert.match(await page.locator("#list .card").nth(1).innerText(), /社区讨论/);

await page.locator("#list .card").first().locator('[data-act="do"]').click();
const decisions = await page.evaluate(() => JSON.parse(localStorage.getItem("radar.decisions.v1") || "{}"));
assert.equal(Object.values(decisions)[0].status, "do", "decision persisted");

await page.getByRole("tab", { name: /要做/ }).click();
assert.equal(await page.locator("#list .card").count(), 1, "do filter shows one card");

await page.getByRole("tab", { name: /全部/ }).click();
await page.locator("#search").fill("巡检");
assert.equal(await page.locator("#list .card").count(), 1, "search filters");
await page.locator("#search").fill("");

await page.screenshot({ path: "tests/radar-desktop.png", fullPage: true });
await page.setViewportSize({ width: 390, height: 844 });
assert.ok(await overflowFree(page), "radar mobile has no horizontal overflow");
await page.screenshot({ path: "tests/radar-mobile.png", fullPage: true });
await page.setViewportSize({ width: 1280, height: 900 });

// ---------------------------------------------------------------- moneyx
await page.goto(`${BASE}/moneyx/dist/index.html`, { waitUntil: "networkidle" });
assert.match(await page.locator("#selftest").innerText(), /自检 6\/6/);
await page.getByRole("button", { name: "载入示例（虚构数据）" }).click();
await page.waitForSelector("#report .kpis");
assert.match(await page.locator("#report").innerText(), /¥34,500/);
assert.match(await page.locator("#report").innerText(), /¥17,200/);
assert.match(await page.locator("#report").innerText(), /餐饮/);
assert.match(await page.locator("#report").innerText(), /本月决策/);
assert.match(await page.locator("#report").innerText(), /固定支出/);
assert.match(await page.locator("#report").innerText(), /预算 vs 实际/);
assert.match(await page.locator("#report").innerText(), /账户/);
await page.locator("[data-confirm-rec]").first().click();
assert.match(await page.locator("#report").innerText(), /本月已确认/);
const recurring = await page.evaluate(() => JSON.parse(localStorage.getItem("moneyx.recurring.v1") || "{}"));
assert.ok(Object.values(recurring).some((x) => x.confirmed.includes("2026-11")), "recurring confirmation persisted");

await page.getByRole("tab", { name: "基金体检" }).click();
await page.waitForSelector("#fundReport .kpis");
assert.match(await page.locator("#fundReport").innerText(), /¥242,000/);
assert.equal(await page.locator("#fundReport tbody tr").count(), 6, "six holdings");

// paste-import one CSV row and verify it lands
await page.getByRole("tab", { name: "导入" }).click();
await page.locator("#paste").fill("日期,金额,收支类型,类别,账户,备注\n2026-12-01,66.00,支出,咖啡,微信,测试");
await page.getByRole("button", { name: "解析粘贴内容" }).click();
await page.waitForTimeout(150);
assert.match(await page.locator("#importResult").innerText(), /已导入 1 条/);
assert.match(await page.locator("#dataBadge").innerText(), /42 笔账单/);
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("moneyx.records.v1") || "[]"));
assert.ok(stored.length >= 30, "sample + imported records persisted");

await page.getByRole("tab", { name: "月报" }).click();
await page.waitForSelector("#report .kpis");
assert.match(await page.locator("#report").innerText(), /¥34,500/, "importing another month keeps the viewed month");
await page.screenshot({ path: "tests/moneyx-desktop.png", fullPage: true });
await page.setViewportSize({ width: 390, height: 844 });
assert.ok(await overflowFree(page), "moneyx mobile has no horizontal overflow");
await page.screenshot({ path: "tests/moneyx-mobile.png", fullPage: true });

// ---------------------------------------------------------------- cockpit
await page.setViewportSize({ width: 1280, height: 900 });
await page.goto(`${BASE}/cockpit/dist/index.html`, { waitUntil: "networkidle" });
await page.waitForSelector("#appTable tbody tr");
assert.match(await page.locator("#selftest").innerText(), /自检 7\/7/);
assert.equal(await page.locator("#appTable tbody tr").count(), 4, "four apps in fixture");
assert.match(await page.locator("#catalogList").innerText(), /zero-app/);
assert.match(await page.locator("#hiddenList").innerText(), /没有/);
assert.match(await page.locator("#unknownList").innerText(), /newthing/);
assert.match(await page.locator("#kpis").innerText(), /有访问的应用/);
assert.match(await page.locator("#kpis").innerText(), /健康异常 1/);
assert.ok((await page.locator(".health.ok").count()) >= 3, "health dots render");
await page.locator("#appTable tbody tr").first().locator("[data-detail]").click();
await page.waitForSelector("#detail:not([hidden])");
assert.match(await page.locator("#detailBody").innerText(), /首页入链/);
assert.match(await page.locator("#detailBody").innerText(), /健康探测/);
await page.locator("[data-close-detail]").click();
assert.ok(await page.locator("#detail").getAttribute("hidden") !== null, "detail closes");

await page.getByRole("tab", { name: /零访问/ }).click();
assert.equal(await page.locator("#appTable tbody tr").count(), 1, "zero filter");
await page.getByRole("tab", { name: /全部/ }).click();
await page.locator("#search").fill("agora");
await page.waitForTimeout(180);
assert.equal(await page.locator("#appTable tbody tr").count(), 1, "cockpit search");
await page.locator("#search").fill("");
await page.screenshot({ path: "tests/cockpit-desktop.png", fullPage: true });

await page.setViewportSize({ width: 390, height: 844 });
assert.ok(await overflowFree(page), "cockpit mobile has no page-level overflow");
await page.screenshot({ path: "tests/cockpit-mobile.png", fullPage: true });

await browser.close();
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log("browser smoke: OK");
