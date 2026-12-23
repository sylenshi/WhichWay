const paths = {
  home: "/home",
  login: "/login",
  "new-conversation": "/chat",
  memory: "/memory",
};

// 管理后台的分区即二级子路由：/admin/<section>，未知分区回落到概览。
export const adminSections = ["overview", "users", "decisions", "run", "logs", "settings"];

export function pagePath({ type, workspaceId, preview, section }) {
  if (type === "workspace") {
    return "/chat/" + encodeURIComponent(workspaceId) + (preview ? "/preview" : "");
  }
  if (type === "admin") return `/admin/${adminSections.includes(section) ? section : "overview"}`;
  return paths[type] || paths.home;
}

export function pageRoute(path, workspaces) {
  const pathname = path.replace(/\/+$/, "") || "/";
  const type = Object.keys(paths).find((key) => paths[key] === pathname);
  if (type) return { type };

  const adminMatch = /^\/admin(?:\/([^/]+))?$/.exec(pathname);
  if (adminMatch) {
    const key = adminMatch[1] === "usage" ? "decisions" : adminMatch[1];
    const section = adminSections.find((item) => item === key) || "overview";
    return { type: "admin", section };
  }

  const match = /^\/chat\/([^/]+)(\/preview)?$/.exec(pathname);
  if (!match) return { type: "home" };

  let workspaceId;
  try {
    workspaceId = decodeURIComponent(match[1]);
  } catch {
    return { type: "home" };
  }

  const workspace = workspaces.find(({ id }) => id === workspaceId);
  if (!workspace) return { type: "home" };
  return { type: "workspace", workspaceId, preview: Boolean(match[2] && workspace.showcase === "conversation") };
}
