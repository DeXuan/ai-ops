// Pure functions for Money X-Ray. No DOM here.
export const DISCRETIONARY = ["SPA", "足疗", "按摩", "餐饮", "外卖", "购物", "娱乐", "旅行", "咖啡", "零食", "游戏"];
export const FIXED = ["房租", "房贷", "保险", "医疗", "教育", "交通", "水电", "物业", "工资", "理财"];

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function toNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const cleaned = String(value ?? "")
    .replace(/[¥￥,\s]/g, "")
    .replace(/[−–—]/g, "-")
    .replace(/[^\d.\-]/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function normalizeDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(
      value.getDate()
    ).padStart(2, "0")}`;
  }
  let s = String(value ?? "").trim();
  if (!s) return "";
  s = s.split(/[ T]/)[0].replace(/\//g, "-").replace(/\./g, "-");
  let m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;
  }
  return "";
}

export function normalizeType(value) {
  const s = String(value ?? "").trim().toLowerCase();
  if (/不计收支|中性交易|neutral/.test(s)) return "skip";
  if (/income|收入|入账|工资|salary|credit|贷/.test(s)) return "income";
  if (/expense|支出|消费|debit|借/.test(s)) return "expense";
  return "";
}

export function normalizeRecord(raw) {
  const r = raw || {};
  const date = normalizeDate(r.date ?? r.日期 ?? r.时间 ?? r.time);
  const status = String(r.status ?? r.交易状态 ?? r.当前状态 ?? "").trim();
  if (/交易关闭|已关闭|失败|已撤销|已退款/.test(status)) return null;
  let type = normalizeType(r.type ?? r.收支类型 ?? r.类型);
  const amount = Math.abs(toNumber(r.amount ?? r.金额 ?? r.money));
  if (!type && !Number.isNaN(Number(r.amount ?? r.金额))) {
    type = Number(r.amount ?? r.金额) < 0 ? "expense" : "income";
  }
  if (!date || !type || type === "skip" || !amount) return null;
  return {
    id: String(r.id || `${date}-${type}-${amount}-${r.category ?? r.类别 ?? ""}`),
    date,
    type,
    amount: round2(amount),
    category: String(r.category ?? r.类别 ?? r.分类 ?? "未分类").trim() || "未分类",
    account: String(r.account ?? r.账户 ?? "").trim(),
    remark: String(r.remark ?? r.备注 ?? r.note ?? r.counterparty ?? "").trim(),
    status,
    importedId: String(r.importedId ?? ""),
    externalId: String(r.externalId ?? ""),
    ruleKeyword: String(r.ruleKeyword ?? ""),
  };
}

export function parseFinanceJson(text) {
  const data = JSON.parse(text);
  const arr = Array.isArray(data) ? data : data.records ?? data.data ?? [];
  const records = arr.map(normalizeRecord).filter(Boolean);
  return { records, skipped: arr.length - records.length };
}

function splitCsvLine(line, delimiter) {
  const out = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

const HEADER_MAP = {
  日期: "date",
  时间: "date",
  交易时间: "date",
  交易日期: "date",
  date: "date",
  金额: "amount",
  "金额(元)": "amount",
  交易金额: "amount",
  发生金额: "amount",
  "金额（元）": "amount",
  amount: "amount",
  收支类型: "type",
  "收/支": "type",
  收支: "type",
  类型: "type",
  type: "type",
  类别: "category",
  分类: "category",
  交易分类: "category",
  交易类型: "category",
  category: "category",
  账户: "account",
  "收/付款方式": "account",
  支付方式: "account",
  account: "account",
  交易对方: "counterparty",
  对方户名: "counterparty",
  交易状态: "status",
  当前状态: "status",
  externalId: "externalId",
  交易号: "externalId",
  交易订单号: "externalId",
  交易单号: "externalId",
  商户单号: "externalId",
  流水号: "externalId",
  交易流水号: "externalId",
  备注: "remark",
  商品说明: "remark",
  商品: "remark",
  remark: "remark",
  note: "remark",
};

export function parseFinanceCsv(text) {
  const clean = String(text ?? "").replace(/^\ufeff/, "").trim();
  if (!clean) return { records: [], skipped: 0 };
  const lines = clean.split(/\r?\n/).filter((l) => l.trim());
  const delimiter =
    (clean.match(/\t/g) || []).length > (clean.match(/,/g) || []).length ? "\t" : ",";

  let headerIndex = -1;
  let keys = [];
  for (let i = 0; i < Math.min(lines.length, 20); i += 1) {
    const cells = splitCsvLine(lines[i], delimiter).map((h) =>
      h.trim().replace(/^"|"$/g, "")
    );
    const mapped = cells.map((h) => HEADER_MAP[h] || HEADER_MAP[h.toLowerCase()]);
    if (mapped.includes("date") && mapped.includes("amount")) {
      headerIndex = i;
      keys = mapped;
      break;
    }
  }

  let rows;
  if (headerIndex >= 0) {
    rows = lines.slice(headerIndex + 1).map((line) => {
      const cells = splitCsvLine(line, delimiter);
      const obj = {};
      keys.forEach((k, i) => {
        if (k) obj[k] = cells[i];
      });
      return obj;
    });
  } else {
    rows = lines.map((line) => {
      const [date, amount, type, category, account, remark] = splitCsvLine(line, delimiter);
      return { date, amount, type, category, account, remark };
    });
  }
  const records = rows.map(normalizeRecord).filter(Boolean);
  return { records, skipped: rows.length - records.length };
}

export function normalizeHolding(raw) {
  const h = raw || {};
  const currentValue = round2(toNumber(h.currentValue ?? h.amount));
  return {
    code: String(h.code || "").trim().slice(0, 32),
    name: String(h.name || h.code || "").trim().slice(0, 80),
    amount: round2(toNumber(h.amount ?? currentValue)),
    cost: round2(toNumber(h.cost)),
    currentValue: currentValue || round2(toNumber(h.amount)),
    theme: String(h.theme || "未分类").trim().slice(0, 32) || "未分类",
    feeRate: Math.max(0, Math.min(100, toNumber(h.feeRate))),
  };
}

export const RULE_FIELDS = ["remark", "category", "account"];
export const RULE_OPS = ["contains", "equals", "notContains"];
export const AMOUNT_OPS = ["gte", "lte", "between"];

function normalizeCondition(raw) {
  const c = raw || {};
  const field = String(c.field || "").trim();
  const op = String(c.op || "").trim();
  if (field === "amount") {
    if (op === "between") {
      const min = round2(toNumber(Array.isArray(c.value) ? c.value[0] : c.min));
      const max = round2(toNumber(Array.isArray(c.value) ? c.value[1] : c.max));
      if (!(min > 0) && !(max > 0)) return null;
      return { field: "amount", op: "between", value: [min, max] };
    }
    const n = round2(toNumber(c.value));
    if (!(n > 0) || !["gte", "lte"].includes(op)) return null;
    return { field: "amount", op, value: n };
  }
  if (field === "type") {
    const v = String(c.value || "").trim();
    if (v !== "expense" && v !== "income") return null;
    return { field: "type", op: "is", value: v };
  }
  if (!RULE_FIELDS.includes(field) || !RULE_OPS.includes(op)) return null;
  const v = String(c.value ?? "").trim().slice(0, 60);
  if (!v) return null;
  return { field, op, value: v };
}

export function normalizeRule(raw) {
  const r = raw || {};
  let conditions = Array.isArray(r.conditions)
    ? r.conditions.map(normalizeCondition).filter(Boolean).slice(0, 5)
    : [];

  // Legacy shape: { keyword, minAmount, maxAmount, type, category, account }
  if (!conditions.length) {
    const keyword = String(r.keyword || "").trim().slice(0, 60);
    if (keyword) conditions.push({ field: "remark", op: "contains", value: keyword });
    const min = toNumber(r.minAmount);
    const max = toNumber(r.maxAmount);
    if (min > 0 && max > 0) conditions.push({ field: "amount", op: "between", value: [round2(min), round2(max)] });
    else if (min > 0) conditions.push({ field: "amount", op: "gte", value: round2(min) });
    else if (max > 0) conditions.push({ field: "amount", op: "lte", value: round2(max) });
    if (r.type === "expense" || r.type === "income") conditions.push({ field: "type", op: "is", value: r.type });
  }

  const actions = {
    category: String(r.actions?.category ?? r.category ?? "").trim().slice(0, 40),
    account: String(r.actions?.account ?? r.account ?? "").trim().slice(0, 40),
  };
  return {
    id: String(r.id || `rule-${Date.now()}-${Math.random().toString(16).slice(2)}`),
    enabled: r.enabled !== false,
    match: r.match === "any" ? "any" : "all",
    conditions,
    actions,
    stop: r.stop !== false,
    // legacy mirrors, kept so old UI/tests/backups keep working
    keyword: conditions.find((c) => c.field === "remark" && c.op === "contains")?.value || "",
    category: actions.category,
    account: actions.account,
    type: conditions.find((c) => c.field === "type")?.value || "",
    minAmount: conditions.find((c) => c.field === "amount")?.value?.[0] ?? (conditions.find((c) => c.field === "amount" && c.op === "gte")?.value || null),
    maxAmount: conditions.find((c) => c.field === "amount")?.value?.[1] ?? (conditions.find((c) => c.field === "amount" && c.op === "lte")?.value || null),
  };
}

export function conditionHits(record, condition) {
  const { field, op, value } = condition || {};
  if (field === "amount") {
    const amount = Number(record.amount) || 0;
    if (op === "between") return amount >= value[0] && amount <= value[1];
    if (op === "gte") return amount >= value;
    if (op === "lte") return amount <= value;
    return false;
  }
  if (field === "type") return record.type === value;
  const hay = String(record[field] || "").toLowerCase();
  const needle = String(value || "").toLowerCase();
  if (op === "contains") return hay.includes(needle);
  if (op === "notContains") return !hay.includes(needle);
  if (op === "equals") return hay === needle;
  return false;
}

export function ruleHits(record, rule) {
  const conditions = rule?.conditions || [];
  if (!conditions.length) return false;
  const test = (c) => conditionHits(record, c);
  return rule.match === "any" ? conditions.some(test) : conditions.every(test);
}

export function countRuleHits(records, rule) {
  return (records || []).filter((r) => ruleHits(r, rule)).length;
}

export function normalizeRecurring(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [category, value] of Object.entries(raw)) {
    const key = String(category).trim().slice(0, 40);
    if (!key || !value || typeof value !== "object") continue;
    const confirmed = [...new Set((value.confirmed || []).filter((m) => /^\d{4}-\d{2}$/.test(String(m))))].sort();
    const skipped = [...new Set((value.skipped || []).filter((m) => /^\d{4}-\d{2}$/.test(String(m))))].sort();
    if (confirmed.length || skipped.length) out[key] = { confirmed, skipped };
  }
  return out;
}

export function normalizeBudgets(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [month, cats] of Object.entries(raw)) {
    if (!/^\d{4}-\d{2}$/.test(month) || !cats || typeof cats !== "object") continue;
    const row = {};
    for (const [cat, value] of Object.entries(cats)) {
      const n = round2(toNumber(value));
      const key = String(cat).trim().slice(0, 40);
      if (key && n > 0) row[key] = n;
    }
    if (Object.keys(row).length) out[month] = row;
  }
  return out;
}

export function parseHoldingsCsv(text) {
  const clean = String(text ?? "").replace(/^\ufeff/, "").trim();
  if (!clean) return { holdings: [], skipped: 0 };
  const lines = clean.split(/\r?\n/).filter((l) => l.trim());
  const delimiter = (lines[0].match(/\t/g) || []).length > (lines[0].match(/,/g) || []).length ? "\t" : ",";
  const first = splitCsvLine(lines[0], delimiter).map((h) => h.trim().replace(/^"|"$/g, ""));
  const map = {
    代码: "code",
    code: "code",
    名称: "name",
    name: "name",
    金额: "amount",
    amount: "amount",
    成本: "cost",
    cost: "cost",
    当前市值: "currentValue",
    current_value: "currentValue",
    value: "currentValue",
    主题: "theme",
    theme: "theme",
    费率: "feeRate",
    fee_rate: "feeRate",
  };
  const keys = first.map((h) => map[h] || map[h.toLowerCase()]);
  const holdings = lines
    .slice(1)
    .map((line) => {
      const cells = splitCsvLine(line, delimiter);
      const obj = {};
      keys.forEach((k, i) => {
        if (k) obj[k] = cells[i];
      });
      if (!obj.name && !obj.code) return null;
      return normalizeHolding(obj);
    })
    .filter(Boolean);
  return { holdings, skipped: lines.length - 1 - holdings.length };
}

export function monthKey(date) {
  return String(date || "").slice(0, 7);
}

export function monthLabel(month) {
  const [y, m] = String(month || "").split("-");
  return y && m ? `${y} 年 ${Number(m)} 月` : "—";
}

export function prevMonth(month) {
  const [y, m] = String(month).split("-").map(Number);
  if (!y || !m) return "";
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function nextMonth(month) {
  const [y, m] = String(month).split("-").map(Number);
  if (!y || !m) return "";
  const d = new Date(y, m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function sameMonthLastYear(month) {
  const [y, m] = String(month).split("-");
  return y && m ? `${Number(y) - 1}-${m}` : "";
}

export function listMonths(records) {
  return [...new Set((records || []).map((r) => monthKey(r.date)).filter(Boolean))].sort().reverse();
}

export function monthRecords(records, month) {
  return (records || []).filter((r) => monthKey(r.date) === month);
}

export function summarize(records, month) {
  const rows = monthRecords(records, month);
  const income = rows.filter((r) => r.type === "income").reduce((s, r) => s + r.amount, 0);
  const expense = rows.filter((r) => r.type === "expense").reduce((s, r) => s + r.amount, 0);
  const net = income - expense;
  const byCategoryMap = new Map();
  for (const r of rows.filter((x) => x.type === "expense")) {
    const cur = byCategoryMap.get(r.category) || { category: r.category, amount: 0, count: 0 };
    cur.amount += r.amount;
    cur.count += 1;
    byCategoryMap.set(r.category, cur);
  }
  const byCategory = [...byCategoryMap.values()]
    .map((x) => ({ ...x, amount: round2(x.amount), share: expense > 0 ? round2((x.amount / expense) * 100) : 0 }))
    .sort((a, b) => b.amount - a.amount);
  const [y, m] = String(month).split("-").map(Number);
  const days = y && m ? new Date(y, m, 0).getDate() : 30;
  const daily = Array.from({ length: days }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, "0")}`;
    return { date, income: 0, expense: 0 };
  });
  const dayMap = new Map(daily.map((d) => [d.date, d]));
  for (const r of rows) {
    const d = dayMap.get(r.date);
    if (d) d[r.type] += r.amount;
  }
  const topExpenses = rows
    .filter((r) => r.type === "expense")
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);
  return {
    month,
    rows,
    count: rows.length,
    income: round2(income),
    expense: round2(expense),
    net: round2(net),
    savingsRate: income > 0 ? round2((net / income) * 100) : 0,
    byCategory,
    daily,
    topExpenses,
  };
}

