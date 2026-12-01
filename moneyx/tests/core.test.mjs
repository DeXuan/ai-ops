import test from "node:test";
import assert from "node:assert/strict";
import {
  toNumber,
  normalizeDate,
  normalizeType,
  normalizeRecord,
  parseFinanceJson,
  parseFinanceCsv,
  parseHoldingsCsv,
  summarize,
  categoryAverage,
  anomalies,
  compare,
  savingsIdeas,
  fundDiagnostics,
  recurringCosts,
  applyRules,
  dedupeIncoming,
  budgetProgress,
  accountSummary,
  normalizeHolding,
  normalizeBudgets,
  normalizeRecurring,
  ruleHits,
  countRuleHits,
  normalizeRule,
  narrative,
  aiPayload,
  toReportMarkdown,
  sampleData,
  prevMonth,
  sameMonthLastYear,
  fmt,
} from "../src/core.mjs";

test("number and date normalization", () => {
  assert.equal(toNumber("¥1,234.50"), 1234.5);
  assert.equal(toNumber("−200"), -200);
  assert.equal(toNumber("abc"), 0);
  assert.equal(normalizeDate("2026-11-01"), "2026-11-01");
  assert.equal(normalizeDate("2026/1/8"), "2026-01-08");
  assert.equal(normalizeDate("20261120"), "2026-11-20");
  assert.equal(normalizeDate("2026-11-01 12:30:00"), "2026-11-01");
  assert.equal(normalizeDate(""), "");
});

test("type normalization", () => {
  assert.equal(normalizeType("收入"), "income");
  assert.equal(normalizeType("支出"), "expense");
  assert.equal(normalizeType("expense"), "expense");
  assert.equal(normalizeType(""), "");
});

test("normalizeRecord requires date, type, amount", () => {
  const minimal = normalizeRecord({ date: "2026-11-01", type: "expense", amount: 100 });
  assert.equal(minimal.category, "未分类");
  assert.equal(minimal.amount, 100);
  const r = normalizeRecord({ 日期: "20261120", 金额: "-88", 收支类型: "支出", 类别: "餐饮", 账户: "微信", 备注: "午饭" });
  assert.equal(r.date, "2026-11-20");
  assert.equal(r.amount, 88);
  assert.equal(r.category, "餐饮");
});

test("parse finance JSON (fin-tracker backup shape)", () => {
  const raw = JSON.stringify({
    app: "fin-tracker",
    version: 2,
    records: [
      { id: "a", date: "2026-11-01", type: "expense", amount: 100, category: "餐饮", account: "微信", remark: "x" },
      { id: "b", date: "2026-11-02", type: "income", amount: 3000, category: "工资", account: "招行卡" },
      { id: "bad" },
    ],
  });
  const { records, skipped } = parseFinanceJson(raw);
  assert.equal(records.length, 2);
  assert.equal(skipped, 1);
});

test("parse Alipay-style CSV with preamble and 收/支", () => {
  const csv = `支付宝交易记录
交易时间,交易分类,交易对方,商品说明,收/支,金额,收/付款方式,交易状态,交易号
2026-11-01 10:00:00,餐饮,星巴克,咖啡,支出,30.00,余额宝,交易成功,TX001
2026-11-02 10:00:00,转账,张三,红包,不计收支,50.00,余额,交易成功,TX002
`;
  const { records, skipped } = parseFinanceCsv(csv);
  assert.equal(records.length, 1);
  assert.equal(skipped, 1);
  assert.equal(records[0].category, "餐饮");
  assert.equal(records[0].remark, "咖啡");
  assert.equal(records[0].account, "余额宝");
  assert.equal(records[0].type, "expense");
  assert.equal(records[0].externalId, "TX001");
});

test("closed transactions are skipped and counterparty fills remark", () => {
  const csv = `交易时间,交易分类,交易对方,商品说明,收/支,金额,收/付款方式,交易状态
2026-11-01,餐饮,星巴克,咖啡,支出,30,余额宝,交易成功
2026-11-02,转账,张三,红包,支出,50,余额,交易关闭
`;
  const { records, skipped } = parseFinanceCsv(csv);
  assert.equal(records.length, 1);
  assert.equal(skipped, 1);
  assert.equal(records[0].remark, "咖啡");
  const noDesc = parseFinanceCsv(
    "交易时间,交易分类,交易对方,收/支,金额,收/付款方式,交易状态\n2026-11-01,餐饮,星巴克,支出,30,余额宝,交易成功\n"
  );
  assert.equal(noDesc.records[0].remark, "星巴克");
});

