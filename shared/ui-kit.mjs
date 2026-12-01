// Shared browser utilities. Inlined into every single-file build by
// scripts/build_app.py. Keep this dependency-free.

export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function toast(message, duration = 2600) {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.dataset.shared = "1";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.style.cssText =
      "position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:#1b232d;border:1px solid rgba(255,255,255,.18);color:#e8eef6;padding:9px 14px;border-radius:999px;font:13px/1.4 -apple-system,Segoe UI,sans-serif;z-index:95;box-shadow:0 10px 30px rgba(0,0,0,.45)";
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(el._timer);
  el._timer = setTimeout(() => {
    el.classList.remove("show");
    if (el.dataset.shared === "1") el.remove();
  }, duration);
}

export function trapFocus(modal, event) {
  if (!modal || modal.hidden || event.key !== "Tab") return;
  const root = modal.querySelector(".modal-card") || modal;
  const items = [
    ...root.querySelectorAll(
      'button:not([disabled]), [href], input, textarea, select, [tabindex]:not([tabindex="-1"])'
    ),
  ].filter((el) => el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export async function callAi(
  prompt,
  {
    endpoint = window.AI_ENDPOINT || "/web-ai/v1/chat/completions",
    model = "gpt-4o-mini",
    maxTokens = 900,
    cooldownKey = "ai.last",
    temperature = 0.4,
  } = {}
) {
  if (location.protocol === "file:") {
    throw new Error("file:// 模式无法调用 AI，请通过 HTTP(S) 访问，或设置 window.AI_ENDPOINT");
  }
  let last = 0;
  try {
    last = Number(localStorage.getItem(cooldownKey) || 0);
  } catch {
    last = 0;
  }
  const wait = 30000 - (Date.now() - last);
  if (wait > 0) throw new Error(`请等待 ${Math.ceil(wait / 1000)} 秒再试`);
  try {
    localStorage.setItem(cooldownKey, String(Date.now()));
  } catch {
    // private mode / quota: keep going
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60000);
  try {
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        temperature,
        max_tokens: maxTokens,
        stream: false,
      }),
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      throw new Error(
        resp.status === 404 || resp.status === 501
          ? "当前站点未配置 AI 接口；可设置 window.AI_ENDPOINT"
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