export function categoryAverage(records, month, category, months = 3) {
  let total = 0;
  let used = 0;
  let cursor = month;
  for (let i = 0; i < months; i += 1) {
    cursor = prevMonth(cursor);
    if (!cursor) break;
    const rows = monthRecords(records, cursor).filter((r) => r.type === "expense" && r.category === category);
    if (rows.length) {
      total += rows.reduce((s, r) => s + r.amount, 0);
      used += 1;
    }
  }
  return used ? round2(total / used) : 0;
}

export function median(values) {
  const arr = values.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!arr.length) return 0;
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

export function anomalies(records, month) {
  const cur = summarize(records, month);
  const out = [];
  const expenseRows = cur.rows.filter((r) => r.type === "expense");
  const med = median(expenseRows.map((r) => r.amount));
  const largeCut = Math.max(1500, med * 2);
  const fixedHit = (category) => FIXED.some((k) => String(category).includes(k));
  for (const r of expenseRows
    .filter((x) => x.amount >= largeCut && !fixedHit(x.category))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 2)) {
    out.push({
      kind: "large",
      severity: 3,
      title: "单笔偏大",
      detail: `${r.date} · ${r.category}${r.remark ? ` · ${r.remark}` : ""}`,
      amount: r.amount,
    });
  }
  for (const cat of cur.byCategory.slice(0, 8)) {
    const avg = categoryAverage(records, month, cat.category, 3);
    if (avg >= 100 && cat.amount >= 300 && cat.amount >= avg * 1.6) {
      out.push({
        kind: "category",
        severity: 2,
        title: `${cat.category} 明显高于平常`,
        detail: `本月 ${fmt(cat.amount)}，前 3 个月平均 ${fmt(avg)}，多出 ${fmt(cat.amount - avg)}`,
        amount: round2(cat.amount - avg),
      });
    }
  }
  const seen = new Map();
  for (const r of expenseRows) {
    const key = `${r.category}|${r.amount}`;
    const prev = seen.get(key);
    if (prev && Math.abs(new Date(r.date) - new Date(prev.date)) <= 3 * 864e5) {
      out.push({
        kind: "duplicate",
        severity: 2,
        title: "可能是重复记账",
        detail: `${prev.date} 与 ${r.date} 同为 ${r.category} ${fmt(r.amount)}`,
        amount: r.amount,
      });
    } else seen.set(key, r);
  }
  for (const cat of cur.byCategory) {
    if (cat.amount < 500) continue;
    const existsBefore = records.some(
      (r) =>
        r.type === "expense" &&
        r.category === cat.category &&
        monthKey(r.date) < month &&
        monthKey(r.date) >= prevMonth(prevMonth(prevMonth(month)))
    );
    if (!existsBefore) {
      out.push({
        kind: "new",
        severity: 1,
        title: `新出现的支出类别：${cat.category}`,
        detail: `本月 ${fmt(cat.amount)}，过去 3 个月没有同类记录`,
        amount: cat.amount,
      });
    }
  }
  return out.sort((a, b) => b.severity - a.severity).slice(0, 6);
}