test("parse finance CSV with Chinese headers and BOM", () => {
  const csv = "\ufeff日期,金额,收支类型,类别,账户,备注\r\n2026-11-01,88.00,支出,餐饮,微信,午饭\r\n2026-11-05,3000.00,收入,工资,招行卡,月薪\r\n";
  const { records, skipped } = parseFinanceCsv(csv);
  assert.equal(records.length, 2);
  assert.equal(skipped, 0);
  assert.equal(records[0].type, "expense");
  assert.equal(records[1].type, "income");
});

test("parse holdings CSV", () => {
  const csv = "代码,名称,金额,成本,当前市值,主题,费率\n110011,易方达,60000,55000,62000,主动权益,1.5\n";
  const { holdings } = parseHoldingsCsv(csv);
  assert.equal(holdings.length, 1);
  assert.equal(holdings[0].currentValue, 62000);
  assert.equal(holdings[0].feeRate, 1.5);
});

test("sample month summary", () => {
  const { records } = sampleData();
  const s = summarize(records, "2026-11");
  assert.equal(s.income, 34500);
  assert.equal(s.expense, 17200);
  assert.equal(s.net, 17300);
  assert.equal(s.savingsRate, 50.14);
  assert.equal(s.byCategory[0].category, "房租");
  assert.equal(s.byCategory[0].amount, 6500);
  assert.equal(s.daily.length, 30);
});

test("trailing category average and month helpers", () => {
  const { records } = sampleData();
  assert.equal(prevMonth("2026-01"), "2025-12");
  assert.equal(sameMonthLastYear("2026-11"), "2025-11");
  assert.equal(categoryAverage(records, "2026-11", "餐饮", 3), 1080);
});

test("anomalies find large discretionary spend, category jump and new category", () => {
  const { records } = sampleData();
  const found = anomalies(records, "2026-11");
  const titles = found.map((x) => x.title);
  assert.ok(titles.some((t) => t.includes("餐饮")));
  assert.ok(titles.some((t) => t.includes("旅行")));
  assert.ok(found.every((x) => x.amount > 0));
});

test("compare computes MoM", () => {
  const { records } = sampleData();
  const c = compare(records, "2026-11");
  assert.equal(c.current.expense, 17200);
  assert.equal(typeof c.expenseMoM, "number");
  assert.ok(c.expenseMoM > 0);
});

test("savings ideas target discretionary categories", () => {
  const { records } = sampleData();
  const ideas = savingsIdeas(records, "2026-11");
  assert.ok(ideas.length >= 1);
  assert.ok(ideas[0].cut > 0);
  assert.ok(ideas.some((x) => x.category === "餐饮"));
});

test("applyRules first match and type filter", () => {
  const records = [
    { id: "1", date: "2026-11-01", type: "expense", amount: 30, category: "餐饮", account: "微信", remark: "星巴克咖啡" },
    { id: "2", date: "2026-11-02", type: "income", amount: 3000, category: "工资", account: "招行卡", remark: "月薪" },
  ];
  const rules = [
    { keyword: "星巴克", category: "咖啡", account: "微信" },
    { keyword: "月薪", category: "工资", type: "expense" },
  ];
  const out = applyRules(records, rules);
  assert.equal(out[0].category, "咖啡");
  assert.equal(out[0].ruleKeyword, "星巴克");
  assert.equal(out[1].category, "工资");
  assert.equal(out[1].ruleKeyword, undefined);

  const amountRule = applyRules(
    [
      { id: "a", date: "2026-11-01", type: "expense", amount: 150, category: "x", remark: "" },
      { id: "b", date: "2026-11-01", type: "expense", amount: 50, category: "x", remark: "" },
    ],
    [{ keyword: "", category: "大额", minAmount: 100 }]
  );
  assert.equal(amountRule[0].category, "大额");
  assert.equal(amountRule[1].category, "x");
});

