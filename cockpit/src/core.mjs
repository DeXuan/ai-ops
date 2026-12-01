// Pure functions for the portfolio cockpit.
export function fmtNum(n) {
  const v = Number(n) || 0;
  if (v >= 10000) return `${(v / 10000).toFixed(v >= 100000 ? 0 : 1)}万`;
  if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
  return String(Math.round(v));
}

export function errorRate(app) {
  const req = Number(app?.requests_30d) || 0;
  const err = Number(app?.errors_30d) || 0;
  return req ? Math.round((err / req) * 1000) / 10 : 0;
}

export function statusMeta(status) {
  if (status === "active") return { label: "活跃", cls: "ok" };
  if (status === "low") return { label: "低访问", cls: "warn" };
  return { label: "零访问", cls: "bad" };
}

export function actionMeta(action) {
  if (action === "active") return { label: "活跃", cls: "ok" };
  if (action === "low") return { label: "低访问", cls: "warn" };
  if (action === "hidden") return { label: "首页有入口没人点", cls: "warn" };
  if (action === "catalog_only") return { label: "只在目录", cls: "warn" };
  return { label: "零入链", cls: "bad" };
}

export function filterApps(apps, { status = "all", query = "" } = {}) {
  const q = String(query || "").trim().toLowerCase();
  return (apps || []).filter((a) => {
    if (status !== "all" && a.status !== status) return false;
    if (!q) return true;
    return `${a.id} ${a.title} ${a.category}`.toLowerCase().includes(q);
  });
}

export function sortApps(apps, key = "requests_30d", dir = "desc") {
  const numeric = [
    "requests_30d",
    "requests_7d",
    "unique_30d",
    "errors_30d",
    "bytes_30d",
    "bot_share",
    "inbound_links",
    "home_inbound",
    "catalog_inbound",
    "delta_7d",
  ];
  const mul = dir === "asc" ? 1 : -1;
  return [...(apps || [])].sort((a, b) => {
    if (numeric.includes(key)) {
      return ((Number(a[key]) || 0) - (Number(b[key]) || 0)) * mul;
    }
    return String(a[key] || "").localeCompare(String(b[key] || ""), "zh-CN") * mul;
  });
}

export function lastSeenText(iso, now = Date.now()) {
  if (!iso) return "从未";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "—";
  const days = Math.floor((now - t) / 864e5);
  if (days <= 0) return "今天";
  if (days === 1) return "昨天";
  return `${days} 天前`;
}

export function summary(data) {
  const apps = data?.apps || [];
  return {
    requests: data?.totals?.requests_30d || 0,
    requests7: data?.totals?.requests_7d || 0,
    unique: data?.totals?.unique_30d || 0,
    active: apps.filter((a) => a.status === "active").length,
    low: apps.filter((a) => a.status === "low").length,
    zero: apps.filter((a) => a.status === "zero").length,
    zeroApps: apps.filter((a) => a.status === "zero"),
    lowApps: apps.filter((a) => a.status === "low"),
    orphan: apps.filter((a) => a.action === "orphan").length,
    catalogOnly: apps.filter((a) => a.action === "catalog_only").length,
    hidden: apps.filter((a) => a.action === "hidden").length,
    orphanApps: apps.filter((a) => a.action === "orphan"),
    catalogOnlyApps: apps.filter((a) => a.action === "catalog_only"),
    hiddenApps: apps.filter((a) => a.action === "hidden"),
    inbound: data?.totals?.inbound_links || 0,
  };
}

export function aiPayload(data) {
  const apps = sortApps(data?.apps || [], "requests_30d", "desc");
  return {
    generated_at: data?.generated_at,
    totals: data?.totals,
    portal: data?.portal,
    top: apps.slice(0, 12).map((a) => ({
      id: a.id,
      title: a.title,
      requests_7d: a.requests_7d,
      requests_30d: a.requests_30d,
      unique_30d: a.unique_30d,
      status: a.status,
      action: a.action,
      inbound_links: a.inbound_links,
      home_inbound: a.home_inbound,
      catalog_inbound: a.catalog_inbound,
      delta_7d: a.delta_7d,
      last_seen: a.last_seen,
    })),
    zero: apps.filter((a) => a.status === "zero").map((a) => ({ id: a.id, title: a.title })),
    orphans: apps
      .filter((a) => a.action === "orphan")
      .map((a) => ({ id: a.id, title: a.title })),
    catalog_only: apps
      .filter((a) => a.action === "catalog_only")
      .map((a) => ({ id: a.id, title: a.title, inbound_links: a.inbound_links })),
    hidden: apps
      .filter((a) => a.action === "hidden")
      .map((a) => ({ id: a.id, title: a.title, inbound_links: a.inbound_links })),
    low: apps
      .filter((a) => a.status === "low")
      .map((a) => ({ id: a.id, title: a.title, requests_30d: a.requests_30d })),
    unknown: data?.unknown || [],
  };
}

export function toCsv(data) {
  const head = [
    "id",
    "title",
    "category",
    "requests_7d",
    "requests_30d",
    "unique_30d",
    "errors_30d",
    "error_rate",
    "inbound_links",
    "home_inbound",
    "catalog_inbound",
    "delta_7d",
    "last_seen",
    "status",
    "action",
  ];
  const rows = (data?.apps || []).map((a) =>
    [
      a.id,
      a.title,
      a.category,
      a.requests_7d,
      a.requests_30d,
      a.unique_30d,
      a.errors_30d,
      errorRate(a),
      a.inbound_links,
      a.home_inbound,
      a.catalog_inbound,
      a.delta_7d,
      a.last_seen,
      a.status,
      a.action,
    ]
      .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
      .join(",")
  );
  return "\ufeff" + [head.join(","), ...rows].join("\r\n");
}

export function maxDaily(data) {
  return Math.max(1, ...(data?.daily || []).map((d) => d.requests || 0));
}