export function compare(records, month) {
  const cur = summarize(records, month);
  const prev = summarize(records, prevMonth(month));
  const yoy = summarize(records, sameMonthLastYear(month));
  const delta = (a, b) => (b > 0 ? round2(((a - b) / b) * 100) : a > 0 ? null : 0);
  return {
    current: cur,
    prev,
    yoy,
    expenseMoM: delta(cur.expense, prev.expense),
    incomeMoM: delta(cur.income, prev.income),
    expenseYoY: delta(cur.expense, yoy.expense),
    incomeYoY: delta(cur.income, yoy.income),
  };
}

export function savingsIdeas(records, month) {
  const cur = summarize(records, month);
  const out = [];
  for (const cat of cur.byCategory) {
    const isDiscretionary = DISCRETIONARY.some((k) => cat.category.includes(k));
    if (!isDiscretionary || cat.amount < 100) continue;
    const avg = categoryAverage(records, month, cat.category, 3);
    const target = Math.max(avg > 0 ? avg : cat.amount * 0.8, cat.amount * 0.7);
    const cut = Math.max(0, round2(cat.amount - target));
    if (cut >= 50) {
      out.push({
        category: cat.category,
        current: cat.amount,
        target: round2(target),
        cut,
        text: `把 ${cat.category} 从 ${fmt(cat.amount)} 压到 ${fmt(target)}，可省 ${fmt(cut)}`,
      });
    }
  }
  if (!out.length) {
    const top = cur.byCategory[0];
    if (top && top.amount > 0) {
      const cut = round2(top.amount * 0.1);
      out.push({
        category: top.category,
        current: top.amount,
        target: round2(top.amount - cut),
        cut,
        text: `最大支出是 ${top.category}（${fmt(top.amount)}），先试着砍 10%，可省 ${fmt(cut)}`,
      });
    }
  }
  return out.sort((a, b) => b.cut - a.cut).slice(0, 3);
}



