const paths = {
  home: "/home",
  login: "/login",
  "new-conversation": "/chat",
  experts: "/experts",
  memory: "/memory",
};

export function pagePath({ type, workspaceId, preview }) {
  if (type === "workspace") {
    return "/chat/" + encodeURIComponent(workspaceId) + (preview ? "/preview" : "");
  }
  return paths[type] || paths.home;
}

export function pageRoute(path, workspaces) {
  const pathname = path.replace(/\/+$/, "") || "/";
  const type = Object.keys(paths).find((key) => paths[key] === pathname);
  if (type) return { type };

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
