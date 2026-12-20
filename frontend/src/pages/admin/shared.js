import { authenticatedFetch } from "../../lib/authenticated-fetch.js";
import { formatCredits } from "../../lib/credits.js";

export { formatCredits };

export const tierOrder = ["light", "standard", "strong"];
export const tierLabels = { light: "轻量档", standard: "标准档", strong: "强力档" };
export const priceKinds = [
  ["input", "输入"],
  ["cached", "缓存"],
  ["output", "输出"],
];
export const eventKindLabels = { usage: "模型消耗", register: "注册赠送", "admin-adjust": "管理员调整" };
export const auditKindLabels = { auth: "账号", use: "使用", admin: "管理" };
export const auditActionLabels = {
  register: "注册",
  login: "登录",
  "login-failed": "登录失败",
  logout: "退出登录",
  chat: "对话",
  "memory-edit": "编辑记忆",
  "memory-compare": "比对记忆",
  "cloze-answer": "填空作答",
  "choice-confirm": "确认选择",
  "choice-answer": "选择回答",
  "fact-batch": "批量事实",
  research: "检索",
  "cell-detail": "格点详情",
  summary: "总结",
  "tradeoff-canvas": "取舍画板",
  "decision-canvas": "决策画板",
  "guide-start": "开始引导",
  blocked: "被拦截",
  "document-import": "文档导入",
  "resume-import": "简历导入",
  resume: "简历解析",
  ban: "封禁",
  unban: "解封",
  role: "角色调整",
  credits: "积分调整",
  settings: "保存设置",
  "usage-reset": "清空调用记录",
};

export async function adminFetch(path, options = {}) {
  const { body, ...rest } = options;
  const init =
    body === undefined
      ? rest
      : {
          ...rest,
          body: typeof body === "string" ? body : JSON.stringify(body),
          headers: { "Content-Type": "application/json" },
        };
  const response = await authenticatedFetch(`/orchestrate/admin${path}`, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(data.error || "管理接口暂时不可用。"), { status: response.status });
  }
  return data;
}

// ZIP 导出绕过 adminFetch 的 JSON 解析；文件名由服务端 Content-Disposition 提供。
export async function adminDownload(path) {
  const response = await authenticatedFetch(`/orchestrate/admin${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw Object.assign(new Error(data.error || "导出失败，请重试。"), { status: response.status });
  }
  const filename = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") || "")?.[1] || "whichway-credit-events.zip";
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return { cleared: Number(response.headers.get("X-WhichWay-Cleared")) || 0 };
}

// 管理后台的时间展示精确到分钟，不显示秒。
export function formatTime(ms) {
  return typeof ms === "number" && ms > 0
    ? new Date(ms).toLocaleString("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
}

export function formatTokens(value) {
  const count = Number(value) || 0;
  if (count >= 100_000_000) return `${Number((count / 100_000_000).toFixed(2))}亿`;
  if (count >= 10_000) return `${Number((count / 10_000).toFixed(2))}万`;
  return count.toLocaleString("zh-CN");
}

export function formatBytes(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${Number((value / 1024).toFixed(value < 10 * 1024 ? 1 : 0))} KB`;
  if (value < 1024 ** 3) return `${Number((value / 1024 ** 2).toFixed(value < 10 * 1024 ** 2 ? 1 : 0))} MB`;
  return `${(value / 1024 ** 3).toFixed(2)} GB`;
}

export function settingsToForm(settings) {
  const prices = {};
  for (const tier of tierOrder) {
    prices[tier] = {};
    for (const [kind] of priceKinds) prices[tier][kind] = String(settings?.prices?.[tier]?.[kind] ?? 0);
  }
  return {
    signupAllowed: Boolean(settings?.signupAllowed),
    initialCredits: String(settings?.initialCredits ?? 0),
    logRetentionDays: String(settings?.logRetentionDays ?? 180),
    prices,
  };
}

const detailKeyLabels = {
  username: "账号",
  target: "目标用户",
  deltaCredits: "调整积分",
  changed: "变更项",
  reason: "原因",
  path: "入口",
  bytes: "大小",
  cleared: "清空条数",
};
const settingLabels = {
  prices: "价格",
  initialCredits: "初始积分",
  signupAllowed: "注册开关",
  logRetentionDays: "日志保留期",
};

export function formatAuditDetail(detail) {
  if (!detail) return "—";
  let parsed;
  try {
    parsed = JSON.parse(detail);
  } catch {
    return String(detail);
  }
  if (!parsed || typeof parsed !== "object") return String(parsed);
  return Object.entries(parsed)
    .map(([key, value]) => {
      const label = detailKeyLabels[key] || key;
      if (key === "bytes") return `${label}：${formatBytes(value)}`;
      if (Array.isArray(value)) return `${label}：${value.map((item) => settingLabels[item] || item).join("、")}`;
      return `${label}：${value && typeof value === "object" ? JSON.stringify(value) : value}`;
    })
    .join("；");
}