export function recordKey(r) {
  return [r.date, r.type, Number(r.amount).toFixed(2), r.category || "", r.remark || ""]
    .join("|")
    .toLowerCase();
}

export function dedupeIncoming(existing, incoming) {
  const keyOf = (r) => r.importedId || recordKey(r);
  const seen = new Set((existing || []).map(keyOf));
  const kept = [];
  const duplicates = [];
  for (const r of incoming || []) {
    const k = keyOf(r);
    if (seen.has(k)) duplicates.push(r);
    else {
      seen.add(k);
      kept.push(r);
    }
  }
  return { kept, duplicates };
}

export function applyRules(records, rules) {
  const list = (rules || []).map(normalizeRule).filter((r) => r.enabled && r.conditions.length);
  if (!list.length) return records || [];
  return (records || []).map((r) => {
    for (const rule of list) {
      if (!ruleHits(r, rule)) continue;
      const next = {
        ...r,
        category: rule.actions.category || r.category || "未分类",
        account: rule.actions.account || r.account || "",
        ruleId: rule.id,
        ruleKeyword: rule.keyword || "",
      };
      if (rule.stop) return next;
      Object.assign(r, next);
    }
    return r;
  });
}

export function accountSummary(records, month) {
  const rows = monthRecords(records, month);
  const map = new Map();
  for (const r of rows) {
    const key = r.account || "未指定账户";
    const cur = map.get(key) || { account: key, income: 0, expense: 0, count: 0 };
    cur[r.type] += r.amount;
    cur.count += 1;
    map.set(key, cur);
  }
  return [...map.values()]
    .map((x) => ({
      ...x,
      income: round2(x.income),
      expense: round2(x.expense),
      net: round2(x.income - x.expense),
    }))
    .sort((a, b) => b.expense - a.expense);
}