test("multi-condition rules support all/any and stop", () => {
  const records = [
    { id: "1", date: "2026-11-01", type: "expense", amount: 30, category: "餐饮", account: "微信", remark: "星巴克咖啡" },
    { id: "2", date: "2026-11-02", type: "expense", amount: 300, category: "餐饮", account: "微信", remark: "星巴克礼盒" },
    { id: "3", date: "2026-11-03", type: "income", amount: 3000, category: "工资", account: "招行卡", remark: "月薪" },
  ];
  const all = normalizeRule({
    conditions: [
      { field: "remark", op: "contains", value: "星巴克" },
      { field: "amount", op: "lte", value: 100 },
    ],
    actions: { category: "咖啡" },
    match: "all",
  });
  assert.equal(countRuleHits(records, all), 1);
  assert.equal(ruleHits(records[0], all), true);
  assert.equal(ruleHits(records[1], all), false);

  const any = normalizeRule({
    conditions: [
      { field: "remark", op: "contains", value: "星巴克" },
      { field: "type", op: "is", value: "income" },
    ],
    actions: { category: "特别" },
    match: "any",
  });
  assert.equal(countRuleHits(records, any), 3);

  const out = applyRules(records, [all]);
  assert.equal(out[0].category, "咖啡");
  assert.equal(out[1].category, "餐饮");
  assert.equal(out[0].ruleId, all.id);
});

test("between amount condition and notContains", () => {
  const rule = normalizeRule({
    conditions: [
      { field: "amount", op: "between", value: [100, 500] },
      { field: "remark", op: "notContains", value: "退款" },
    ],
    actions: { category: "中额" },
  });
  const records = [
    { id: "a", type: "expense", amount: 200, remark: "购物", category: "购物", account: "" },
    { id: "b", type: "expense", amount: 200, remark: "退款", category: "购物", account: "" },
    { id: "c", type: "expense", amount: 50, remark: "购物", category: "购物", account: "" },
  ];
  assert.equal(countRuleHits(records, rule), 1);
  assert.equal(applyRules(records, [rule])[0].category, "中额");
});

test("legacy keyword rule still loads", () => {
  const legacy = normalizeRule({ keyword: "咖啡", category: "咖啡因", account: "微信" });
  assert.equal(legacy.conditions.length, 1);
  assert.equal(legacy.conditions[0].value, "咖啡");
  const out = applyRules(
    [{ id: "1", type: "expense", amount: 10, remark: "咖啡", category: "餐饮", account: "" }],
    [legacy]
  );
  assert.equal(out[0].category, "咖啡因");
  assert.equal(out[0].account, "微信");
});

test("dedupeIncoming skips content duplicates", () => {
  const existing = [{ date: "2026-11-01", type: "expense", amount: 30, category: "咖啡", remark: "x" }];
  const incoming = [
    { date: "2026-11-01", type: "expense", amount: 30, category: "咖啡", remark: "x" },
    { date: "2026-11-02", type: "expense", amount: 31, category: "咖啡", remark: "y" },
  ];
  const { kept, duplicates } = dedupeIncoming(existing, incoming);
  assert.equal(kept.length, 1);
  assert.equal(duplicates.length, 1);
});

test("budgetProgress marks over budget", () => {
  const { records } = sampleData();
  const bp = budgetProgress(records, "2026-11", { "2026-11": { 房租: 7000, 餐饮: 4000 } });
  const rent = bp.find((x) => x.category === "房租");
  const food = bp.find((x) => x.category === "餐饮");
  assert.equal(rent.status, "warn");
  assert.equal(rent.remaining, 500);
  assert.equal(food.status, "ok");
  assert.equal(food.remaining, 1200);
  const over = budgetProgress(records, "2026-11", { "2026-11": { 房租: 6000 } });
  assert.equal(over.find((x) => x.category === "房租").status, "over");
  const exact = budgetProgress(records, "2026-11", { "2026-11": { 房租: 6500 } });
  assert.equal(exact.find((x) => x.category === "房租").pct, 100);
  assert.equal(exact.find((x) => x.category === "房租").status, "warn");
});

