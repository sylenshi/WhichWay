const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function workspaceActivityTime(workspace) {
  const values = [
    workspace.updatedAt,
    workspace.completedAt,
    workspace.createdAt,
    ...(workspace.history || []).map((entry) => entry.date),
  ];
  return values.map((value) => (value ? new Date(value).getTime() : NaN)).find(Number.isFinite) ?? null;
}

export function formatRecentTime(value, now = Date.now()) {
  const time = typeof value === "number" ? value : new Date(value).getTime();
  if (value == null || !Number.isFinite(time)) return "";
  const elapsed = Math.max(0, now - time);
  if (elapsed <= 3 * MINUTE) return "刚刚";
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}分钟前`;
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}小时前`;
  const days = Math.floor(elapsed / DAY);
  if (days <= 30) return `${days}天前`;
  const anniversary = new Date(time);
  anniversary.setFullYear(anniversary.getFullYear() + 1);
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(time);
  const part = (key) => parts.find(({ type }) => type === key)?.value;
  return `${now >= anniversary.getTime() ? `${part("year")}年` : ""}${part("month")}月${part("day")}日`;
}

export function sortRecentWorkspaces(workspaces) {
  return [...workspaces].sort((a, b) => (workspaceActivityTime(b) || 0) - (workspaceActivityTime(a) || 0));
}