export function budgetProgress(records, month, budgets = {}) {
  const s = summarize(records, month);
  const monthBudget = budgets[month] || {};
  const names = new Set([...s.byCategory.slice(0, 8).map((x) => x.category), ...Object.keys(monthBudget)]);
  return [...names]
    .map((category) => {
      const row = s.byCategory.find((x) => x.category === category);
      const spent = row ? row.amount : 0;
      const budget = round2(toNumber(monthBudget[category]));
      const pct = budget > 0 ? round2((spent / budget) * 100) : null;
      return {
        category,
        spent,
        budget,
        remaining: budget > 0 ? round2(budget - spent) : null,
        pct,
        status:
          budget <= 0 ? "none" : spent > budget ? "over" : pct >= 80 ? "warn" : "ok",
      };
    })
    .sort((a, b) => (b.budget > 0) - (a.budget > 0) || b.spent - a.spent);
}

export function recurringCosts(records, month, months = 6) {
  const keys = [];
  let cursor = month;
  for (let i = 0; i < months; i += 1) {
    if (!cursor) break;
    keys.push(cursor);
    cursor = prevMonth(cursor);
  }
  const byCat = new Map();
  const dayMap = new Map();
  for (const r of records || []) {
    if (r.type !== "expense") continue;
    const mk = monthKey(r.date);
    const idx = keys.indexOf(mk);
    if (idx < 0) continue;
    const cur = byCat.get(r.category) || { category: r.category, vals: Array(keys.length).fill(0) };
    cur.vals[idx] += r.amount;
    byCat.set(r.category, cur);
    const days = dayMap.get(r.category) || [];
    days.push(Number(String(r.date).slice(8, 10)));
    dayMap.set(r.category, days);
  }
  const items = [];
  for (const row of byCat.values()) {
    if (DISCRETIONARY.some((k) => row.category.includes(k))) continue;
    const present = row.vals.filter((v) => v > 0);
    if (present.length < 3) continue;
    const avg = present.reduce((a, b) => a + b, 0) / present.length;
    if (avg < 100) continue;
    const sd = Math.sqrt(present.reduce((a, b) => a + (b - avg) ** 2, 0) / present.length);
    const cv = avg > 0 ? sd / avg : 1;
    if (cv > 0.35) continue;
    const days = (dayMap.get(row.category) || []).filter((d) => d >= 1 && d <= 31);
    const day = days.length ? Math.round(median(days)) : 1;
    items.push({
      category: row.category,
      current: round2(row.vals[0]),
      avg: round2(avg),
      months: present.length,
      confidence: Math.round((present.length / months) * 100),
      nextDue: `${nextMonth(month)}-${String(Math.max(1, Math.min(28, day))).padStart(2, "0")}`,
      priceChange: avg > 0 ? round2(((row.vals[0] - avg) / avg) * 100) : 0,
      cv: round2(cv * 100) / 100,
    });
  }
  items.sort((a, b) => b.current - a.current);
  const total = round2(items.reduce((s, x) => s + x.current, 0));
  const expense = summarize(records, month).expense;
  return { items, total, share: expense > 0 ? round2((total / expense) * 100) : 0 };
}