test("accountSummary", () => {
  const { records } = sampleData();
  const rows = accountSummary(records, "2026-11");
  assert.ok(rows.length >= 2);
  assert.ok(rows.some((x) => x.account === "招行卡" && x.income === 34500));
});

test("recurring fixed costs", () => {
  const { records } = sampleData();
  const r = recurringCosts(records, "2026-11");
  assert.deepEqual(r.items.map((x) => x.category), ["房租", "交通"]);
  assert.equal(r.total, 6800);
  assert.equal(r.share, 39.53);
  assert.equal(r.items[0].nextDue, "2026-12-08");
  assert.equal(r.items[0].confidence, 100);
  assert.ok(!r.items.some((x) => x.category === "SPA"));
});

test("fund diagnostics", () => {
  const { holdings } = sampleData();
  const f = fundDiagnostics(holdings);
  assert.equal(f.total, 242000);
  assert.equal(f.top1.name, "易方达中小盘");
  assert.equal(f.top3.share, 64.05);
  assert.equal(f.feeDrag, 2418);
  assert.equal(f.pnl, -3000);
  assert.equal(f.risk, "");
});

test("fund concentration warning", () => {
  const f = fundDiagnostics([
    { name: "A", currentValue: 90000, cost: 80000, theme: "科技", feeRate: 1 },
    { name: "B", currentValue: 10000, cost: 9000, theme: "科技", feeRate: 1 },
  ]);
  assert.match(f.risk, /集中度/);
  assert.equal(f.overlaps.length, 1);
});

test("aiPayload never includes remarks, accounts or fund names", () => {
  const records = [
    { id: "x", date: "2026-11-01", type: "expense", amount: 9999, category: "私人", account: "招行卡", remark: "绝密备注XYZ" },
  ];
  const holdings = [{ name: "易方达秘密基金", currentValue: 1000, cost: 900, theme: "主动", feeRate: 1 }];
  const payload = JSON.stringify(aiPayload(records, "2026-11", holdings, {}));
  assert.ok(!payload.includes("绝密备注XYZ"));
  assert.ok(!payload.includes("招行卡"));
  assert.ok(!payload.includes("易方达秘密基金"));
});

test("normalizeRecurring filters invalid months", () => {
  const out = normalizeRecurring({
    房租: { confirmed: ["2026-11", "bad", "2026-11"], skipped: ["2026-10"] },
    "": { confirmed: ["2026-11"] },
    x: "no",
  });
  assert.deepEqual(out, { 房租: { confirmed: ["2026-11"], skipped: ["2026-10"] } });
});

test("normalizeHolding and normalizeBudgets are defensive", () => {
  const h = normalizeHolding({ name: "<img src=x>", currentValue: "1,000", cost: "x", feeRate: "<script>", theme: "t" });
  assert.equal(h.currentValue, 1000);
  assert.equal(h.cost, 0);
  assert.equal(h.feeRate, 0);
  assert.equal(h.theme, "t");
  const b = normalizeBudgets({ "2026-11": { 餐饮: "1200", 房租: "<img>" }, bad: { x: 1 } });
  assert.deepEqual(b, { "2026-11": { 餐饮: 1200 } });
});

test("narrative and report include key numbers, AI payload has no accounts/remarks", () => {
  const { records, holdings } = sampleData();
  const text = narrative(records, "2026-11", holdings);
  assert.match(text, /收入 ¥34,500/);
  assert.match(text, /支出 ¥17,200/);
  const payload = JSON.stringify(aiPayload(records, "2026-11", holdings));
  assert.ok(!payload.includes("招行卡"));
  assert.ok(!payload.includes("一池沐浴"));
  const md = toReportMarkdown(records, "2026-11", holdings, "AI 文本");
  assert.match(md, /# 钱的 X 光/);
  assert.match(md, /## 基金/);
  assert.match(md, /## 固定支出/);
  assert.match(md, /## 预算/);
  assert.match(md, /AI 文本/);
});

test("fmt", () => {
  assert.equal(fmt(1234), "¥1,234");
  assert.equal(fmt(0), "¥0");
});
