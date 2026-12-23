// 逐个解析账号快照，列表只保留摘要，不加载全站对话到内存。
const examples = new Set(["ws-cold", "ws-grad", "ws-job", "ws-hk"]);

function isDecision(w) {
  if (!w || typeof w.id !== "string" || !w.id || examples.has(w.id) || w.showcase || w.demoScenario) return false;
  if (w.id !== "ws-live" || w.formed || w.title !== "新决策") return true;
  return Array.isArray(w.chat) && w.chat.some(message => message?.who === "you");
}

function workspaces(snapshot) {
  try {
    const rows = JSON.parse(snapshot)?.workspace?.workspaces;
    return Array.isArray(rows) ? rows.filter(isDecision) : [];
  } catch {
    return [];
  }
}

function status(w) {
  if (w.archived) return "已归档";
  if (w.closure?.final || w.completedAt) return "已完成";
  if (w.closure && w.closure.status !== "draft") return "已生成纪要";
  return w.formed ? "进行中" : "前期梳理";
}

function titleOf(w) {
  return typeof w.title === "string" && w.title.trim() ? w.title : "未命名决策";
}

// 留存和预览共用同一份裁剪规则，历史节点和暂存分支也可能携带记忆设置。
function previewJson(w) {
  return JSON.stringify(w, (key, value) => {
    if (["memoryProfile", "memorySettings", "memoryContext"].includes(key)) return undefined;
    if (key === "attachment") return typeof value?.name === "string" ? { name: value.name } : undefined;
    return value;
  });
}

export function retainRemovedDecisions(db, accountId, previous, nextWorkspaces) {
  if (!previous) return;
  // 快照写入可合并，快速归档再删除时，服务器上一版可能尚未带 archived。
  const remaining = new Set(nextWorkspaces.map(w => w?.id));
  const removed = workspaces(previous).filter(w => !remaining.has(w.id));
  if (!removed.length) return;
  const insert = db.prepare(`INSERT INTO deleted_decisions
    (account_id, workspace_id, title, deleted_at, workspace) VALUES (?, ?, ?, ?, ?)`);
  const now = Date.now();
  for (const w of removed) insert.run(accountId, w.id, titleOf(w), now, previewJson(w));
}

export function decisionList(db, params) {
  const query = (params.get("query") || "").trim().toLowerCase();
  const filter = params.get("status");
  const rows = [];
  const accounts = db.prepare(`SELECT a.id, a.username, d.snapshot FROM account_data d
    JOIN accounts a ON a.id = d.account_id WHERE d.snapshot IS NOT NULL ORDER BY a.id`);
  for (const account of accounts.iterate()) {
    for (const w of workspaces(account.snapshot)) {
      const title = titleOf(w);
      if (query && !account.username.includes(query) && !title.toLowerCase().includes(query)) continue;
      const state = status(w);
      if (filter && state !== filter) continue;
      const updatedAt = [w.updatedAt, w.completedAt, w.createdAt, w.history?.[0]?.date]
        .map(value => Date.parse(value)).find(Number.isFinite) ?? null;
      rows.push({ accountId: account.id, username: account.username, id: w.id, title, status: state, updatedAt });
    }
  }
  if (!filter || filter === "用户已删除") {
    const deleted = db.prepare(`SELECT d.id AS retainedId, d.account_id AS accountId, a.username,
      d.workspace_id AS id, d.title, d.deleted_at AS updatedAt
      FROM deleted_decisions d JOIN accounts a ON a.id = d.account_id ORDER BY d.id DESC`);
    for (const row of deleted.iterate()) {
      if (query && !row.username.includes(query) && !row.title.toLowerCase().includes(query)) continue;
      rows.push({ ...row, status: "用户已删除" });
    }
  }
  rows.sort((a, b) => b.updatedAt - a.updatedAt);
  const page = Math.min(Math.max(1, Math.ceil(rows.length / 20)), Math.max(1, Math.trunc(Number(params.get("page"))) || 1));
  return { decisions: rows.slice((page - 1) * 20, page * 20), total: rows.length, page };
}

export function decisionDetail(db, accountId, id, retainedId) {
  // ws-live 等旧 ID 有可能重用，区分每次删除留下的副本。
  if (retainedId == null) {
    const row = db.prepare("SELECT snapshot FROM account_data WHERE account_id = ?").get(accountId);
    const w = workspaces(row?.snapshot).find(item => item.id === id);
    if (w) return JSON.parse(previewJson(w));
  }
  const deleted = db.prepare(`SELECT workspace FROM deleted_decisions
    WHERE account_id = ? AND workspace_id = ? AND (? IS NULL OR id = ?)
    ORDER BY id DESC LIMIT 1`).get(accountId, id, retainedId ?? null, retainedId ?? null);
  return deleted ? JSON.parse(deleted.workspace) : null;
}