export function fundDiagnostics(holdings) {
  const list = (holdings || []).filter((h) => h.currentValue > 0);
  const total = round2(list.reduce((s, h) => s + h.currentValue, 0));
  const sorted = [...list].sort((a, b) => b.currentValue - a.currentValue);
  const share = (n) => (total > 0 ? round2((n / total) * 100) : 0);
  const top1 = sorted[0] ? { ...sorted[0], share: share(sorted[0].currentValue) } : null;
  const top3Value = sorted.slice(0, 3).reduce((s, h) => s + h.currentValue, 0);
  const themeMap = new Map();
  for (const h of list) {
    const cur = themeMap.get(h.theme) || { theme: h.theme, value: 0, funds: [] };
    cur.value += h.currentValue;
    cur.funds.push(h.name);
    themeMap.set(h.theme, cur);
  }
  const themes = [...themeMap.values()]
    .map((t) => ({ ...t, value: round2(t.value), share: share(t.value) }))
    .sort((a, b) => b.value - a.value);
  const feeDrag = round2(list.reduce((s, h) => s + (h.currentValue * h.feeRate) / 100, 0));
  const pnl = round2(list.reduce((s, h) => s + (h.currentValue - (h.cost || 0)), 0));
  const overlaps = themes.filter((t) => t.funds.length > 1);
  return {
    list: sorted,
    total,
    top1,
    top3: { value: round2(top3Value), share: share(top3Value) },
    themes,
    feeDrag,
    pnl,
    overlaps,
    risk:
      top1 && top1.share >= 50
        ? "单只基金超过一半，集中度偏高"
        : share(top3Value) >= 80
          ? "前三只占八成以上，分散度不足"
          : "",
  };
}

export function fmt(n) {
  const v = Number(n) || 0;
  return `¥${v.toLocaleString("zh-CN", { maximumFractionDigits: 0 })}`;
}

export function narrative(records, month, holdings = []) {
  const c = compare(records, month);
  const s = c.current;
  const a = anomalies(records, month);
  const ideas = savingsIdeas(records, month);
  const funds = fundDiagnostics(holdings);
  const lines = [];
  lines.push(
    `${monthLabel(month)}：收入 ${fmt(s.income)}，支出 ${fmt(s.expense)}，结余 ${fmt(
      s.net
    )}，储蓄率 ${s.savingsRate}%。` +
      (c.expenseMoM === null ? "" : ` 支出比上月${c.expenseMoM >= 0 ? "多" : "少"}了 ${Math.abs(c.expenseMoM)}%。`)
  );
  const top = s.byCategory.slice(0, 3);
  if (top.length) {
    lines.push(
      `支出前三：${top.map((x) => `${x.category} ${fmt(x.amount)}（${x.share}%）`).join("、")}。`
    );
  }
  if (a.length) {
    lines.push(`值得注意：${a.slice(0, 3).map((x) => x.title).join("；")}。`);
  } else {
    lines.push("没有发现明显异常，这个月的结构比较平稳。");
  }
  if (ideas.length) {
    lines.push(`如果只做一件事：${ideas[0].text}。`);
  }
  if (funds.total > 0) {
    lines.push(
      `基金总市值 ${fmt(funds.total)}，前三大占 ${funds.top3.share}%，年费率约 ${fmt(
        funds.feeDrag
      )}。` + (funds.risk ? ` ${funds.risk}。` : "")
    );
  }
  return lines.join("\n");
}

export function aiPayload(records, month, holdings = [], budgets = {}) {
  const c = compare(records, month);
  const s = c.current;
  const funds = fundDiagnostics(holdings);
  return {
    month,
    income: s.income,
    expense: s.expense,
    net: s.net,
    savingsRate: s.savingsRate,
    expenseMoM: c.expenseMoM,
    categories: s.byCategory.slice(0, 8).map((x) => ({
      name: x.category,
      amount: x.amount,
      share: x.share,
      avg3: categoryAverage(records, month, x.category, 3),
    })),
    anomalies: anomalies(records, month).map((x) => ({ kind: x.kind, title: x.title, amount: x.amount })),
    savingsIdeas: savingsIdeas(records, month).map((x) => x.text),
    fixed: (() => {
      const r = recurringCosts(records, month);
      return { total: r.total, share: r.share, categories: r.items.map((x) => ({ name: x.category, amount: x.current })) };
    })(),
    budgets: budgetProgress(records, month, budgets).filter((x) => x.budget > 0),
    funds:
      funds.total > 0
        ? {
            total: funds.total,
            top1Share: funds.top1 ? funds.top1.share : 0,
            top3Share: funds.top3.share,
            feeDrag: funds.feeDrag,
            themes: funds.themes.slice(0, 6).map((t) => ({ theme: t.theme, share: t.share })),
            overlapThemes: funds.overlaps.map((t) => t.theme),
          }
        : null,
  };
}

export function toReportMarkdown(records, month, holdings = [], aiText = "", budgets = {}) {
  const s = summarize(records, month);
  const a = anomalies(records, month);
  const ideas = savingsIdeas(records, month);
  const funds = fundDiagnostics(holdings);
  const lines = [
    `# 钱的 X 光 · ${monthLabel(month)}`,
    "",
    `- 收入：${fmt(s.income)}`,
    `- 支出：${fmt(s.expense)}`,
    `- 结余：${fmt(s.net)}`,
    `- 储蓄率：${s.savingsRate}%`,
    "",
    "## 分类",
    ...s.byCategory.map((x) => `- ${x.category}：${fmt(x.amount)}（${x.share}%，${x.count} 笔）`),
    "",
    "## 异常",
    ...(a.length ? a.map((x) => `- ${x.title}：${x.detail}`) : ["- 无"]),
    "",
    "## 可省",
    ...(ideas.length ? ideas.map((x) => `- ${x.text}`) : ["- 暂无"]),
    "",
    "## 固定支出",
    ...(recurringCosts(records, month).items.length
      ? recurringCosts(records, month).items.map((x) => `- ${x.category}：${fmt(x.current)}（${x.months} 个月稳定）`)
      : ["- 未识别到稳定重复的支出"]),
    "",
    "## 预算",
    ...(budgetProgress(records, month, budgets).filter((x) => x.budget > 0).length
      ? budgetProgress(records, month, budgets)
          .filter((x) => x.budget > 0)
          .map((x) => `- ${x.category}：${fmt(x.spent)} / ${fmt(x.budget)}（${x.pct}%）`)
      : ["- 未设置预算"]),
  ];
  if (funds.total > 0) {
    lines.push(
      "",
      "## 基金",
      `- 总市值：${fmt(funds.total)}`,
      `- 前三大占比：${funds.top3.share}%`,
      `- 年费率：${fmt(funds.feeDrag)}`,
      ...funds.themes.map((t) => `- ${t.theme}：${fmt(t.value)}（${t.share}%）`)
    );
  }
  if (aiText) lines.push("", "## AI 解读", aiText);
  return lines.join("\n");
}

export function sampleData() {
  const records = [];
  const add = (date, type, amount, category, account, remark) =>
    records.push({ id: `${date}-${category}-${amount}`, date, type, amount, category, account, remark });
  const months = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
  months.forEach((m, i) => {
    add(`${m}-05`, "income", 32000 + i * 500, "工资", "招行卡", "月薪");
    add(`${m}-08`, "expense", 6500, "房租", "招行卡", "房租");
    add(`${m}-12`, "expense", 1200 + i * 180, "SPA", "微信", "一池沐浴");
    add(`${m}-16`, "expense", 900 + i * 60, "餐饮", "微信", "日常吃饭");
    add(`${m}-18`, "expense", 300, "交通", "支付宝", "通勤");
    add(`${m}-22`, "expense", 500 + i * 40, "购物", "京东", "日用品");
    if (i % 2 === 0) add(`${m}-25`, "expense", 1800, "足疗", "微信", "按摩充值");
    if (i === 5) {
      add(`${m}-27`, "expense", 4800, "旅行", "招行卡", "周末出行");
      add(`${m}-28`, "expense", 1600, "餐饮", "微信", "朋友聚餐");
    }
  });
  const holdings = [
    { code: "110011", name: "易方达中小盘", amount: 60000, cost: 55000, currentValue: 62000, theme: "主动权益", feeRate: 1.5 },
    { code: "161725", name: "招商中证白酒", amount: 45000, cost: 50000, currentValue: 41000, theme: "消费", feeRate: 1.0 },
    { code: "003096", name: "中欧医疗健康", amount: 38000, cost: 42000, currentValue: 35000, theme: "医药", feeRate: 1.5 },
    { code: "012414", name: "华夏恒生科技", amount: 30000, cost: 28000, currentValue: 33000, theme: "科技", feeRate: 0.6 },
    { code: "000478", name: "建信沪深300", amount: 50000, cost: 48000, currentValue: 52000, theme: "宽基", feeRate: 0.5 },
    { code: "007300", name: "国泰中证全指证券", amount: 20000, cost: 22000, currentValue: 19000, theme: "金融", feeRate: 0.5 },
  ];
  return { records, holdings };
}
